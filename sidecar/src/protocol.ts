/**
 * Wire protocol shared by the sidecar and the desktop host.
 * Mirrors `@tact/contracts` — keep field names identical (camelCase on the wire).
 */

export const PROTOCOL_VERSION = 1;
export const MAX_FRAME_BYTES = 8 * 1024 * 1024;

export interface RequestFrame {
  v: number;
  kind: "request";
  id: string;
  method: string;
  params?: unknown;
}

export interface ResponseFrame {
  v: number;
  kind: "response";
  id: string;
  ok: boolean;
  result?: unknown;
  error?: ProtocolError;
}

export interface NotificationFrame {
  v: number;
  kind: "notification";
  method: string;
  params?: unknown;
}

export type Frame = RequestFrame | ResponseFrame | NotificationFrame;

export interface ProtocolError {
  code: string;
  message: string;
  retryable?: boolean;
}

export class RpcError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

// --- host -> sidecar params -------------------------------------------------

export interface Viewport {
  width: number;
  height: number;
}

export interface LaunchParams {
  executablePath: string;
  headless: boolean;
  userDataDir: string;
  proxy?: string;
  args?: string[];
  viewport?: Viewport;
  timeoutMs?: number;
  /** Opened as the initial page. Passed to `goto`, never as a launch argument
   *  (Chrome rejects a positional URL when launched by the driver). */
  startUrl?: string;
}

export interface LaunchResult {
  pid: number | null;
  version: string;
  browserVersion: string;
}

export interface WaitForLoginParams {
  readySelector?: string;
  flagKey: string;
  flagValue: string;
  timeoutMs: number;
  settleMs?: number;
}

export interface WaitForLoginResult {
  storageState: StorageState;
  elapsedMs: number;
}

export interface RunLimits {
  maxDurationMs: number;
  maxItems: number;
}

export interface DwellWire {
  enabled: boolean;
  minSeconds: number;
  maxSeconds: number;
}

export interface ActivityWire {
  enabled: boolean;
  richMinRecent: number;
  richWindowHours: number;
  sparseMinRecent: number;
  sparseWindowHours: number;
}

export interface RunContext {
  dwell?: DwellWire;
  activity?: ActivityWire;
}

export interface RunParams {
  jobId: string;
  url: string;
  plan: Plan;
  limits: RunLimits;
  context?: RunContext;
}

// --- host RPC (sidecar -> host) --------------------------------------------

export interface Item {
  key: string;
  title: string;
  author: string;
  tags: string[];
  url?: string | null;
  itemType: number;
  signalTimestamps: number[];
  totalSignals: number;
}

/** `host.activity` — the host engine owns the thresholds. */
export type Action = "run" | "skip";

export interface Classification {
  action: Action;
  ruleGroupId?: string | null;
  fixture?: string | null;
  attachmentPath?: string | null;
  skipReason?: string | null;
  dwellMs: number;
}

export type Outcome = "confirmed" | "failed" | "skipped" | "untracked";

export interface JobCounts {
  attempted: number;
  confirmed: number;
  failed: number;
  skipped: number;
  untracked: number;
}

export interface ContinueDecision {
  continue: boolean;
  reason?: string | null;
}

export const EVENT_KINDS = [
  "ready",
  "loaded",
  "processing",
  "item-miss",
  "skip-nonstandard",
  "skip-blocked",
  "fast-skip",
  "dwell",
  "open-panel",
  "activity",
  "browse",
  "attempt",
  "confirmed",
  "failed",
  "inactive",
  "challenge",
  "challenge-cleared",
  "challenge-timeout",
  "challenge-error",
  "completed",
  "log",
] as const;

export type EventKind = (typeof EVENT_KINDS)[number];

export interface WorkflowSummary {
  jobId: string;
  attempted: number;
  confirmed: number;
  failed: number;
  skipped: number;
  untracked: number;
  stopReason: "completed" | "cancelled" | "max_duration" | "circuit_open" | "fatal";
  durationMs: number;
}

// --- Plan: the only target-specific contract ------------------------------

/** A resilient selector: tried in order, first hit wins. */
export interface SelectorSpec {
  css?: string;
  role?: string;
  name?: string;
  text?: string;
  attr?: string;
}

export interface PlanSelectors {
  item: SelectorSpec[];
  itemKeyAttr: string;
  itemTitle: SelectorSpec[];
  itemAuthor: SelectorSpec[];
  itemTags: SelectorSpec[];
  panelOpenKey: string;
  panelCloseKey: string;
  panelContainer: SelectorSpec[];
  actionInput: SelectorSpec[];
  actionSubmitKey: string;
  attachTrigger: SelectorSpec[];
  attachInput: SelectorSpec[];
  challengePanel: SelectorSpec[];
  nextKey: string;
  signalContainer: SelectorSpec[];
}

export interface PlanNetwork {
  /** URL substrings whose JSON responses carry item metadata. */
  itemResponseIncludes: string[];
  /** URL substrings for the engagement-signal list (timestamps). */
  signalResponseIncludes: string[];
  /** URL substrings for the submit response; `status_code`/`code` decides success. */
  submitResponseIncludes: string[];
  successPath: string[];
  successValue: number;
  /** How long to wait for the submit response before declaring failure. */
  submitTimeoutMs: number;
}

export interface Plan {
  id: string;
  name: string;
  url: string;
  selectors: PlanSelectors;
  network: PlanNetwork;
  /** Extra ms of settle after navigation. */
  settleMs?: number;
  /** Item types considered processable. */
  acceptedItemTypes?: number[];
}

export interface StorageState {
  cookies: unknown[];
  origins: unknown[];
}

export interface ScreenshotParams {
  path: string;
  fullPage?: boolean;
}
