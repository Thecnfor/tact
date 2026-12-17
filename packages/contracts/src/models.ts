import { z } from 'zod';

/** Domain contracts mirrored 1:1 from the frozen `models.rs` (camelCase on the wire). */

export const SETTINGS_VERSION = 2;
export const DEFAULT_FIXTURE_COOLDOWN_MS = 30 * 60 * 1000;

export const MatcherFieldSchema = z.enum(['nickName', 'title', 'tag']);
export type MatcherField = z.infer<typeof MatcherFieldSchema>;

export const MatcherSchema = z.object({
  field: MatcherFieldSchema,
  keyword: z.string(),
});
export type Matcher = z.infer<typeof MatcherSchema>;

export const RelationSchema = z.enum(['or', 'and']);
export type Relation = z.infer<typeof RelationSchema>;

export const RuleKindSchema = z.enum(['manual', 'ai']);
export type RuleKind = z.infer<typeof RuleKindSchema>;

export const AttachmentKindSchema = z.enum(['file', 'folder']);
export type AttachmentKind = z.infer<typeof AttachmentKindSchema>;

export const AttachmentSchema = z.object({
  kind: AttachmentKindSchema,
  path: z.string(),
  extensions: z.array(z.string()).default([]),
});
export type Attachment = z.infer<typeof AttachmentSchema>;

export interface RuleGroupNode {
  id: string;
  accountId: string;
  parentId: string | null;
  position: number;
  kind: RuleKind;
  name: string;
  relation: Relation;
  matchers: Matcher[];
  aiPrompt: string | null;
  fixtures: string[];
  attachment: Attachment | null;
  children: RuleGroupNode[];
}

export const RuleGroupNodeSchema: z.ZodType<RuleGroupNode> = z.lazy(() =>
  z.object({
    id: z.string(),
    accountId: z.string(),
    parentId: z.string().nullable(),
    position: z.number().int().default(0),
    kind: RuleKindSchema,
    name: z.string(),
    relation: RelationSchema.default('or'),
    matchers: z.array(MatcherSchema).default([]),
    aiPrompt: z.string().nullable().default(null),
    fixtures: z.array(z.string()).default([]),
    attachment: AttachmentSchema.nullable().default(null),
    children: z.array(RuleGroupNodeSchema).default([]),
  }),
);

export const AccountSchema = z.object({
  id: z.string(),
  label: z.string(),
  targetOrigin: z.string(),
  profileDir: z.string(),
  storageRef: z.string().nullable(),
  proxy: z.string().nullable(),
  createdAt: z.number().int(),
  lastUsedAt: z.number().int().nullable(),
});
export type Account = z.infer<typeof AccountSchema>;

export const NewAccountSchema = z.object({
  label: z.string(),
  targetOrigin: z.string(),
  proxy: z.string().nullable().default(null),
});
export type NewAccount = z.infer<typeof NewAccountSchema>;

export const DwellConfigSchema = z.object({
  enabled: z.boolean().default(false),
  minSeconds: z.number().int().min(0).default(5),
  maxSeconds: z.number().int().min(0).default(15),
});
export type DwellConfig = z.infer<typeof DwellConfigSchema>;

export const ActivityPolicySchema = z.object({
  enabled: z.boolean().default(false),
  richMinRecent: z.number().int().default(2),
  richWindowHours: z.number().int().default(48),
  sparseMinRecent: z.number().int().default(1),
  sparseWindowHours: z.number().int().default(24),
});
export type ActivityPolicy = z.infer<typeof ActivityPolicySchema>;

export const LimitsSchema = z.object({
  maxActions: z.number().int().default(10),
  maxDurationSeconds: z.number().int().default(1800),
  consecutiveFailureLimit: z.number().int().default(5),
});
export type Limits = z.infer<typeof LimitsSchema>;

export const SettingsSchema = z.object({
  version: z.number().int().default(SETTINGS_VERSION),
  ruleGroups: z.array(RuleGroupNodeSchema).default([]),
  blockKeywords: z.array(z.string()).default([]),
  authorBlockKeywords: z.array(z.string()).default([]),
  dwell: DwellConfigSchema.default({ enabled: false, minSeconds: 5, maxSeconds: 15 }),
  activity: ActivityPolicySchema.default({
    enabled: false,
    richMinRecent: 2,
    richWindowHours: 48,
    sparseMinRecent: 1,
    sparseWindowHours: 24,
  }),
  limits: LimitsSchema.default({ maxActions: 10, maxDurationSeconds: 1800, consecutiveFailureLimit: 5 }),
  fixtureCooldownMs: z.number().int().default(DEFAULT_FIXTURE_COOLDOWN_MS),
  plan: z.unknown().nullable().default(null),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const SettingsValidationSchema = z.object({
  ok: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type SettingsValidation = z.infer<typeof SettingsValidationSchema>;

export const ItemSchema = z.object({
  key: z.string(),
  title: z.string().default(''),
  author: z.string().default(''),
  tags: z.array(z.string()).default([]),
  url: z.string().nullable().optional().default(null),
  itemType: z.number().int().default(0),
  signalTimestamps: z.array(z.number()).default([]),
  totalSignals: z.number().int().default(0),
});
export type Item = z.infer<typeof ItemSchema>;

export const ActionSchema = z.enum(['run', 'skip']);
export type Action = z.infer<typeof ActionSchema>;

export const ClassificationSchema = z.object({
  action: ActionSchema,
  ruleGroupId: z.string().nullable().optional(),
  fixture: z.string().nullable().optional(),
  attachmentPath: z.string().nullable().optional(),
  skipReason: z.string().nullable().optional(),
  dwellMs: z.number().int().default(0),
});
export type Classification = z.infer<typeof ClassificationSchema>;

export const OutcomeSchema = z.enum(['confirmed', 'failed', 'skipped', 'untracked']);
export type Outcome = z.infer<typeof OutcomeSchema>;

export const JobCountsSchema = z.object({
  attempted: z.number().int().default(0),
  confirmed: z.number().int().default(0),
  failed: z.number().int().default(0),
  skipped: z.number().int().default(0),
  untracked: z.number().int().default(0),
});
export type JobCounts = z.infer<typeof JobCountsSchema>;

export const ContinueDecisionSchema = z.object({
  continue: z.boolean(),
  reason: z.string().nullable().optional(),
});
export type ContinueDecision = z.infer<typeof ContinueDecisionSchema>;

export const JobStatusSchema = z.enum(['running', 'completed', 'stopped', 'error']);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const JobSummarySchema = z.object({
  id: z.string(),
  accountId: z.string(),
  status: JobStatusSchema,
  planId: z.string(),
  url: z.string(),
  startedAt: z.number().int(),
  endedAt: z.number().int().nullable(),
  counts: JobCountsSchema,
  maxActions: z.number().int(),
  stopReason: z.string().nullable(),
  errorMessage: z.string().nullable(),
});
export type JobSummary = z.infer<typeof JobSummarySchema>;

export const JobSchema = JobSummarySchema.extend({
  attemptRate: z.number(),
  confirmedRate: z.number(),
});
export type Job = z.infer<typeof JobSchema>;

export const JobPageSchema = z.object({
  items: z.array(JobSummarySchema),
  total: z.number().int(),
  nextCursor: z.string().nullable(),
});
export type JobPage = z.infer<typeof JobPageSchema>;

export const StepRecordSchema = z.object({
  id: z.number().int(),
  jobId: z.string(),
  seq: z.number().int(),
  itemKey: z.string(),
  title: z.string(),
  author: z.string(),
  tags: z.array(z.string()),
  url: z.string().nullable(),
  outcome: OutcomeSchema,
  skipReason: z.string().nullable(),
  fixture: z.string().nullable(),
  ruleGroupId: z.string().nullable(),
  attemptMs: z.number().int().nullable(),
  httpStatus: z.number().int().nullable(),
  detail: z.string().nullable(),
  createdAt: z.number().int(),
});
export type StepRecord = z.infer<typeof StepRecordSchema>;

export const StepPageSchema = z.object({
  items: z.array(StepRecordSchema),
  total: z.number().int(),
  nextSeq: z.number().int().nullable(),
});
export type StepPage = z.infer<typeof StepPageSchema>;

export const JobDetailSchema = z.object({
  job: JobSchema,
  steps: StepPageSchema,
  settings: SettingsSchema,
});
export type JobDetail = z.infer<typeof JobDetailSchema>;

export const JobEventSchema = z.object({
  jobId: z.string(),
  seq: z.number().int(),
  kind: z.string(),
  message: z.string(),
  payload: z.unknown().nullable(),
  at: z.number().int(),
});
export type JobEvent = z.infer<typeof JobEventSchema>;

export const StartJobRequestSchema = z.object({
  accountId: z.string(),
  url: z.string(),
  settings: SettingsSchema.nullable().optional().default(null),
});
export type StartJobRequest = z.infer<typeof StartJobRequestSchema>;

export const AiPlatformSchema = z.enum(['deepseek', 'ark', 'openai_compatible']);
export type AiPlatform = z.infer<typeof AiPlatformSchema>;

export const AiSettingsSchema = z.object({
  platform: AiPlatformSchema,
  model: z.string(),
  baseUrl: z.string().nullable().default(null),
  hasApiKey: z.boolean().default(false),
});
export type AiSettings = z.infer<typeof AiSettingsSchema>;

export const AiSettingsUpdateSchema = z.object({
  platform: AiPlatformSchema,
  model: z.string(),
  baseUrl: z.string().nullable().optional().default(null),
  apiKey: z.string().nullable().optional().default(null),
});
export type AiSettingsUpdate = z.infer<typeof AiSettingsUpdateSchema>;

export const AI_MODELS: ReadonlyArray<readonly [AiPlatform, readonly string[]]> = [
  ['deepseek', ['deepseek-chat', 'deepseek-reasoner']],
  ['ark', ['doubao-seed-1.6-250615', 'doubao-1.5-pro-32k-250115']],
  ['openai_compatible', []],
];

export const ChromeCandidateSchema = z.object({
  path: z.string(),
  label: z.string(),
  exists: z.boolean(),
});
export type ChromeCandidate = z.infer<typeof ChromeCandidateSchema>;

export const TemplateSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  industry: z.string(),
  description: z.string(),
  blockKeywords: z.array(z.string()),
});
export type TemplateSummary = z.infer<typeof TemplateSummarySchema>;

export const RuntimeInfoSchema = z.object({
  version: z.string(),
  os: z.string(),
  arch: z.string(),
  sidecarPath: z.string().nullable(),
  sidecarPresent: z.boolean(),
  dataDir: z.string(),
  dbPath: z.string(),
  debug: z.boolean(),
});
export type RuntimeInfo = z.infer<typeof RuntimeInfoSchema>;

export const SetupStateSchema = z.object({
  account: AccountSchema.nullable(),
  hasStorage: z.boolean(),
  chromePath: z.string().nullable(),
  chromeCandidates: z.array(ChromeCandidateSchema),
  ai: AiSettingsSchema,
  runtime: RuntimeInfoSchema,
});
export type SetupState = z.infer<typeof SetupStateSchema>;

export const LaunchTestResultSchema = z.object({
  ok: z.boolean(),
  browserVersion: z.string().nullable(),
  message: z.string(),
  elapsedMs: z.number().int(),
});
export type LaunchTestResult = z.infer<typeof LaunchTestResultSchema>;

export const LoginResultSchema = z.object({
  ok: z.boolean(),
  accountId: z.string().nullable(),
  message: z.string(),
  elapsedMs: z.number().int(),
});
export type LoginResult = z.infer<typeof LoginResultSchema>;

export const SidecarStateSchema = z.object({
  state: z.enum(['starting', 'ready', 'crashed', 'stopped']),
  message: z.string(),
});
export type SidecarState = z.infer<typeof SidecarStateSchema>;
