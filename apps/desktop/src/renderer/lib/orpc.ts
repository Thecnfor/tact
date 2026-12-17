import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import type { RouterClient } from '@orpc/server';
import { uint8ArrayRpcSerializer } from '@tact/contracts';
import type { AppRouter } from '../../utility/router.js';

/**
 * Every MessagePort RPC is bounded: if the utilityProcess bridge dies without
 * reconnecting, a hanging call would otherwise leave the UI spinning forever.
 */
const RPC_TIMEOUT_MS = 60_000;
const RPC_TIMEOUT_LONG_MS = 600_000;

/** Long-running methods: browser launch/login, native picker, job workflows. */
const LONG_RPC_PATHS: ReadonlySet<string> = new Set([
  'setup_test_chrome',
  'setup_login',
  'job_start',
  'job_stop',
  'job_get',
  'job_steps',
  'job_events',
  'chrome_select',
  'template_apply',
]);

export function rpcDeadlineMs(path: string[]): number {
  return LONG_RPC_PATHS.has(path.join('.')) ? RPC_TIMEOUT_LONG_MS : RPC_TIMEOUT_MS;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value instanceof Promise ||
    (typeof value === 'object' && value !== null && typeof (value as { then?: unknown }).then === 'function')
  );
}

/** Proxy wrapper that adds a response deadline to every callable oRPC node. */
export function guardRpcNode(node: unknown, path: string[] = []): unknown {
  if (typeof node !== 'function') return node;
  return new Proxy(node as (...args: unknown[]) => unknown, {
    get(target, prop, receiver) {
      if (typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
      return guardRpcNode(Reflect.get(target, prop, receiver), [...path, prop]);
    },
    apply(target, thisArg, args) {
      const result = Reflect.apply(target, thisArg, args) as unknown;
      if (!isThenable(result)) return result;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const guard = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`接口响应超时（${path.join('.')}），桥接可能已失效，请重启应用后重试`)),
          rpcDeadlineMs(path),
        );
      });
      return Promise.race([result, guard]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    },
  });
}

let currentPort: MessagePort | null = null;
let currentClient: RouterClient<AppRouter> | null = null;

function connectPort(): RouterClient<AppRouter> {
  currentPort?.close();
  const { port1, port2 } = new MessageChannel();
  currentPort = port1;
  port1.start();
  window.postMessage({ type: 'tact:orpc:connect' }, '*', [port2]);
  const link = new RPCLink({
    port: port1,
    customJsonSerializers: [uint8ArrayRpcSerializer],
  });
  currentClient = guardRpcNode(createORPCClient<RouterClient<AppRouter>>(link)) as RouterClient<AppRouter>;
  return currentClient;
}

if (typeof window !== 'undefined') {
  connectPort();
  window.addEventListener('tact:bridge:status', (event) => {
    const status = (event as CustomEvent<string>).detail;
    if (status === 'restarting') {
      connectPort();
    }
  });
}

export function getOrpcClient(): RouterClient<AppRouter> {
  if (!currentClient) return connectPort();
  return currentClient;
}

export const orpcClient = new Proxy({} as RouterClient<AppRouter>, {
  get(_target, prop, receiver) {
    return Reflect.get(getOrpcClient(), prop, receiver);
  },
});

if (typeof window !== 'undefined') {
  (window as unknown as { __tactOrpc?: RouterClient<AppRouter> }).__tactOrpc = orpcClient;
}
