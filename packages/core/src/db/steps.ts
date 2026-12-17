import type { Outcome, StepPage, StepRecord } from '@tact/contracts';
import { type Db, dbAll, dbGet, dbRun, jsonCol, nowSecs } from './index.js';

const COLS =
  'id, job_id, seq, item_key, title, author, tags, url, outcome, skip_reason, fixture, rule_group_id, attempt_ms, http_status, detail, created_at';

interface StepRow {
  id: number;
  job_id: string;
  seq: number;
  item_key: string;
  title: string;
  author: string;
  tags: string;
  url: string | null;
  outcome: string;
  skip_reason: string | null;
  fixture: string | null;
  rule_group_id: string | null;
  attempt_ms: number | null;
  http_status: number | null;
  detail: string | null;
  created_at: number;
}

function parseOutcome(raw: string): Outcome {
  if (raw === 'confirmed' || raw === 'failed' || raw === 'skipped') return raw;
  return 'untracked';
}

export function mapStepRow(raw: Record<string, unknown>): StepRecord {
  const row = raw as unknown as StepRow;
  return {
    id: Number(row.id),
    jobId: row.job_id,
    seq: Number(row.seq),
    itemKey: row.item_key,
    title: row.title,
    author: row.author,
    tags: jsonCol<string[]>(row.tags, []),
    url: row.url,
    outcome: parseOutcome(row.outcome),
    skipReason: row.skip_reason,
    fixture: row.fixture,
    ruleGroupId: row.rule_group_id,
    attemptMs: row.attempt_ms === null ? null : Number(row.attempt_ms),
    httpStatus: row.http_status === null ? null : Number(row.http_status),
    detail: row.detail,
    createdAt: Number(row.created_at),
  };
}

export interface NewStep {
  jobId: string;
  seq: number;
  itemKey: string;
  title: string;
  author: string;
  tags: string[];
  url: string | null;
  outcome: Outcome;
  skipReason: string | null;
  fixture: string | null;
  ruleGroupId: string | null;
  attemptMs: number | null;
  httpStatus: number | null;
  detail: string | null;
}

/** Upsert one record; re-recording the same (jobId, seq) is idempotent. */
export function insertStep(db: Db, step: NewStep): void {
  dbRun(
    db,
    `INSERT INTO step_records (job_id, seq, item_key, title, author, tags, url, outcome,
        skip_reason, fixture, rule_group_id, attempt_ms, http_status, detail, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
     ON CONFLICT(job_id, seq) DO UPDATE SET
        item_key = excluded.item_key, title = excluded.title, author = excluded.author,
        tags = excluded.tags, url = excluded.url, outcome = excluded.outcome,
        skip_reason = excluded.skip_reason, fixture = excluded.fixture,
        rule_group_id = excluded.rule_group_id, attempt_ms = excluded.attempt_ms,
        http_status = excluded.http_status, detail = excluded.detail`,
    step.jobId,
    step.seq,
    step.itemKey,
    step.title,
    step.author,
    JSON.stringify(step.tags),
    step.url,
    step.outcome,
    step.skipReason,
    step.fixture,
    step.ruleGroupId,
    step.attemptMs,
    step.httpStatus,
    step.detail,
    nowSecs(),
  );
}

export function stepsTotal(db: Db, jobId: string): number {
  const row = dbGet<{ count: number }>(
    db,
    'SELECT COUNT(*) AS count FROM step_records WHERE job_id = ?1',
    jobId,
  );
  return Number(row?.count ?? 0);
}

export function pageSteps(db: Db, jobId: string, afterSeq: number | null, limitInput: number): StepPage {
  const limit = Math.max(1, Math.min(500, Math.trunc(limitInput) || 1));
  const total = stepsTotal(db, jobId);
  const fetch = limit + 1;
  const rows = dbAll<Record<string, unknown>>(
    db,
    `SELECT ${COLS} FROM step_records WHERE job_id = ?1 AND seq > ?2 ORDER BY seq ASC LIMIT ?3`,
    jobId,
    afterSeq ?? -1,
    fetch,
  );
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit).map(mapStepRow);
  const last = items[items.length - 1];
  return { items, total, nextSeq: hasMore && last ? last.seq : null };
}
