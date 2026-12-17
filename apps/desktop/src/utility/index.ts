import { createORPCClient, ORPCError } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import type { RouterClient } from '@orpc/server';
import { RPCHandler } from '@orpc/server/message-port';
import { uint8ArrayRpcSerializer } from '@tact/contracts';
import { AppError, createTactRuntime, EventHub, getTactEnv, type SecretStore } from '@tact/core';
import type { MainHostRouter } from '../main/host-router.js';
import { appRouter } from './router.js';

const env = getTactEnv();
const repoRoot = env.TACT_REPO_ROOT ?? '';
const dataHome = env.TACT_DATA_HOME ?? '';

if (!repoRoot || !dataHome) {
  console.error('[utility] 缺少 TACT_REPO_ROOT / TACT_DATA_HOME 环境变量');
  process.exit(1);
}
if (!process.parentPort) {
  console.error('[utility] 未在 utilityProcess 中运行（缺少 process.parentPort）');
  process.exit(1);
}

type NodePortLike = Parameters<RPCHandler<never>['upgrade']>[0];

const hostPort = await new Promise<NodePortLike>((resolve, reject) => {
  const onHello = (event: { data: unknown; ports?: unknown[] }) => {
    const msg = event.data as { kind?: string } | null;
    if (msg?.kind !== 'hello') return;
    const ports = (event.ports ?? []) as NodePortLike[];
    if (ports.length < 1) {
      reject(new Error('hello 未携带 hostPort'));
      return;
    }
    resolve(ports[0]);
  };
  process.parentPort?.on('message', onHello);
});

(hostPort as unknown as { start?: () => void }).start?.();
const mainClient = createORPCClient<RouterClient<MainHostRouter>>(new RPCLink({ port: hostPort }));

const secretCache = new Map<string, string | null>();
const secretStore: SecretStore = {
  async get(key) {
    if (secretCache.has(key)) return secretCache.get(key) ?? null;
    const val = await mainClient.secrets.get({ key });
    secretCache.set(key, val);
    return val;
  },
  async set(key, value) {
    await mainClient.secrets.set({ key, value });
    secretCache.set(key, value);
  },
  async delete(key) {
    await mainClient.secrets.delete({ key });
    secretCache.set(key, null);
  },
  async exists(key) {
    if (secretCache.has(key)) return secretCache.get(key) !== null;
    return await mainClient.secrets.exists({ key });
  },
};

const events = new EventHub();
events.subscribe((name, payload) => {
  try {
    process.parentPort?.postMessage({ kind: 'event', name, payload });
  } catch (err) {
    console.warn('[tact] failed to post event to main:', err instanceof Error ? err.message : String(err));
  }
});

const handle = await createTactRuntime({
  repoRoot,
  dataHome,
  secretStore,
  events,
  chromeSelect: () => mainClient.chrome.select({}),
});
const { runtime } = handle;

const rpcHandler = new RPCHandler(appRouter, {
  customJsonSerializers: [uint8ArrayRpcSerializer],
  clientInterceptors: [
    async (options) => {
      try {
        return await options.next();
      } catch (err) {
        if (err instanceof ORPCError) throw err;
        const payload = AppError.from(err).toPayload();
        throw new ORPCError(payload.code, { message: payload.message, data: payload });
      }
    },
  ],
});

let shuttingDown = false;
process.parentPort.on('message', (event) => {
  const msg = event.data as { kind?: string } | null;
  if (msg?.kind === 'shutdown') {
    void shutdown();
    return;
  }
  if (msg?.kind === 'renderer-port') {
    const ports = (event.ports ?? []) as NodePortLike[];
    if (ports[0]) {
      rpcHandler.upgrade(ports[0], { context: { runtime } });
      (ports[0] as unknown as { start?: () => void }).start?.();
    }
  }
});

process.parentPort.postMessage({ kind: 'ready' });

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await handle.shutdown();
    process.exit(0);
  } catch (error) {
    console.error('[utility] 关闭后台服务失败：', error);
    process.exit(1);
  }
}

process.on('uncaughtException', (err) => {
  console.error('[utility] 未捕获异常：', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[utility] 未处理的 Promise 拒绝：', reason);
});
