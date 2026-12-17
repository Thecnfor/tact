import type { Readable, Writable } from 'node:stream';
import {
  type ProtocolError as ContractProtocolError,
  decodeFrameLine,
  encodeFrameLine,
  type Frame,
  type ResponseFrame,
  RpcError,
} from '@tact/contracts';
import { AppError } from '../errors.js';

/** Default request timeout. `workflow.run` never uses it. */
export const DEFAULT_TIMEOUT_MS = 30_000;

/** Host-side handler for sidecar → host requests (`host.*` / `event`). */
export interface HostHandler {
  handle(method: string, params: unknown): Promise<unknown>;
}

export interface HostRequestError {
  code: string;
  message: string;
  retryable: boolean;
}

export type HostHandleOutcome = { ok: true; result: unknown } | { ok: false; error: HostRequestError };

export type HostHandlerFn = (method: string, params: unknown) => Promise<HostHandleOutcome>;

interface PendingEntry {
  resolve: (value: unknown) => void;
  reject: (err: RpcError) => void;
}

interface ReadyWaiter {
  resolve: () => void;
  reject: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * NDJSON transport for sidecar pipes: one stdout reader, one stderr drain, and
 * a serialized write queue so concurrent callers never interleave bytes inside
 * a frame. Pending requests are keyed `r-<n>` starting at 1.
 */
export class Transport {
  private nextId = 1;
  private readonly pending = new Map<string, PendingEntry>();
  private stdin: Writable | null;
  private dead: string | null = null;
  private readyPayload: unknown = null;
  private readyWaiters: ReadyWaiter[] = [];
  private buffer = '';
  private writeChain: Promise<void> = Promise.resolve();
  private readerStopped = false;

  constructor(stdout: Readable, stderr: Readable, stdin: Writable, handler: HostHandlerFn) {
    this.stdin = stdin;
    stdout.setEncoding('utf8');
    stdout.on('data', (chunk: string) => this.onData(chunk, handler));
    stdout.on('end', () => {
      if (this.readerStopped) return;
      console.warn('[tact] sidecar stdout EOF');
      this.failAll('sidecar stdout closed');
    });
    stdout.on('error', (err: Error) => {
      if (this.readerStopped) return;
      console.error('[tact] sidecar stdout read error:', err.message);
      this.failAll(`sidecar stdout read error: ${err.message}`);
    });
    stderr.setEncoding('utf8');
    let errBuffer = '';
    stderr.on('data', (chunk: string) => {
      errBuffer += chunk;
      const lines = errBuffer.split(/\r?\n/);
      errBuffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) console.debug('[tact-sidecar]', line);
      }
    });
  }

  private onData(chunk: string, handler: HostHandlerFn): void {
    if (this.readerStopped) return;
    this.buffer += chunk;
    for (;;) {
      const newline = this.buffer.indexOf('\n');
      if (newline < 0) {
        if (Buffer.byteLength(this.buffer, 'utf8') > 8 * 1024 * 1024) {
          console.error('[tact] sidecar frame exceeded the size cap');
          this.failAll('sidecar frame exceeded the size cap');
          this.readerStopped = true;
        }
        return;
      }
      let line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (!line.trim()) continue;
      if (Buffer.byteLength(line, 'utf8') > 8 * 1024 * 1024) {
        console.error('[tact] sidecar frame exceeded the size cap');
        this.failAll('sidecar frame exceeded the size cap');
        this.readerStopped = true;
        return;
      }
      this.handleLine(line, handler);
    }
  }

  private handleLine(line: string, handler: HostHandlerFn): void {
    let frame: Frame;
    try {
      frame = decodeFrameLine(line);
    } catch (err) {
      console.warn('[tact] malformed frame:', err instanceof Error ? err.message : String(err));
      return;
    }
    if (frame.kind === 'response') {
      this.resolveResponse(frame);
      return;
    }
    if (frame.kind === 'request') {
      void this.handleRequest(frame.id, frame.method, frame.params, handler);
      return;
    }
    const method = frame.method;
    const params = frame.params;
    if (method === 'ready') {
      this.readyPayload = params;
      this.wakeReady();
      return;
    }
    if (method === 'event') {
      void handler('event', params).then((outcome) => {
        if (!outcome.ok) {
          console.warn('[tact] event notification rejected:', outcome.error.message);
        }
      });
      return;
    }
    console.debug(`[tact] notification ${method}`);
  }

  private async handleRequest(
    id: string,
    method: string,
    params: unknown,
    handler: HostHandlerFn,
  ): Promise<void> {
    let outcome: HostHandleOutcome;
    try {
      outcome = await handler(method, params);
    } catch (err) {
      outcome = {
        ok: false,
        error: {
          code: 'E_INTERNAL',
          message: err instanceof Error ? err.message : String(err),
          retryable: false,
        },
      };
    }
    const frame: ResponseFrame = outcome.ok
      ? { v: 1, kind: 'response', id, ok: true, result: outcome.result }
      : { v: 1, kind: 'response', id, ok: false, error: outcome.error };
    try {
      await this.writeFrame(frame);
    } catch (err) {
      console.warn('[tact] response write failed:', err instanceof Error ? err.message : String(err));
    }
  }

  private resolveResponse(response: ResponseFrame): void {
    const entry = this.pending.get(response.id);
    if (!entry) {
      console.debug(`[tact] late response for ${response.id}`);
      return;
    }
    this.pending.delete(response.id);
    if (response.ok) {
      entry.resolve(response.result ?? null);
      return;
    }
    const error: ContractProtocolError = response.error ?? {
      code: 'E_INTERNAL',
      message: 'sidecar returned an error without detail',
      retryable: false,
    };
    entry.reject(new RpcError(error.code, error.message, error.retryable));
  }

  /** Mark the pipe dead, reject every pending call, and wake ready waiters. */
  failAll(message: string): void {
    if (this.dead === null) this.dead = message;
    for (const waiter of this.readyWaiters.splice(0)) {
      if (waiter.timer) clearTimeout(waiter.timer);
      waiter.reject(new AppError('E_SIDECAR', message));
    }
    const entries = [...this.pending.values()];
    this.pending.clear();
    for (const entry of entries) {
      entry.reject(new RpcError('E_BROWSER_GONE', message, true));
    }
  }

  private wakeReady(): void {
    for (const waiter of this.readyWaiters.splice(0)) {
      if (waiter.timer) clearTimeout(waiter.timer);
      waiter.resolve();
    }
  }

  /** Wait until the sidecar announces `ready`, the pipe dies, or timeout. */
  async waitReady(timeoutMs: number): Promise<unknown> {
    if (this.readyPayload !== null) return this.readyPayload;
    if (this.dead !== null) throw new AppError('E_SIDECAR', this.dead);
    await new Promise<void>((resolve, reject) => {
      const waiter: ReadyWaiter = { resolve, reject };
      waiter.timer = setTimeout(() => {
        this.readyWaiters = this.readyWaiters.filter((w) => w !== waiter);
        reject(new AppError('E_SIDECAR', `sidecar 未在 ${Math.floor(timeoutMs / 1000)}s 内发送 ready`));
      }, timeoutMs);
      this.readyWaiters.push(waiter);
    });
    if (this.readyPayload !== null) return this.readyPayload;
    throw new AppError('E_SIDECAR', this.dead ?? 'sidecar 未发送 ready');
  }

  /** `null` until the pipe is unusable, then the failure reason. */
  failure(): string | null {
    return this.dead;
  }

  private async writeFrame(frame: Frame): Promise<void> {
    if (this.dead !== null) throw new AppError('E_SIDECAR', this.dead);
    let line: string;
    try {
      line = encodeFrameLine(frame);
    } catch (err) {
      if (err instanceof RpcError) throw AppError.protocol(err.code, err.message);
      throw AppError.from(err);
    }
    const task = this.writeChain.then(async () => {
      if (this.dead !== null) throw new AppError('E_SIDECAR', this.dead);
      const stdin = this.stdin;
      if (!stdin) throw new AppError('E_SIDECAR', 'sidecar stdin closed');
      await new Promise<void>((resolve, reject) => {
        stdin.write(`${line}\n`, (err) => {
          if (err) reject(new AppError('E_IO', err.message));
          else resolve();
        });
      });
    });
    this.writeChain = task.catch(() => undefined);
    return task;
  }

  /** Issue a request and await its response. `timeoutMs === null` waits forever. */
  async request(method: string, params: unknown, timeoutMs: number | null): Promise<unknown> {
    if (this.dead !== null) throw new AppError('E_SIDECAR', this.dead);
    const id = `r-${this.nextId++}`;
    const promise = new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    try {
      await this.writeFrame({ v: 1, kind: 'request', id, method, params });
    } catch (err) {
      this.pending.delete(id);
      throw err;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (timeoutMs === null) {
        return await promise;
      }
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(AppError.protocol('E_TIMEOUT', `${method} 超时（${Math.floor(timeoutMs / 1000)}s）`));
        }, timeoutMs);
      });
      return await Promise.race([promise, timeout]);
    } catch (err) {
      if (err instanceof RpcError) {
        throw AppError.protocol(err.code, err.message);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async notify(method: string, params: unknown): Promise<void> {
    await this.writeFrame({ v: 1, kind: 'notification', method, params });
  }

  /** Close stdin so the child observes EOF, then fail any stragglers. */
  async close(): Promise<void> {
    const stdin = this.stdin;
    this.stdin = null;
    try {
      stdin?.end();
    } catch {
      // already closed
    }
    this.failAll('sidecar shutting down');
  }
}
