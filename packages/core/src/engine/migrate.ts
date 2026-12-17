import {
  type Attachment,
  type Matcher,
  type MatcherField,
  type Relation,
  type RuleGroupNode,
  SETTINGS_VERSION,
  type Settings,
  SettingsSchema,
} from '@tact/contracts';
import { AppError } from '../errors.js';

export const LEGACY_GROUP_ID = 'legacy-group';

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringField(obj: Obj, key: string): string | undefined {
  const raw = obj[key];
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed ? trimmed : undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (trimmed) out.push(trimmed);
  }
  return out;
}

function legacyMatchers(obj: Obj): Matcher[] {
  if (!Array.isArray(obj.rules)) return [];
  const out: Matcher[] = [];
  for (const item of obj.rules) {
    if (!isObject(item)) continue;
    const keyword = stringField(item, 'keyword');
    if (keyword === undefined) continue;
    const fieldRaw = stringField(item, 'field');
    let field: MatcherField;
    if (fieldRaw === 'nickName' || fieldRaw === 'nickname' || fieldRaw === 'author') field = 'nickName';
    else if (fieldRaw === 'videoDesc' || fieldRaw === 'desc' || fieldRaw === 'title') field = 'title';
    else if (fieldRaw === 'videoTag' || fieldRaw === 'tag' || fieldRaw === 'tags') field = 'tag';
    else continue;
    out.push({ field, keyword });
  }
  return out;
}

function legacyFixtures(obj: Obj): string[] {
  for (const key of ['commentTexts', 'fixtures', 'commentText']) {
    if (!(key in obj)) continue;
    const value = obj[key];
    const fixtures = stringList(value);
    if (fixtures.length > 0) return fixtures;
    if (typeof value === 'string' && value.trim()) return [value.trim()];
  }
  return [];
}

function legacyAttachment(obj: Obj): Attachment | null {
  let rawPath: string | undefined;
  for (const key of ['commentImagePath', 'attachmentPath']) {
    rawPath = stringField(obj, key);
    if (rawPath !== undefined) break;
  }
  if (!rawPath?.trim()) return null;
  const kind = stringField(obj, 'commentImageType') === 'folder' ? 'folder' : 'file';
  return { kind, path: rawPath, extensions: [] };
}

function legacyToSettings(obj: Obj): Settings {
  const defaults = SettingsSchema.parse({});
  const matchers = legacyMatchers(obj);
  const fixtures = legacyFixtures(obj);
  const attachment = legacyAttachment(obj);
  const ruleGroups: RuleGroupNode[] = [];

  if (matchers.length > 0 || fixtures.length > 0 || attachment !== null) {
    const relation: Relation = stringField(obj, 'relation') === 'and' ? 'and' : 'or';
    const nameRaw = stringField(obj, 'name');
    ruleGroups.push({
      id: stringField(obj, 'groupId') ?? stringField(obj, 'id') ?? LEGACY_GROUP_ID,
      accountId: '',
      parentId: null,
      position: 1,
      kind: 'manual',
      name: nameRaw?.trim() ? nameRaw : '默认规则组',
      relation,
      matchers,
      aiPrompt: null,
      fixtures,
      attachment,
      children: [],
    });
  }

  const settings: Settings = {
    ...defaults,
    version: SETTINGS_VERSION,
    ruleGroups,
    blockKeywords: stringList(obj.blockKeywords),
    authorBlockKeywords: stringList(obj.authorBlockKeywords),
  };

  if (typeof obj.onlyCommentActiveVideo === 'boolean') {
    settings.activity = { ...settings.activity, enabled: obj.onlyCommentActiveVideo };
  }
  if (typeof obj.simulateWatchBeforeComment === 'boolean') {
    settings.dwell = { ...settings.dwell, enabled: obj.simulateWatchBeforeComment };
  }
  if (Array.isArray(obj.watchTimeRangeSeconds)) {
    const min = obj.watchTimeRangeSeconds[0];
    const max = obj.watchTimeRangeSeconds[1];
    if (typeof min === 'number' && typeof max === 'number') {
      settings.dwell = { ...settings.dwell, minSeconds: Math.trunc(min), maxSeconds: Math.trunc(max) };
    }
  }
  if (typeof obj.maxActions === 'number') {
    settings.limits = { ...settings.limits, maxActions: Math.trunc(obj.maxActions) };
  }
  if (obj.plan !== undefined && obj.plan !== null) {
    settings.plan = obj.plan;
  }
  return settings;
}

function parseV2(value: Obj): Settings {
  const cloned: Obj = { ...value, version: SETTINGS_VERSION };
  if (!('ruleGroups' in cloned) && !('rule_groups' in cloned)) {
    cloned.ruleGroups = [];
  }
  const parsed = SettingsSchema.safeParse(cloned);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
    throw AppError.invalid(`配置解析失败: ${path}${issue?.message ?? parsed.error.message}`);
  }
  return { ...parsed.data, version: SETTINGS_VERSION };
}

/** Bring v1 or v2 documents up to SETTINGS_VERSION; reject anything else. */
export function migrateSettings(value: unknown): Settings {
  if (!isObject(value)) throw AppError.invalid('配置必须是 JSON 对象');

  if ('version' in value) {
    const rawVersion = value.version;
    if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 0) {
      throw AppError.invalid('version 必须是整数');
    }
    if (rawVersion === 1) return legacyToSettings(value);
    if (rawVersion === 2) return parseV2(value);
    throw AppError.invalid(`不支持的配置版本: ${rawVersion}`);
  }

  if ('rules' in value) return legacyToSettings(value);
  if ('ruleGroups' in value || 'rule_groups' in value) return parseV2(value);
  throw AppError.invalid('配置缺少 version 字段');
}
