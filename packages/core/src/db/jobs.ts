import {
  type Job,
  type JobCounts,
  type JobPage,
  type JobStatus,
  type JobSummary,
  type Outcome,
  type Settings,
  SettingsSchema,
} from '@tact/contracts';
import { AppError } from '../errors.js';
import { type Db, dbAll, dbGet, dbRun, jsonCol, nowSecs } from './index.js';

const COLS =
  'id, account_id, status, plan_id, url, started_at, ended_at, attempted, confirmed, failed, skipped, untracked, max_actions, stop_reason, error_message';

interface JobRow {
  id: string;
  account_id: string;
  status: string;
  plan_id: string;
  url: string;
  started_at: number;
  ended_at: number | null;
  attempted: number;
  confirmed: number;
  failed: number;
  skipped: number;
  untracked: number;
  max_actions: number;
  stop_reason: string | null;
  error_message: string | null;
}

function parseStatus(raw: string): JobStatus {
  if (raw === 'running' || raw === 'completed' || raw === 'stopped' || raw === 'error') return raw;
  return 'error';
}

function mapSummary(row: JobRow): JobSummary {
  return {
    id: row.id,
    accountId: row.account_id,
    status: parseStatus(row.status),
    planId: row.plan_id,
    url: row.url,
    startedAt: Number(row.started_at),
    endedAt: row.ended_at === null ? null : Number(row.ended_at),
    counts: {
      attempted: Number(row.attempted),
      confirmed: Number(row.confirmed),
      failed: Number(row.failed),
      skipped: Number(row.skipped),
      untracked: Number(row.untracked),
    },
    maxActions: Number(row.max_actions),
    stopReason: row.stop_reason,
    errorMessage: row.error_message,
  };
}

export function withRates(summary: JobSummary): Job {
  const c = summary.counts;
  const attemptDenom = c.attempted + c.skipped + c.untracked;
  return {
    ...summary,
    attemptRate: attemptDenom > 0 ? c.attempted / attemptDenom : 0,
    confirmedRate: c.attempted > 0 ? c.confirmed / c.attempted : 0,
  };
}

export interface NewJob {
  id: string;
  accountId: string;
  planId: string;
  url: string;
  maxActions: number;
  settings: Settings;
}

export function insertJob(db: Db, job: NewJob): Job {
  dbRun(
    db,
    `INSERT INTO jobs (id, account_id, status, plan_id, url, started_at, ended_at,
        attempted, confirmed, failed, skipped, untracked, max_actions, stop_reason,
        error_message, config_snapshot)
     VALUES (?1, ?2, 'running', ?3, ?4, ?5, NULL, 0, 0, 0, 0, 0, ?6, NULL, NULL, ?7)`,
    job.id,
    job.accountId,
    job.planId,
    job.url,
    nowSecs(),
    job.maxActions,
    JSON.stringify(job.settings),
  );
  return getJob(db, job.id);
}

export function getJob(db: Db, id: string): Job {
  const row = dbGet<JobRow>(db, `SELECT ${COLS} FROM jobs WHERE id = ?1`, id);
  if (!row) throw AppError.notFound(`任务 ${id}`);
  return withRates(mapSummary(row));
}

export function getJobSummary(db: Db, id: string): JobSummary {
  const row = dbGet<JobRow>(db, `SELECT ${COLS} FROM jobs WHERE id = ?1`, id);
  if (!row) throw AppError.notFound(`任务 ${id}`);
  return mapSummary(row);
}

export function getConfigSnapshot(db: Db, id: string): Settings {
  const row = dbGet<{ config_snapshot: string }>(db, 'SELECT config_snapshot FROM jobs WHERE id = ?1', id);
  if (!row) throw AppError.notFound(`任务 ${id}`);
  const parsed = SettingsSchema.safeParse(jsonCol<unknown>(row.config_snapshot, {}));
  return parsed.success ? parsed.data : SettingsSchema.parse({});
}

function encodeCursor(startedAt: number, id: string): string {
  return `${startedAt}:${id}`;
}

function decodeCursor(cursor: string): { ts: number; id: string } {
  const idx = cursor.indexOf(':');
  if (idx < 0) throw AppError.invalid(`无效的分页游标: ${cursor}`);
  const ts = Number(cursor.slice(0, idx));
  const id = cursor.slice(idx + 1);
  if (!Number.isInteger(ts)) throw AppError.invalid(`无效的分页游标: ${cursor}`);
  return { ts, id };
}

export function pageJobs(db: Db, cursor: string | null, limitInput: number): JobPage {
  const limit = Math.max(1, Math.min(200, Math.trunc(limitInput) || 1));
  const totalRow = dbGet<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM jobs');
  const total = Number(totalRow?.count ?? 0);
  const fetch = limit + 1;
  let rows: JobRow[];
  if (cursor) {
    const { ts, id } = decodeCursor(cursor);
    rows = dbAll<JobRow>(
      db,
      `SELECT ${COLS} FROM jobs
       WHERE started_at < ?1 OR (started_at = ?1 AND id < ?2)
       ORDER BY started_at DESC, id DESC LIMIT ?3`,
      ts,
      id,
      fetch,
    );
  } else {
    rows = dbAll<JobRow>(db, `SELECT ${COLS} FROM jobs ORDER BY started_at DESC, id DESC LIMIT ?1`, fetch);
  }
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit).map(mapSummary);
  const last = items[items.length - 1];
  const nextCursor = hasMore && last ? encodeCursor(last.startedAt, last.id) : null;
  return { items, total, nextCursor };
}

export function setJobStatus(
  db: Db,
  id: string,
  status: JobStatus,
  stopReason: string | null,
  errorMessage: string | null,
): void {
  const endedAt = status === 'running' ? null : nowSecs();
  const out = dbRun(
    db,
    `UPDATE jobs SET status = ?2, ended_at = COALESCE(?3, ended_at),
        stop_reason = COALESCE(?4, stop_reason),
        error_message = COALESCE(?5, error_message)
     WHERE id = ?1`,
    id,
    status,
    endedAt,
    stopReason,
    errorMessage,
  );
  if (out.changes === 0) throw AppError.notFound(`任务 ${id}`);
}

/** Increment exactly the columns implied by one outcome; confirmed/failed also bump attempted. */
export function bumpJobCounts(db: Db, id: string, outcome: Outcome): void {
  const sql =
    outcome === 'confirmed'
      ? 'UPDATE jobs SET confirmed = confirmed + 1, attempted = attempted + 1 WHERE id = ?1'
      : outcome === 'failed'
        ? 'UPDATE jobs SET failed = failed + 1, attempted = attempted + 1 WHERE id = ?1'
        : outcome === 'skipped'
          ? 'UPDATE jobs SET skipped = skipped + 1 WHERE id = ?1'
          : 'UPDATE jobs SET untracked = untracked + 1 WHERE id = ?1';
  const out = dbRun(db, sql, id);
  if (out.changes === 0) throw AppError.notFound(`任务 ${id}`);
}

export function addJobCounts(db: Db, id: string, delta: JobCounts): void {
  const out = dbRun(
    db,
    `UPDATE jobs SET attempted = attempted + ?2, confirmed = confirmed + ?3,
        failed = failed + ?4, skipped = skipped + ?5, untracked = untracked + ?6
     WHERE id = ?1`,
    id,
    delta.attempted,
    delta.confirmed,
    delta.failed,
    delta.skipped,
    delta.untracked,
  );
  if (out.changes === 0) throw AppError.notFound(`任务 ${id}`);
}

export function runningJobIds(db: Db): string[] {
  return dbAll<{ id: string }>(
    db,
    "SELECT id FROM jobs WHERE status = 'running' ORDER BY started_at ASC",
  ).map((r) => r.id);
}

export function listRunningJobs(db: Db): JobSummary[] {
  return dbAll<JobRow>(
    db,
    `SELECT ${COLS} FROM jobs WHERE status = 'running' ORDER BY started_at ASC, id ASC`,
  ).map(mapSummary);
}

/** Startup self-heal: any job still `running` died with the previous process. */
export function failOrphans(db: Db): number {
  const now = nowSecs();
  const out = dbRun(
    db,
    `UPDATE jobs SET status = 'error', ended_at = COALESCE(ended_at, ?1),
        stop_reason = COALESCE(stop_reason, 'fatal'),
        error_message = '应用异常关闭，任务未正常结束'
     WHERE status = 'running'`,
    now,
  );
  return out.changes;
}

export function deleteJob(db: Db, id: string): void {
  const out = dbRun(db, 'DELETE FROM jobs WHERE id = ?1', id);
  if (out.changes === 0) throw AppError.notFound(`任务 ${id}`);
}

export function deleteAllJobs(db: Db): number {
  return dbRun(db, "DELETE FROM jobs WHERE status <> 'running'").changes;
}
