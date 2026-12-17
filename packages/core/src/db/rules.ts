import type { Attachment, Matcher, Relation, RuleGroupNode, RuleKind } from '@tact/contracts';
import { type Db, dbAll, dbRun, jsonCol, newId, nowSecs, withTransaction } from './index.js';

interface RuleGroupRow {
  id: string;
  account_id: string;
  parent_id: string | null;
  position: number;
  kind: string;
  name: string;
  relation: string;
  matchers: string;
  ai_prompt: string | null;
  fixtures: string;
  attachment: string | null;
  created_at: number;
  updated_at: number;
}

const COLS =
  'id, account_id, parent_id, position, kind, name, relation, matchers, ai_prompt, fixtures, attachment, created_at, updated_at';

function parseKind(raw: string): RuleKind {
  return raw === 'ai' ? 'ai' : 'manual';
}

function parseRelation(raw: string): Relation {
  return raw === 'and' ? 'and' : 'or';
}

function rowToNode(row: RuleGroupRow): RuleGroupNode {
  let attachment: Attachment | null = null;
  if (row.attachment) {
    try {
      attachment = JSON.parse(row.attachment) as Attachment;
    } catch {
      attachment = null;
    }
  }
  return {
    id: row.id,
    accountId: row.account_id,
    parentId: row.parent_id,
    position: Number(row.position),
    kind: parseKind(row.kind),
    name: row.name,
    relation: parseRelation(row.relation),
    matchers: jsonCol<Matcher[]>(row.matchers, []),
    aiPrompt: row.ai_prompt,
    fixtures: jsonCol<string[]>(row.fixtures, []),
    attachment,
    children: [],
  };
}

export function loadRows(db: Db, accountId: string): RuleGroupRow[] {
  return dbAll<RuleGroupRow>(db, `SELECT ${COLS} FROM rule_groups WHERE account_id = ?1`, accountId);
}

function attach(rows: RuleGroupRow[]): RuleGroupNode[] {
  const byId = new Map<string, RuleGroupNode>();
  const valid = new Set(rows.map((r) => r.id));
  for (const row of rows) byId.set(row.id, rowToNode(row));
  const byParent = new Map<string | null, RuleGroupNode[]>();
  for (const row of rows) {
    const parent = row.parent_id && valid.has(row.parent_id) ? row.parent_id : null;
    const list = byParent.get(parent) ?? [];
    list.push(byId.get(row.id) as RuleGroupNode);
    byParent.set(parent, list);
  }
  const build = (parent: string | null): RuleGroupNode[] => {
    const level = byParent.get(parent) ?? [];
    level.sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const node of level) node.children = build(node.id);
    return level;
  };
  return build(null);
}

export function assemble(rows: RuleGroupRow[]): RuleGroupNode[] {
  return attach(rows);
}

export function loadTree(db: Db, accountId: string): RuleGroupNode[] {
  return assemble(loadRows(db, accountId));
}

interface FlatNode {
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
}

function flatten(
  node: RuleGroupNode,
  parentId: string | null,
  fallbackPosition: number,
  out: FlatNode[],
): void {
  const id = node.id.trim() ? node.id : newId();
  const position = node.position > 0 ? node.position : fallbackPosition;
  out.push({
    id,
    accountId: node.accountId,
    parentId,
    position,
    kind: node.kind,
    name: node.name,
    relation: node.relation,
    matchers: node.matchers,
    aiPrompt: node.aiPrompt,
    fixtures: node.fixtures,
    attachment: node.attachment,
  });
  for (const [idx, child] of node.children.entries()) flatten(child, id, idx, out);
}

/** Replace the account's entire tree atomically (delete leaves first, then insert). */
export function replaceTree(db: Db, accountId: string, groups: RuleGroupNode[]): void {
  const flat: FlatNode[] = [];
  for (const [idx, node] of groups.entries()) flatten(node, null, idx, flat);
  withTransaction(db, () => {
    for (;;) {
      const removed = dbRun(
        db,
        `DELETE FROM rule_groups WHERE account_id = ?1
         AND id NOT IN (SELECT DISTINCT parent_id FROM rule_groups
                        WHERE account_id = ?1 AND parent_id IS NOT NULL)`,
        accountId,
      );
      if (removed.changes === 0) break;
    }
    const now = nowSecs();
    for (const node of flat) {
      dbRun(
        db,
        `INSERT INTO rule_groups
         (id, account_id, parent_id, position, kind, name, relation, matchers, ai_prompt,
          fixtures, attachment, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
        node.id,
        accountId,
        node.parentId,
        node.position,
        node.kind,
        node.name,
        node.relation,
        JSON.stringify(node.matchers),
        node.aiPrompt,
        JSON.stringify(node.fixtures),
        node.attachment ? JSON.stringify(node.attachment) : null,
        now,
        now,
      );
    }
  });
}
