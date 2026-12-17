import {
  type Frame,
  type LaunchParams,
  type LaunchResult,
  LaunchResultSchema,
  METHOD_BROWSER_CLOSE,
  METHOD_BROWSER_LAUNCH,
  METHOD_CAPTURE_LOGIN,
  METHOD_HELLO,
  METHOD_SESSION_RESTORE,
  METHOD_STORAGE_STATE,
  METHOD_WAIT_FOR_LOGIN,
  METHOD_WORKFLOW_CANCEL,
  METHOD_WORKFLOW_RUN,
  PROTOCOL_VERSION,
  type RunParams,
  type WaitForLoginParams,
  type WaitForLoginResult,
  WaitForLoginResultSchema,
} from '@tact/contracts';
import { childProcessEnv } from '../config/env.js';
import { isFile } from '../config/paths.js';
import { DOUYIN_HOME } from '../constants.js';
import { AppError, HostProtocolError } from '../errors.js';
import type { EventHub } from '../events.js';
import { ProcessGuard } from '../platform/process-tree.js';
import { type HostHandleOutcome, type HostHandler, type HostHandlerFn, Transport } from './transport.js';

/** How long `spawn` waits for the sidecar's `ready` notification. */
const READY_TIMEOUT_MS = 15_000;
/** Deadline for the final `browser.close` during shutdown. */
const SHUTDOWN_GRACE_MS = 3_000;
/** Browser launch is slower than a normal RPC (cold start, profile lock). */
const LAUNCH_TIMEOUT_MS = 90_000;
/** Login waits up to 180s for the user plus panel settle; transport must outlast it. */
const LOGIN_TIMEOUT_MS = 200_000;

export interface SidecarContext {
  sidecarPath: string;
  env?: Record<string, string>;
  handler: HostHandler;
  events: EventHub;
}

/** Per-method deadline. `null` means "wait until cancelled". */
export function timeoutFor(method: string): number | null {
  if (method === METHOD_WORKFLOW_RUN) return null;
  if (method === METHOD_CAPTURE_LOGIN || method === METHOD_WAIT_FOR_LOGIN) return LOGIN_TIMEOUT_MS;
  if (method === METHOD_BROWSER_LAUNCH) return LAUNCH_TIMEOUT_MS;
  return 30_000;
}

function toHostHandlerFn(handler: HostHandler): HostHandlerFn {
  return async (method, params): Promise<HostHandleOutcome> => {
    try {
      return { ok: true, result: await handler.handle(method, params) };
    } catch (err) {
      if (err instanceof HostProtocolError) {
        return { ok: false, error: { code: err.code, message: err.message, retryable: false } };
      }
      if (err instanceof AppError) {
        return { ok: false, error: { code: err.code, message: err.display(), retryable: false } };
      }
      return {
        ok: false,
        error: {
          code: 'E_INTERNAL',
          message: err instanceof Error ? err.message : String(err),
          retryable: false,
        },
      };
    }
  };
}

function payloadVersion(payload: unknown): string | null {
  if (payload && typeof payload === 'object' && 'version' in payload) {
    const v = (payload as { version?: unknown }).version;
    if (typeof v === 'string') return v;
  }
  return null;
}

export class Sidecar {
  private readonly transport: Transport;
  private readonly guard: ProcessGuard | null;
  private readonly events: EventHub;
  private version = '';

  private constructor(transport: Transport, guard: ProcessGuard | null, events: EventHub) {
    this.transport = transport;
    this.guard = guard;
    this.events = events;
  }

  static async spawn(ctx: SidecarContext): Promise<Sidecar> {
    if (!isFile(ctx.sidecarPath)) {
      throw new AppError('E_SIDECAR', `sidecar 可执行文件不存在: ${ctx.sidecarPath}`);
    }
    ctx.events.sidecarState('starting', '正在启动 sidecar');

    let guard: ProcessGuard;
    try {
      guard = ProcessGuard.spawn(ctx.sidecarPath, [], {
        env: childProcessEnv(ctx.env ?? {}),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      throw new AppError(
        'E_SIDECAR',
        `无法启动 sidecar: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const stdout = guard.child.stdout;
    const stderr = guard.child.stderr;
    const stdin = guard.child.stdin;
    if (!stdout) throw new AppError('E_SIDECAR', '无法获取 sidecar stdout');
    if (!stderr) throw new AppError('E_SIDECAR', '无法获取 sidecar stderr');
    if (!stdin) throw new AppError('E_SIDECAR', '无法获取 sidecar stdin');

    const transport = new Transport(stdout, stderr, stdin, toHostHandlerFn(ctx.handler));
    const sidecar = new Sidecar(transport, guard, ctx.events);

    const ready = await transport.waitReady(READY_TIMEOUT_MS).then(
      (payload) => ({ ok: true as const, payload }),
      (err: unknown) => ({ ok: false as const, err: AppError.from(err) }),
    );
    if (ready.ok) {
      const version = payloadVersion(ready.payload);
      if (version) sidecar.version = version;
    } else {
      console.warn('[tact] ready wait failed; trying hello:', ready.err.display());
      try {
        const value = await transport.request(METHOD_HELLO, { protocol: PROTOCOL_VERSION }, READY_TIMEOUT_MS);
        const version = payloadVersion(value);
        if (version) sidecar.version = version;
      } catch (helloErr) {
        const err = AppError.from(helloErr);
        sidecar.killNow();
        ctx.events.sidecarState('crashed', `sidecar 启动失败: ${err.display()}`);
        throw new AppError(
          'E_SIDECAR',
          `sidecar 启动失败（未在 ${READY_TIMEOUT_MS / 1000}s 内就绪）: ${err.display()}`,
        );
      }
    }

    ctx.events.sidecarState('ready', 'sidecar 已就绪');
    return sidecar;
  }

  getVersion(): string {
    return this.version;
  }

  call(method: string, params: unknown): Promise<unknown> {
    return this.transport.request(method, params, timeoutFor(method));
  }

  callTimeout(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    return this.transport.request(method, params, timeoutMs);
  }

  notify(method: string, params: unknown): Promise<void> {
    return this.transport.notify(method, params);
  }

  async launchBrowser(params: LaunchParams): Promise<LaunchResult> {
    const value = await this.call(METHOD_BROWSER_LAUNCH, params);
    return LaunchResultSchema.parse(value);
  }

  async closeBrowser(): Promise<void> {
    await this.call(METHOD_BROWSER_CLOSE, { force: true });
  }

  async closeBrowserQuickly(timeoutMs: number): Promise<void> {
    await this.callTimeout(METHOD_BROWSER_CLOSE, { force: true }, timeoutMs);
  }

  async storageState(): Promise<unknown> {
    const value = await this.call(METHOD_STORAGE_STATE, {});
    if (value && typeof value === 'object' && 'storageState' in value) {
      return (value as { storageState?: unknown }).storageState ?? null;
    }
    return null;
  }

  async restoreSession(storageState: unknown): Promise<void> {
    await this.call(METHOD_SESSION_RESTORE, { storageState });
  }

  /** Douyin handshake: navigate to feed home, wait for panel clear, verify localStorage flag. */
  async captureLogin(timeoutMs: number): Promise<WaitForLoginResult> {
    const deadline = Math.max(1, timeoutMs) + 15_000;
    const value = await this.callTimeout(METHOD_CAPTURE_LOGIN, { url: DOUYIN_HOME, timeoutMs }, deadline);
    return WaitForLoginResultSchema.parse(value);
  }

  async waitForLogin(params: WaitForLoginParams): Promise<WaitForLoginResult> {
    const raw = params as { timeoutMs?: number };
    const timeoutMs = Number(raw.timeoutMs ?? 0);
    const deadline = Math.max(1, timeoutMs) + 15_000;
    const value = await this.callTimeout(METHOD_WAIT_FOR_LOGIN, params, deadline);
    return WaitForLoginResultSchema.parse(value);
  }

  /** No timeout: bounded by `maxDuration` plus the cancel token. */
  runWorkflow(params: RunParams): Promise<unknown> {
    return this.transport.request(METHOD_WORKFLOW_RUN, params, null);
  }

  async cancelWorkflow(jobId: string): Promise<void> {
    await this.call(METHOD_WORKFLOW_CANCEL, { jobId });
  }

  async shutdown(): Promise<void> {
    try {
      await this.closeBrowserQuickly(SHUTDOWN_GRACE_MS);
    } catch {
      // best effort
    }
    await this.transport.close();
    this.killNow();
    this.events.sidecarState('stopped', 'sidecar 已停止');
  }

  killNow(): void {
    this.guard?.killTree();
  }
}

/** JSON payload carried by `ready` / `hello`. */
export function readyPayload(version: string, platform: string): Record<string, unknown> {
  return {
    protocol: PROTOCOL_VERSION,
    version,
    platform,
    capabilities: ['browser', 'workflow', 'douyin'],
  };
}

/** Turn a decoded frame into a method name for logging without cloning params. */
export function frameMethod(frame: Frame): string | null {
  if (frame.kind === 'request' || frame.kind === 'notification') return frame.method;
  return null;
}
