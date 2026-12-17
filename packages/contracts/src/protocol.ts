import { z } from 'zod';
import {
  ActivityPolicySchema,
  type Classification,
  type ContinueDecision,
  DwellConfigSchema,
  type Item,
  ItemSchema,
  type JobCounts,
  JobCountsSchema,
  type Outcome,
  OutcomeSchema,
  type Settings,
  SettingsSchema,
} from './models.js';

/** Sidecar NDJSON contract — mirrors the frozen `protocol.rs` / `sidecar/src/protocol.ts`. */

export const PROTOCOL_VERSION = 1;
export const MAX_FRAME_BYTES = 8 * 1024 * 1024;

export interface RequestFrame {
  v: number;
  kind: 'request';
  id: string;
  method: string;
  params?: unknown;
}

export interface ResponseFrame {
  v: number;
  kind: 'response';
  id: string;
  ok: boolean;
  result?: unknown;
  error?: ProtocolError;
}

export interface NotificationFrame {
  v: number;
  kind: 'notification';
  method: string;
  params?: unknown;
}

export type Frame = RequestFrame | ResponseFrame | NotificationFrame;

export const ProtocolErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  retryable: z.boolean().default(false),
});
export type ProtocolError = z.infer<typeof ProtocolErrorSchema>;

export class RpcError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'RpcError';
  }
}

export const FrameSchema: z.ZodType<Frame> = z.discriminatedUnion('kind', [
  z.object({
    v: z.number().int(),
    kind: z.literal('request'),
    id: z.string(),
    method: z.string(),
    params: z.unknown().default({}),
  }),
  z.object({
    v: z.number().int(),
    kind: z.literal('response'),
    id: z.string(),
    ok: z.boolean(),
    result: z.unknown().optional(),
    error: ProtocolErrorSchema.optional(),
  }),
  z.object({
    v: z.number().int(),
    kind: z.literal('notification'),
    method: z.string(),
    params: z.unknown().default({}),
  }),
]);

export function decodeFrameLine(line: string): Frame {
  const bytes = new TextEncoder().encode(line).length;
  if (bytes > MAX_FRAME_BYTES) {
    throw new RpcError('E_FRAME_TOO_LARGE', `frame of ${bytes} bytes exceeds ${MAX_FRAME_BYTES}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch (err) {
    throw new RpcError('E_PROTOCOL', `malformed frame: ${err instanceof Error ? err.message : String(err)}`);
  }
  const result = FrameSchema.safeParse(parsed);
  if (!result.success) {
    throw new RpcError('E_PROTOCOL', `malformed frame: ${result.error.message}`);
  }
  return result.data;
}

export function encodeFrameLine(frame: Frame): string {
  let line = JSON.stringify(frame);
  if (line.includes('\n')) line = line.replaceAll('\n', '\\n');
  if (new TextEncoder().encode(line).length > MAX_FRAME_BYTES) {
    throw new RpcError('E_FRAME_TOO_LARGE', 'outbound frame too large');
  }
  return line;
}

// ---------------------------------------------------------------------------
// Method params / results
// ---------------------------------------------------------------------------

export const ViewportSchema = z.object({ width: z.number().int(), height: z.number().int() });
export type Viewport = z.infer<typeof ViewportSchema>;

export const LaunchParamsSchema = z.object({
  executablePath: z.string(),
  headless: z.boolean(),
  userDataDir: z.string(),
  proxy: z.string().nullable().optional(),
  args: z.array(z.string()).default([]),
  viewport: ViewportSchema.nullable().optional(),
  timeoutMs: z.number().int().default(30_000),
  startUrl: z.string().nullable().optional(),
});
export type LaunchParams = z.input<typeof LaunchParamsSchema>;

export const LaunchResultSchema = z.object({
  pid: z.number().int().nullable(),
  version: z.string(),
  browserVersion: z.string(),
});
export type LaunchResult = z.infer<typeof LaunchResultSchema>;

export const WaitForLoginParamsSchema = z.object({
  readySelector: z.string().nullable().optional(),
  flagKey: z.string(),
  flagValue: z.string(),
  timeoutMs: z.number().int(),
  settleMs: z.number().int().nullable().optional(),
});
export type WaitForLoginParams = z.input<typeof WaitForLoginParamsSchema>;

export const WaitForLoginResultSchema = z.object({
  storageState: z.unknown(),
  elapsedMs: z.number().int(),
});
export type WaitForLoginResult = z.infer<typeof WaitForLoginResultSchema>;

export const RunLimitsSchema = z.object({
  maxDurationMs: z.number().int(),
  maxItems: z.number().int(),
});
export type RunLimits = z.infer<typeof RunLimitsSchema>;

export const RunContextSchema = z.object({
  dwell: DwellConfigSchema.optional(),
  activity: ActivityPolicySchema.optional(),
});
export type RunContext = z.infer<typeof RunContextSchema>;

export const RunParamsSchema = z.object({
  jobId: z.string(),
  url: z.string(),
  plan: z.unknown(),
  limits: RunLimitsSchema,
  context: RunContextSchema.default({}),
});
export type RunParams = z.input<typeof RunParamsSchema>;

export const WorkflowSummarySchema = z.object({
  jobId: z.string(),
  attempted: z.number().int(),
  confirmed: z.number().int(),
  failed: z.number().int(),
  skipped: z.number().int(),
  untracked: z.number().int(),
  stopReason: z.string(),
  durationMs: z.number().int(),
});
export type WorkflowSummary = z.infer<typeof WorkflowSummarySchema>;

export const ClassifyParamsSchema = z.object({
  jobId: z.string(),
  seq: z.number().int(),
  item: ItemSchema,
});
export type ClassifyParams = z.infer<typeof ClassifyParamsSchema>;

export const ActivityVerdictSchema = z.object({ active: z.boolean(), detail: z.string() });
export type ActivityVerdict = z.infer<typeof ActivityVerdictSchema>;

export const RecordParamsSchema = z.object({
  jobId: z.string(),
  seq: z.number().int(),
  item: ItemSchema,
  outcome: OutcomeSchema,
  skipReason: z.string().nullable().optional(),
  fixture: z.string().nullable().optional(),
  ruleGroupId: z.string().nullable().optional(),
  attemptMs: z.number().int().nullable().optional(),
  httpStatus: z.number().int().nullable().optional(),
  detail: z.string().nullable().optional(),
});
export type RecordParams = z.infer<typeof RecordParamsSchema>;

export const ActivityParamsSchema = z.object({
  jobId: z.string(),
  seq: z.number().int(),
  item: ItemSchema,
});
export type ActivityParams = z.infer<typeof ActivityParamsSchema>;

export const ContinueParamsSchema = z.object({
  jobId: z.string(),
  counts: JobCountsSchema,
});
export type ContinueParams = z.infer<typeof ContinueParamsSchema>;

export const EventParamsSchema = z.object({
  jobId: z.string(),
  seq: z.number().int(),
  kind: z.string(),
  message: z.string(),
  payload: z.unknown().nullable().optional(),
  at: z.number().int().nullable().optional(),
});
export type EventParams = z.infer<typeof EventParamsSchema>;

export const METHOD_HELLO = 'hello';
export const METHOD_BROWSER_LAUNCH = 'browser.launch';
export const METHOD_BROWSER_CLOSE = 'browser.close';
export const METHOD_STORAGE_STATE = 'session.storageState';
export const METHOD_SESSION_RESTORE = 'session.restore';
export const METHOD_WAIT_FOR_LOGIN = 'session.waitForLogin';
export const METHOD_CAPTURE_LOGIN = 'session.captureLogin';
export const METHOD_WORKFLOW_RUN = 'workflow.run';
export const METHOD_WORKFLOW_CANCEL = 'workflow.cancel';
export const METHOD_SCREENSHOT = 'page.screenshot';

export const HOST_CLASSIFY = 'host.classify';
export const HOST_ACTIVITY = 'host.activity';
export const HOST_RECORD = 'host.record';
export const HOST_SHOULD_CONTINUE = 'host.shouldContinue';

export const EVENT_KINDS = [
  'ready',
  'loaded',
  'processing',
  'item-miss',
  'skip-nonstandard',
  'skip-blocked',
  'fast-skip',
  'dwell',
  'open-panel',
  'activity',
  'browse',
  'attempt',
  'confirmed',
  'failed',
  'inactive',
  'challenge',
  'challenge-cleared',
  'challenge-timeout',
  'challenge-error',
  'completed',
  'log',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** Typed shapes re-exported so both sides of the bridge share one vocabulary. */
export type { Classification, ContinueDecision, Item, JobCounts, Outcome, Settings };
export { SettingsSchema };
