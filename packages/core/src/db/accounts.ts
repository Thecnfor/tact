import type { Account, NewAccount } from '@tact/contracts';
import { AppError } from '../errors.js';
import { type Db, dbAll, dbGet, dbRun, mapDbError, nowSecs } from './index.js';

const COLS = 'id, label, target_origin, profile_dir, storage_ref, proxy, created_at, last_used_at';

interface AccountRow {
  id: string;
  label: string;
  target_origin: string;
  profile_dir: string;
  storage_ref: string | null;
  proxy: string | null;
  created_at: number;
  last_used_at: number | null;
}

function mapRow(row: AccountRow): Account {
  return {
    id: row.id,
    label: row.label,
    targetOrigin: row.target_origin,
    profileDir: row.profile_dir,
    storageRef: row.storage_ref,
    proxy: row.proxy,
    createdAt: Number(row.created_at),
    lastUsedAt: row.last_used_at === null ? null : Number(row.last_used_at),
  };
}

export function listAccounts(db: Db): Account[] {
  return dbAll<AccountRow>(db, `SELECT ${COLS} FROM accounts ORDER BY created_at ASC, label ASC`).map(mapRow);
}

export function getAccount(db: Db, id: string): Account {
  const row = dbGet<AccountRow>(db, `SELECT ${COLS} FROM accounts WHERE id = ?1`, id);
  if (!row) throw AppError.notFound(`账号 ${id}`);
  return mapRow(row);
}

export function findAccountByOrigin(db: Db, origin: string): Account | null {
  const row = dbGet<AccountRow>(
    db,
    `SELECT ${COLS} FROM accounts WHERE target_origin = ?1 ORDER BY created_at ASC LIMIT 1`,
    origin,
  );
  return row ? mapRow(row) : null;
}

export function insertAccount(db: Db, input: NewAccount, id: string, profileDir: string): Account {
  const label = input.label.trim();
  const origin = input.targetOrigin.trim();
  if (!label) throw AppError.invalid('账号名称不能为空');
  if (!origin) throw AppError.invalid('目标站点地址不能为空');
  try {
    dbRun(
      db,
      `INSERT INTO accounts (id, label, target_origin, profile_dir, storage_ref, proxy, created_at, last_used_at)
       VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6, NULL)`,
      id,
      label,
      origin,
      profileDir,
      input.proxy ?? null,
      nowSecs(),
    );
  } catch (err) {
    throw mapDbError(err);
  }
  return getAccount(db, id);
}

export function updateStorageRef(db: Db, id: string, storageRef: string | null): void {
  const out = dbRun(db, 'UPDATE accounts SET storage_ref = ?2 WHERE id = ?1', id, storageRef);
  if (out.changes === 0) throw AppError.notFound(`账号 ${id}`);
}

export function touchAccount(db: Db, id: string): void {
  const out = dbRun(db, 'UPDATE accounts SET last_used_at = ?2 WHERE id = ?1', id, nowSecs());
  if (out.changes === 0) throw AppError.notFound(`账号 ${id}`);
}

export function deleteAccount(db: Db, id: string): void {
  const out = dbRun(db, 'DELETE FROM accounts WHERE id = ?1', id);
  if (out.changes === 0) throw AppError.notFound(`账号 ${id}`);
}
