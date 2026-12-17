import { type Db, dbGet, dbRun, nowSecs } from './index.js';

interface UsageRow {
  use_count: number;
  last_used_at: number | null;
}

/**
 * Choose a fixture for `ruleGroupId`, honouring `cooldownMs`.
 * Cooled-down candidates win; among them the least-used, then longest-idle.
 * If every candidate is cooling, return the one that frees up soonest.
 */
export function pickFixture(
  db: Db,
  ruleGroupId: string,
  fixtures: string[],
  cooldownMs: number,
): string | null {
  const nowMs = nowSecs() * 1000;
  const candidates: Array<{ readyAt: number; useCount: number; fixture: string }> = [];
  for (const fixture of fixtures) {
    if (!fixture.trim()) continue;
    const row = dbGet<UsageRow>(
      db,
      'SELECT use_count, last_used_at FROM fixture_usage WHERE rule_group_id = ?1 AND fixture_key = ?2',
      ruleGroupId,
      fixture,
    );
    const useCount = Number(row?.use_count ?? 0);
    const lastUsedAt =
      row?.last_used_at === null || row?.last_used_at === undefined ? null : Number(row.last_used_at);
    const readyAt = lastUsedAt === null ? 0 : lastUsedAt + cooldownMs;
    candidates.push({ readyAt, useCount, fixture });
  }
  if (candidates.length === 0) return null;
  const cmp = (a: { readyAt: number; useCount: number; fixture: string }, b: typeof a, byReady: boolean) => {
    if (byReady)
      return a.readyAt - b.readyAt || a.useCount - b.useCount || a.fixture.localeCompare(b.fixture);
    return a.useCount - b.useCount || a.readyAt - b.readyAt || a.fixture.localeCompare(b.fixture);
  };
  const cooled = candidates.filter((c) => c.readyAt <= nowMs);
  const pool = cooled.length > 0 ? cooled : candidates;
  pool.sort((a, b) => cmp(a, b, cooled.length === 0));
  return pool[0]?.fixture ?? null;
}

export function markFixtureUsed(db: Db, ruleGroupId: string, fixture: string): void {
  const nowMs = nowSecs() * 1000;
  dbRun(
    db,
    `INSERT INTO fixture_usage (rule_group_id, fixture_key, use_count, last_used_at)
     VALUES (?1, ?2, 1, ?3)
     ON CONFLICT(rule_group_id, fixture_key) DO UPDATE SET
        use_count = use_count + 1, last_used_at = excluded.last_used_at`,
    ruleGroupId,
    fixture,
    nowMs,
  );
}
