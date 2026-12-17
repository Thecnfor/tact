import type { JobEvent } from '@tact/contracts';
import { type Db, dbAll, dbRun, nowSecs } from './index.js';

interface EventRow {
  job_id: string;
  seq: number;
  kind: string;
  message: string;
  payload: string | null;
  at: number;
}

/** Append one event; duplicate (jobId, seq) is ignored so replays are safe. */
export function appendJobEvent(db: Db, event: JobEvent): void {
  dbRun(
    db,
    `INSERT INTO job_events (job_id, seq, kind, message, payload, at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(job_id, seq) DO NOTHING`,
    event.jobId,
    event.seq,
    event.kind,
    event.message,
    event.payload === null || event.payload === undefined ? null : JSON.stringify(event.payload),
    event.at === 0 ? nowSecs() : event.at,
  );
}

export function listJobEvents(db: Db, jobId: string, afterSeq: number): JobEvent[] {
  return dbAll<EventRow>(
    db,
    `SELECT job_id, seq, kind, message, payload, at FROM job_events
     WHERE job_id = ?1 AND seq > ?2 ORDER BY seq ASC`,
    jobId,
    afterSeq,
  ).map((row) => ({
    jobId: row.job_id,
    seq: Number(row.seq),
    kind: row.kind,
    message: row.message,
    payload: row.payload ? safeJson(row.payload) : null,
    at: Number(row.at),
  }));
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
