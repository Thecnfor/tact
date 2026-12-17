/**
 * Sidecar entry point: NDJSON over stdio.
 *
 * stdin  ← requests from the desktop host (`r-*` ids)
 * stdout → responses + `event`/`ready` notifications
 * stderr → diagnostics only (host forwards, never parses)
 *
 * Two invariants:
 *  1. A handler failure never escapes the loop — it becomes
 *     `{ok:false,error:{code,message,retryable}}`.
 *  2. A frame we cannot even decode is fatal: we log and exit 1, because the
 *     host must restart us rather than continue with a desynchronised pipe.
 */

import type { Readable } from "node:stream";
import * as browser from "./browser.ts";
import { DOUYIN_HOME } from "./douyin.ts";
import { createInterceptor, runWorkflow } from "./workflow.ts";
import type { WorkflowHost } from "./workflow.ts";
import { MAX_FRAME_BYTES, PROTOCOL_VERSION, RpcError } from "./protocol.ts";
import type {
  EventKind,
  Frame,
  LaunchParams,
  NotificationFrame,
  RequestFrame,
  ResponseFrame,
  RunParams,
  ScreenshotParams,
  StorageState,
  WaitForLoginParams,
} from "./protocol.ts";

declare const __SIDECAR_VERSION__: string | undefined;

const VERSION = typeof __SIDECAR_VERSION__ === "string" ? __SIDECAR_VERSION__ : "0.2.0";
const PLATFORM = process.platform;
const CAPABILITIES = ["browser", "workflow", "douyin"] as const;

const METHOD_HELLO = "hello";
const METHOD_BROWSER_LAUNCH = "browser.launch";
const METHOD_BROWSER_CLOSE = "browser.close";
const METHOD_STORAGE_STATE = "session.storageState";
const METHOD_SESSION_RESTORE = "session.restore";
const METHOD_WAIT_FOR_LOGIN = "session.waitForLogin";
const METHOD_CAPTURE_LOGIN = "session.captureLogin";
const METHOD_WORKFLOW_RUN = "workflow.run";
const METHOD_WORKFLOW_CANCEL = "workflow.cancel";
const METHOD_SCREENSHOT = "page.screenshot";

const HOST_TIMEOUT_MS = 30_000;

// --- error mapping ---------------------------------------------------------

const RETRYABLE: Record<string, true> = { E_TIMEOUT: true, E_NAVIGATION: true };

const KNOWN_CODES: Record<string, true> = {
  E_PROTOCOL: true,
  E_FRAME_TOO_LARGE: true,
  E_TIMEOUT: true,
  E_BROWSER_LAUNCH: true,
  E_BROWSER_GONE: true,
  E_NAVIGATION: true,
  E_UPLOAD: true,
  E_CANCELLED: true,
  E_VERIFY_TIMEOUT: true,
  E_INTERNAL: true,
};

interface WireError {
  code: string;
  message: string;
  retryable: boolean;
}

function toWireError(cause: unknown): WireError {
  if (cause instanceof RpcError) {
    return { code: cause.code, message: cause.message, retryable: cause.retryable || RETRYABLE[cause.code] === true };
  }
  const err = cause instanceof Error ? cause : new Error(String(cause));
  const code = KNOWN_CODES[err.name] ? err.name : "E_INTERNAL";
  return { code, message: err.message || code, retryable: RETRYABLE[code] === true };
}

function log(message: string): void {
  process.stderr.write(`[tact-sidecar] ${message}\n`);
}

// --- stdout ----------------------------------------------------------------

function writeFrame(frame: Frame): void {
  let line: string;
  try {
    line = JSON.stringify(frame);
  } catch (cause) {
    log(`failed to encode frame: ${(cause as Error).message}`);
    return;
  }
  if (line.includes("\n")) line = line.replace(/\n/g, "\\n");
  process.stdout.write(`${line}\n`);
}

function respond(id: string, result: unknown): void {
  writeFrame({ v: PROTOCOL_VERSION, kind: "response", id, ok: true, result } satisfies ResponseFrame);
}

function respondError(id: string, error: WireError): void {
  writeFrame({ v: PROTOCOL_VERSION, kind: "response", id, ok: false, error } satisfies ResponseFrame);
}

function notify(method: string, params: unknown): void {
  writeFrame({ v: PROTOCOL_VERSION, kind: "notification", method, params } satisfies NotificationFrame);
}

function notifyEvent(params: {
  jobId: string;
  seq: number;
  kind: EventKind;
  message: string;
  payload?: unknown;
}): void {
  notify("event", { ...params, at: Math.floor(Date.now() / 1000) });
}

// --- host RPC (sidecar → host) ---------------------------------------------

interface PendingHost {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingHost = new Map<string, PendingHost>();
let hostSeq = 0;

function hostCall<T>(method: string, params: unknown, timeoutMs = HOST_TIMEOUT_MS): Promise<T> {
  const id = `s-${++hostSeq}`;
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();
  const timer = setTimeout(() => {
    pendingHost.delete(id);
    reject(new RpcError("E_TIMEOUT", `${method} timed out after ${timeoutMs}ms`, true));
  }, Math.max(1, timeoutMs));
  pendingHost.set(id, { resolve, reject, timer });
  writeFrame({ v: PROTOCOL_VERSION, kind: "request", id, method, params });
  return promise as Promise<T>;
}

function settleHost(frame: ResponseFrame): void {
  const pending = pendingHost.get(frame.id);
  if (!pending) return;
  pendingHost.delete(frame.id);
  clearTimeout(pending.timer);
  if (frame.ok) {
    pending.resolve(frame.result);
    return;
  }
  const error = frame.error;
  pending.reject(new RpcError(error?.code ?? "E_INTERNAL", error?.message ?? "host call failed", error?.retryable ?? false));
}

// --- session state ---------------------------------------------------------

interface SidecarState {
  session: browser.BrowserSession | null;
  runningJobId: string | null;
  cancelled: Set<string>;
  eventSeq: Map<string, number>;
}

const state: SidecarState = {
  session: null,
  runningJobId: null,
  cancelled: new Set(),
  eventSeq: new Map(),
};

function requireSession(): browser.BrowserSession {
  if (!state.session) throw new RpcError("E_BROWSER_GONE", "no browser session; call browser.launch first");
  return state.session;
}

// --- method handlers -------------------------------------------------------

type Handler = (params: unknown) => Promise<unknown>;

function asRecord(params: unknown): Record<string, unknown> {
  return params && typeof params === "object" ? (params as Record<string, unknown>) : {};
}

const handlers: Record<string, Handler> = {
  [METHOD_HELLO]: async () => ({
    protocol: PROTOCOL_VERSION,
    version: VERSION,
    platform: PLATFORM,
    capabilities: [...CAPABILITIES],
  }),

  [METHOD_BROWSER_LAUNCH]: async (params) => {
    const launchParams = asRecord(params) as unknown as LaunchParams;
    if (!launchParams.executablePath || !launchParams.userDataDir) {
      throw new RpcError("E_PROTOCOL", "browser.launch requires executablePath and userDataDir");
    }
    if (state.session) {
      await browser.close(state.session, true).catch(() => undefined);
      state.session = null;
    }
    const outcome = await browser.launch(launchParams);
    state.session = outcome.session;
    return { pid: outcome.pid, version: outcome.version, browserVersion: outcome.browserVersion };
  },

  [METHOD_BROWSER_CLOSE]: async (params) => {
    const force = asRecord(params).force === true;
    const session = state.session;
    state.session = null;
    if (!session) return { closed: true };
    return browser.close(session, force);
  },

  [METHOD_STORAGE_STATE]: async () => {
    const session = requireSession();
    return { storageState: await browser.storageState(session) };
  },

  [METHOD_SESSION_RESTORE]: async (params) => {
    const session = requireSession();
    const raw = asRecord(params).storageState;
    if (!raw || typeof raw !== "object") throw new RpcError("E_PROTOCOL", "session.restore requires storageState");
    return browser.restore(session, raw as StorageState);
  },

  [METHOD_WAIT_FOR_LOGIN]: async (params) => {
    const session = requireSession();
    const loginParams = asRecord(params) as unknown as WaitForLoginParams;
    if (!loginParams.flagKey || loginParams.flagValue === undefined) {
      throw new RpcError("E_PROTOCOL", "session.waitForLogin requires flagKey and flagValue");
    }
    return browser.waitForLogin(session, loginParams);
  },

  /** The Douyin handshake: navigate, wait for the panel to clear, verify the flag. */
  [METHOD_CAPTURE_LOGIN]: async (params) => {
    const session = requireSession();
    const raw = asRecord(params);
    const url = typeof raw.url === "string" && raw.url.length > 0 ? raw.url : DOUYIN_HOME;
    const timeoutMs = typeof raw.timeoutMs === "number" ? raw.timeoutMs : undefined;
    return browser.captureLogin(session, { url, timeoutMs });
  },

  [METHOD_SCREENSHOT]: async (params) => {
    const session = requireSession();
    const shot = asRecord(params) as unknown as ScreenshotParams;
    if (!shot.path) throw new RpcError("E_PROTOCOL", "page.screenshot requires path");
    return browser.screenshot(session, shot.path, shot.fullPage === true);
  },

  [METHOD_WORKFLOW_CANCEL]: async (params) => {
    const jobId = asRecord(params).jobId;
    if (typeof jobId !== "string") throw new RpcError("E_PROTOCOL", "workflow.cancel requires jobId");
    state.cancelled.add(jobId);
    return { cancelled: true };
  },

  [METHOD_WORKFLOW_RUN]: async (params) => {
    const session = requireSession();
    const run = asRecord(params) as unknown as RunParams;
    const jobId = typeof run.jobId === "string" ? run.jobId : "";
    if (jobId.length === 0) throw new RpcError("E_PROTOCOL", "workflow.run requires jobId");
    if (state.runningJobId && state.runningJobId !== jobId) {
      throw new RpcError("E_INTERNAL", `workflow already running for job ${state.runningJobId}`);
    }

    // The engine is Douyin-specific; the host supplies only the entry URL.
    const url = typeof run.url === "string" && run.url.length > 0 ? run.url : DOUYIN_HOME;
    const limits = run.limits ?? { maxDurationMs: 30 * 60_000, maxItems: 10 };

    state.runningJobId = jobId;
    state.cancelled.delete(jobId);
    state.eventSeq.set(jobId, 0);

    const interceptor = createInterceptor(session.page);
    const host: WorkflowHost = {
      call: <T>(method: string, hostParams: unknown, timeoutMs?: number) => hostCall<T>(method, hostParams, timeoutMs),
      emit: (kind, message, payload) => {
        const seq = state.eventSeq.get(jobId) ?? 0;
        state.eventSeq.set(jobId, seq + 1);
        notifyEvent({ jobId, seq, kind, message, payload });
      },
    };

    try {
      return await runWorkflow({
        jobId,
        url,
        limits,
        context: run.context,
        page: session.page,
        interceptor,
        host,
        isCancelled: () => state.cancelled.has(jobId),
      });
    } finally {
      interceptor.dispose();
      state.runningJobId = null;
      state.cancelled.delete(jobId);
      state.eventSeq.delete(jobId);
    }
  },
};

async function dispatch(frame: RequestFrame): Promise<void> {
  const handler = handlers[frame.method];
  if (!handler) {
    respondError(frame.id, { code: "E_PROTOCOL", message: `unknown method: ${frame.method}`, retryable: false });
    return;
  }
  try {
    const result = await handler(frame.params);
    respond(frame.id, result ?? null);
  } catch (cause) {
    respondError(frame.id, toWireError(cause));
  }
}

function handleFrame(frame: Frame): void {
  if (frame.kind === "response") {
    settleHost(frame);
    return;
  }
  if (frame.kind === "request") {
    void dispatch(frame);
    return;
  }
  // Host notifications are not part of the contract; log and ignore.
  log(`ignoring notification "${frame.method}"`);
}

// --- stdin line reader -----------------------------------------------------

/**
 * Splits stdin into newline-delimited frames with a hard byte cap. A line that
 * exceeds the cap is fatal: the pipe is desynchronised and the host must
 * restart us rather than read garbage.
 */
function readFrames(stream: Readable, onLine: (line: string) => void, onFatal: (reason: string) => void): void {
  // A string buffer is safe: `\n` is ASCII and can never appear inside a
  // multi-byte UTF-8 sequence, so splitting on it never corrupts a character.
  let buffer = "";
  let pendingBytes = 0;

  stream.setEncoding("utf8");
  stream.on("data", (chunk: string) => {
    buffer += chunk;
    pendingBytes += Buffer.byteLength(chunk, "utf8");

    let newlineIndex = buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      let line = buffer.slice(0, newlineIndex);
      const consumed = Buffer.byteLength(line, "utf8") + 1;
      buffer = buffer.slice(newlineIndex + 1);
      pendingBytes -= consumed;
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.length > 0) {
        if (Buffer.byteLength(line, "utf8") > MAX_FRAME_BYTES) {
          onFatal(`E_FRAME_TOO_LARGE: line of ${line.length} bytes exceeds ${MAX_FRAME_BYTES}`);
          return;
        }
        onLine(line);
      }
      newlineIndex = buffer.indexOf("\n");
    }

    if (pendingBytes > MAX_FRAME_BYTES) {
      onFatal(`E_FRAME_TOO_LARGE: unterminated frame exceeds ${MAX_FRAME_BYTES} bytes`);
    }
  });

  stream.on("error", (cause: Error) => onFatal(`stdin error: ${cause.message}`));
}

function decode(line: string): Frame {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch (cause) {
    throw new RpcError("E_PROTOCOL", `malformed frame: ${(cause as Error).message}`);
  }
  if (!parsed || typeof parsed !== "object") throw new RpcError("E_PROTOCOL", "frame must be a JSON object");
  const record = parsed as Record<string, unknown>;
  const kind = record.kind;
  if (kind !== "request" && kind !== "response" && kind !== "notification") {
    throw new RpcError("E_PROTOCOL", `unknown frame kind: ${String(kind)}`);
  }
  if (typeof record.v === "number" && record.v !== PROTOCOL_VERSION) {
    throw new RpcError("E_PROTOCOL", `unsupported protocol version ${record.v}`);
  }
  if (kind === "request" && (typeof record.id !== "string" || typeof record.method !== "string")) {
    throw new RpcError("E_PROTOCOL", "request frame needs string id and method");
  }
  if (kind === "response" && typeof record.id !== "string") {
    throw new RpcError("E_PROTOCOL", "response frame needs a string id");
  }
  if (kind === "notification" && typeof record.method !== "string") {
    throw new RpcError("E_PROTOCOL", "notification frame needs a string method");
  }
  return parsed as Frame;
}

// --- lifecycle -------------------------------------------------------------

let exiting = false;

async function shutdown(exitCode: number): Promise<void> {
  if (exiting) return;
  exiting = true;
  for (const [id, pending] of pendingHost) {
    clearTimeout(pending.timer);
    pending.reject(new RpcError("E_CANCELLED", `sidecar shutting down (${id})`));
  }
  pendingHost.clear();
  if (state.session) {
    await browser.close(state.session, true).catch(() => undefined);
    state.session = null;
  }
  process.exit(exitCode);
}

function fatal(reason: string): void {
  log(`fatal: ${reason}`);
  void shutdown(1);
}

function boot(): void {
  notify("ready", {
    protocol: PROTOCOL_VERSION,
    version: VERSION,
    platform: PLATFORM,
    capabilities: [...CAPABILITIES],
  });

  readFrames(
    process.stdin,
    (line) => {
      let frame: Frame;
      try {
        frame = decode(line);
      } catch (cause) {
        // Cannot route an undecodable frame; the pipe is untrustworthy.
        fatal((cause as Error).message);
        return;
      }
      try {
        handleFrame(frame);
      } catch (cause) {
        log(`unexpected frame handling error: ${(cause as Error).message}`);
      }
    },
    fatal,
  );

  process.stdin.on("end", () => {
    log("stdin closed; shutting down");
    void shutdown(0);
  });

  process.on("SIGTERM", () => void shutdown(0));
  process.on("SIGINT", () => void shutdown(0));
  process.on("uncaughtException", (cause) => log(`uncaught: ${cause.message}`));
  process.on("unhandledRejection", (cause) => log(`unhandled rejection: ${String(cause)}`));
}

if (import.meta.main) {
  boot();
}

export { boot, hostCall, toWireError };
