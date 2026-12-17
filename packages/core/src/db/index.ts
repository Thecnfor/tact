import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { AppError } from '../errors.js';

export type Db = DatabaseSync;

/** Frozen DDL — byte-for-byte semantics of `packages/core/schema.sql`. */
export const SCHEMA_VERSION = 1;

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
    id             TEXT PRIMARY KEY,
    label          TEXT NOT NULL,
    target_origin  TEXT NOT NULL,
    profile_dir    TEXT NOT NULL,
    storage_ref    TEXT,
    proxy          TEXT,
    created_at     INTEGER NOT NULL,
    last_used_at   INTEGER,
    UNIQUE (target_origin, label),
    CHECK (length(trim(label)) > 0),
    CHECK (length(trim(target_origin)) > 0),
    CHECK (length(trim(profile_dir)) > 0)
);

CREATE TABLE IF NOT EXISTS rule_groups (
    id          TEXT PRIMARY KEY,
    account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    parent_id   TEXT REFERENCES rule_groups(id) ON DELETE CASCADE,
    position    INTEGER NOT NULL DEFAULT 0,
    kind        TEXT NOT NULL CHECK (kind IN ('manual', 'ai')),
    name        TEXT NOT NULL,
    relation    TEXT NOT NULL DEFAULT 'or' CHECK (relation IN ('or', 'and')),
    matchers    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(matchers)),
    ai_prompt   TEXT,
    fixtures    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(fixtures)),
    attachment  TEXT CHECK (attachment IS NULL OR json_valid(attachment)),
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX IF NOT EXISTS idx_rule_groups_scope
    ON rule_groups(account_id, parent_id, position);
CREATE INDEX IF NOT EXISTS idx_rule_groups_parent
    ON rule_groups(parent_id);

CREATE TABLE IF NOT EXISTS fixture_usage (
    rule_group_id TEXT NOT NULL,
    fixture_key   TEXT NOT NULL,
    use_count     INTEGER NOT NULL DEFAULT 0,
    last_used_at  INTEGER,
    PRIMARY KEY (rule_group_id, fixture_key)
);

CREATE TABLE IF NOT EXISTS jobs (
    id              TEXT PRIMARY KEY,
    account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    status          TEXT NOT NULL CHECK (status IN ('running', 'completed', 'stopped', 'error')),
    plan_id         TEXT NOT NULL,
    url             TEXT NOT NULL,
    started_at      INTEGER NOT NULL,
    ended_at        INTEGER,
    attempted       INTEGER NOT NULL DEFAULT 0,
    confirmed       INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    skipped         INTEGER NOT NULL DEFAULT 0,
    untracked       INTEGER NOT NULL DEFAULT 0,
    max_actions     INTEGER NOT NULL,
    stop_reason     TEXT,
    error_message   TEXT,
    config_snapshot TEXT NOT NULL CHECK (json_valid(config_snapshot))
);
CREATE INDEX IF NOT EXISTS idx_jobs_started ON jobs(started_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_status  ON jobs(status, started_at DESC);

CREATE TABLE IF NOT EXISTS step_records (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id        TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    seq           INTEGER NOT NULL,
    item_key      TEXT NOT NULL,
    title         TEXT NOT NULL DEFAULT '',
    author        TEXT NOT NULL DEFAULT '',
    tags          TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
    url           TEXT,
    outcome       TEXT NOT NULL CHECK (outcome IN ('confirmed', 'failed', 'skipped', 'untracked')),
    skip_reason   TEXT,
    fixture       TEXT,
    rule_group_id TEXT,
    attempt_ms    INTEGER,
    http_status   INTEGER,
    detail        TEXT,
    created_at    INTEGER NOT NULL,
    UNIQUE (job_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_steps_job     ON step_records(job_id, seq);
CREATE INDEX IF NOT EXISTS idx_steps_outcome ON step_records(job_id, outcome);

CREATE TABLE IF NOT EXISTS job_events (
    job_id  TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    seq     INTEGER NOT NULL,
    kind    TEXT NOT NULL,
    message TEXT NOT NULL,
    payload TEXT CHECK (payload IS NULL OR json_valid(payload)),
    at      INTEGER NOT NULL,
    PRIMARY KEY (job_id, seq)
);

INSERT OR REPLACE INTO schema_meta(key, value) VALUES ('version', '1');
`;

export function nowSecs(): number {
  return Math.floor(Date.now() / 1000);
}

export function newId(): string {
  return crypto.randomUUID();
}

function configure(db: Db): void {
  db.exec('PRAGMA busy_timeout = 10000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  const row = db.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined;
  const version = Number(row?.user_version ?? 0);
  if (version < SCHEMA_VERSION) {
    db.exec(SCHEMA_SQL);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
  }
}

export function openDb(filePath: string): Db {
  if (filePath !== ':memory:') {
    const dir = path.dirname(filePath);
    if (dir) fs.mkdirSync(dir, { recursive: true });
  }
  try {
    const db = new DatabaseSync(filePath);
    configure(db);
    return db;
  } catch (err) {
    throw new AppError('E_DB', err instanceof Error ? err.message : String(err));
  }
}

export function openMemoryDb(): Db {
  return openDb(':memory:');
}

export function closeDb(db: Db): void {
  try {
    db.close();
  } catch {
    // already closed
  }
}

/** Run `fn` inside a transaction, rolling back on any throw. */
export function withTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  }
}

/** Map SQLite errors while preserving real DB failures. */
export function mapDbError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const text = err instanceof Error ? err.message : String(err);
  if (text.includes('UNIQUE') || text.includes('constraint failed')) {
    return AppError.conflict('记录已存在或违反唯一约束');
  }
  return new AppError('E_DB', `database error: ${text}`);
}

export function dbRun(
  db: Db,
  sql: string,
  ...params: SQLInputValue[]
): { changes: number; lastInsertRowid: number } {
  try {
    const out = db.prepare(sql).run(...params);
    return {
      changes: Number(out.changes),
      lastInsertRowid: Number(out.lastInsertRowid),
    };
  } catch (err) {
    throw mapDbError(err);
  }
}

export function dbGet<T>(db: Db, sql: string, ...params: SQLInputValue[]): T | undefined {
  try {
    return db.prepare(sql).get(...params) as T | undefined;
  } catch (err) {
    throw mapDbError(err);
  }
}

export function dbAll<T>(db: Db, sql: string, ...params: SQLInputValue[]): T[] {
  try {
    return db.prepare(sql).all(...params) as T[];
  } catch (err) {
    throw mapDbError(err);
  }
}

export function jsonCol<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function metaGet(db: Db, key: string): string | null {
  const row = dbGet<{ value: string }>(db, 'SELECT value FROM schema_meta WHERE key = ?1', key);
  return row?.value ?? null;
}

export function metaSet(db: Db, key: string, value: string): void {
  dbRun(
    db,
    'INSERT INTO schema_meta(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}

export function metaDelete(db: Db, key: string): void {
  dbRun(db, 'DELETE FROM schema_meta WHERE key = ?1', key);
}
