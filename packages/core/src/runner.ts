import type { Account, Settings } from '@tact/contracts';
import {
  ActivityParamsSchema,
  type Classification,
  ClassifyParamsSchema,
  type ContinueDecision,
  ContinueParamsSchema,
  type EventParams,
  EventParamsSchema,
  HOST_ACTIVITY,
  HOST_CLASSIFY,
  HOST_RECORD,
  HOST_SHOULD_CONTINUE,
  type Item,
  type JobCounts,
  type RecordParams,
  RecordParamsSchema,
  type RuleGroupNode,
} from '@tact/contracts';
import { appendJobEvent } from './db/events.js';
import { markFixtureUsed, pickFixture } from './db/fixtures.js';
import { bumpJobCounts } from './db/jobs.js';
import { insertStep } from './db/steps.js';
import { checkActivity } from './engine/activity.js';
import { AiClient } from './engine/ai.js';
import { isActionable, selectLeafAsync } from './engine/rules.js';
import { AppError, HostProtocolError } from './errors.js';
import type { EventHub } from './events.js';
import type { HostHandler } from './sidecar/transport.js';
import { AI_KEYRING_KEY, type AppRuntime, type CancelToken } from './state.js';

/** Frozen inputs for one run, resolved before the sidecar starts. */
export interface RunPlan {
  jobId: string;
  account: Account;
  url: string;
  settings: Settings;
  startedAt: number;
}

export interface RunnerOptions {
  now?: () => number;
  random?: () => number;
}

type PendingFixture = [string, string];

function skip(reason: string): Classification {
  return {
    action: 'skip',
    ruleGroupId: null,
    fixture: null,
    attachmentPath: null,
    skipReason: reason,
    dwellMs: 0,
  };
}

function containsAny(haystack: string, needles: string[]): boolean {
  if (needles.length === 0 || haystack.length === 0) return false;
  const hay = haystack.toLowerCase();
  return needles.some((needle) => {
    const trimmed = needle.trim().toLowerCase();
    return trimmed.length > 0 && hay.includes(trimmed);
  });
}

function zodMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'issues' in err) {
    const issues = (err as { issues?: Array<{ path?: unknown[]; message?: string }> }).issues ?? [];
    return issues
      .map((issue) => `${(issue.path ?? []).map(String).join('.') || 'input'}: ${issue.message ?? 'invalid'}`)
      .join('; ');
  }
  return err instanceof Error ? err.message : String(err);
}

export class Runner implements HostHandler {
  readonly runtime: AppRuntime;
  readonly plan: RunPlan;
  readonly cancel: CancelToken;
  private readonly events: EventHub;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly startedMs: number;
  private consecutiveFailures = 0;
  private pendingFixture: PendingFixture | null = null;
  private readonly eventSeq = new Map<string, number>();

  constructor(runtime: AppRuntime, plan: RunPlan, cancel: CancelToken, options: RunnerOptions = {}) {
    this.runtime = runtime;
    this.plan = plan;
    this.cancel = cancel;
    this.events = runtime.events;
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? Math.random;
    this.startedMs = this.now();
  }

  settings(): Settings {
    return this.plan.settings;
  }

  /**
   * Build an AI client from the persisted settings + secret store. Returns
   * `null` when no key is configured so AI groups miss without touching the network.
   */
  private async aiClient(): Promise<AiClient | null> {
    let apiKey: string | null;
    try {
      apiKey = await this.runtime.secrets.get(AI_KEYRING_KEY);
    } catch (err) {
      console.warn('[tact] ai key unavailable:', err instanceof Error ? err.message : String(err));
      return null;
    }
    if (!apiKey || apiKey.trim().length === 0) return null;
    return new AiClient(this.runtime.aiSettings(), apiKey);
  }

  async classify(item: Item): Promise<Classification> {
    const settings = this.settings();

    // 1. Hard filters: never actionable regardless of the rule tree.
    if (item.itemType !== 0) return skip('skip-nonstandard');
    if (containsAny(item.author, settings.authorBlockKeywords)) return skip('skip-blocked');
    if (containsAny(item.title, settings.blockKeywords)) return skip('skip-blocked');

    // 2. Rule tree. AI groups resolve lazily through the provider; with no
    //    key configured they simply never match.
    const client = await this.aiClient();
    const selected = await selectLeafAsync(
      settings.ruleGroups,
      item,
      async (node: RuleGroupNode, next: Item) => {
        if (!client) return false;
        const prompt = (node.aiPrompt ?? '').trim();
        if (!prompt) return false;
        try {
          const verdict = await client.analyze(next, prompt);
          return verdict.shouldRun;
        } catch (err) {
          console.warn(
            '[tact] ai verdict could not be resolved:',
            err instanceof Error ? err.message : String(err),
          );
          return false;
        }
      },
    );

    if (!selected) return skip('fast-skip');

    // 3. A leaf with neither fixtures nor an attachment cannot act.
    if (!isActionable(selected)) return skip('fast-skip');

    const fixture = this.pickFixture(selected);
    const attachmentPath = selected.attachment ? selected.attachment.path : null;
    const dwellMs = this.dwellMs();

    if (fixture) {
      this.pendingFixture = [fixture[0], fixture[1]];
    }

    return {
      action: 'run',
      ruleGroupId: selected.id,
      fixture: fixture ? fixture[1] : null,
      attachmentPath,
      skipReason: null,
      dwellMs,
    };
  }

  private pickFixture(group: RuleGroupNode): PendingFixture | null {
    if (group.fixtures.length === 0) return null;
    const cooldown = this.settings().fixtureCooldownMs;
    try {
      const chosen = pickFixture(this.runtime.db, group.id, group.fixtures, cooldown);
      return chosen === null ? null : [group.id, chosen];
    } catch (err) {
      console.warn('[tact] fixture pick failed:', err instanceof Error ? err.message : String(err));
      return null;
    }
  }

  dwellMs(): number {
    const dwell = this.settings().dwell;
    if (!dwell.enabled) return 0;
    const min = Math.min(dwell.minSeconds, dwell.maxSeconds);
    const max = Math.max(dwell.minSeconds, dwell.maxSeconds);
    if (min >= max) return min * 1000;
    const span = max - min + 1;
    const offset = Math.floor(this.random() * span);
    const seconds = min + Math.min(span - 1, Math.max(0, offset));
    return seconds * 1000;
  }

  record(params: RecordParams): void {
    const pending = this.pendingFixture;
    this.pendingFixture = null;
    let fixture: string | null;
    let groupId: string | null;
    if (params.fixture !== null && params.fixture !== undefined) {
      fixture = params.fixture;
      groupId = params.ruleGroupId ?? null;
    } else if (pending) {
      fixture = pending[1];
      groupId = params.ruleGroupId ?? pending[0];
    } else {
      fixture = null;
      groupId = params.ruleGroupId ?? null;
    }

    try {
      insertStep(this.runtime.db, {
        jobId: params.jobId,
        seq: params.seq,
        itemKey: params.item.key,
        title: params.item.title,
        author: params.item.author,
        tags: params.item.tags,
        url: params.item.url ?? null,
        outcome: params.outcome,
        skipReason: params.skipReason ?? null,
        fixture,
        ruleGroupId: groupId,
        attemptMs: params.attemptMs ?? null,
        httpStatus: params.httpStatus ?? null,
        detail: params.detail ?? null,
      });
      bumpJobCounts(this.runtime.db, params.jobId, params.outcome);
      if (params.outcome === 'confirmed' && groupId && fixture) {
        markFixtureUsed(this.runtime.db, groupId, fixture);
      }
    } catch (err) {
      throw wrapAsProtocol(err);
    }

    if (params.outcome === 'failed') this.consecutiveFailures += 1;
    else if (params.outcome === 'confirmed') this.consecutiveFailures = 0;
  }

  consecutiveFailureCount(): number {
    return this.consecutiveFailures;
  }

  shouldContinue(counts: JobCounts): ContinueDecision {
    if (this.cancel.cancelled) return { continue: false, reason: 'cancelled' };
    const processed =
      Math.trunc(counts.confirmed) +
      Math.trunc(counts.failed) +
      Math.trunc(counts.skipped) +
      Math.trunc(counts.untracked);
    if (processed >= Math.max(1, this.plan.settings.limits.maxActions)) {
      return { continue: false, reason: 'max_actions' };
    }
    if (this.now() - this.startedMs >= Math.max(1, this.plan.settings.limits.maxDurationSeconds) * 1000) {
      return { continue: false, reason: 'max_duration' };
    }
    if (this.consecutiveFailures >= Math.max(1, this.plan.settings.limits.consecutiveFailureLimit)) {
      return { continue: false, reason: 'circuit_open' };
    }
    return { continue: true, reason: null };
  }

  persistEvent(params: EventParams): void {
    const rawAt = params.at ?? null;
    const at =
      rawAt !== null && rawAt > 100_000_000_000
        ? Math.floor(rawAt / 1000)
        : rawAt !== null && rawAt > 0
          ? rawAt
          : Math.floor(Date.now() / 1000);
    const last = this.eventSeq.get(params.jobId) ?? 0;
    const seq = Math.max(params.seq, last + 1);
    this.eventSeq.set(params.jobId, seq);
    const event = {
      jobId: params.jobId,
      seq,
      kind: params.kind,
      message: params.message,
      payload: params.payload ?? null,
      at,
    };
    try {
      appendJobEvent(this.runtime.db, event);
    } catch (err) {
      throw wrapAsProtocol(err);
    }
    this.events.jobEvent(event);
  }

  async handle(method: string, params: unknown): Promise<unknown> {
    switch (method) {
      case HOST_CLASSIFY: {
        const parsed = parseParams(ClassifyParamsSchema, params);
        return await this.classify(parsed.item);
      }
      case HOST_ACTIVITY: {
        const parsed = parseParams(ActivityParamsSchema, params);
        if (!this.settings().activity.enabled) return null;
        return checkActivity(parsed.item, this.settings().activity, Math.floor(Date.now() / 1000));
      }
      case HOST_RECORD: {
        const parsed = parseParams(RecordParamsSchema, params);
        this.record(parsed);
        return { ok: true };
      }
      case HOST_SHOULD_CONTINUE: {
        const parsed = parseParams(ContinueParamsSchema, params);
        return this.shouldContinue(parsed.counts);
      }
      case 'event': {
        const parsed = parseParams(EventParamsSchema, params);
        this.persistEvent(parsed);
        return { ok: true };
      }
      default:
        throw new HostProtocolError('E_PROTOCOL', `unknown host method: ${method}`);
    }
  }
}

function parseParams<T>(
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false; error: unknown } },
  params: unknown,
): T {
  const result = schema.safeParse(params);
  if (!result.success) {
    throw new HostProtocolError('E_PROTOCOL', `参数解析失败: ${zodMessage(result.error)}`);
  }
  return result.data;
}

function wrapAsProtocol(err: unknown): HostProtocolError {
  const app = AppError.from(err);
  return new HostProtocolError(app.code, app.display());
}

/** Build the runner; AI settings and key are resolved lazily per classification. */
export async function createRunner(runtime: AppRuntime, plan: RunPlan, cancel: CancelToken): Promise<Runner> {
  return new Runner(runtime, plan, cancel);
}
