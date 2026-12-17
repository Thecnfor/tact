import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Item, type RuleGroupNode, SettingsSchema, type Settings } from '@tact/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { accountCreate, accountList } from './commands/setup.js';
import {
  ruleGroupDelete,
  ruleGroupMove,
  ruleGroupSave,
  settingsExport,
  settingsGet,
  settingsImport,
  settingsReset,
  settingsSave,
  templateApply,
  templateList,
} from './commands/config.js';
import { openMemoryDb } from './db/index.js';
import { pickFixture, markFixtureUsed } from './db/fixtures.js';
import { checkActivity } from './engine/activity.js';
import { extractShouldWatch, buildRequest } from './engine/ai.js';
import { migrateSettings } from './engine/migrate.js';
import { matchesGroup, selectLeaf } from './engine/rules.js';
import { loadTemplate, seedTemplates } from './engine/templates.js';
import { AppError } from './errors.js';
import { FileSecretStore } from './secrets/secret-store.js';
import { AppPaths } from './config/paths.js';
import { AppRuntime } from './state.js';

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tact-core-test-'));
  tempDirs.push(dir);
  return dir;
}

function makeRuntime(): AppRuntime {
  const dataDir = tempDir();
  const paths = new AppPaths({
    dataDir,
    sidecarPath: null,
    repoRoot: dataDir,
  });
  paths.ensureDirs();
  return new AppRuntime({
    db: openMemoryDb(),
    paths,
    secrets: new FileSecretStore(dataDir),
    version: '0.2.0',
  });
}

function node(overrides: Partial<RuleGroupNode> = {}): RuleGroupNode {
  return {
    id: 'g1',
    accountId: 'acc',
    parentId: null,
    position: 0,
    kind: 'manual',
    name: 'group',
    relation: 'or',
    matchers: [],
    aiPrompt: null,
    fixtures: [],
    attachment: null,
    children: [],
    ...overrides,
  };
}

function item(overrides: Partial<Item> = {}): Item {
  return {
    key: 'k1',
    title: '',
    author: '',
    tags: [],
    url: null,
    itemType: 0,
    signalTimestamps: [],
    totalSignals: 0,
    ...overrides,
  };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('rule engine', () => {
  it('short-circuits on the first matching manual sibling and requires parent AND child', () => {
    const parent = node({
      id: 'p',
      matchers: [{ field: 'title', keyword: '火锅' }],
      children: [
        node({ id: 'c1', parentId: 'p', matchers: [{ field: 'tag', keyword: '探店' }], fixtures: ['a'] }),
        node({ id: 'c2', parentId: 'p', matchers: [{ field: 'nickName', keyword: '老王' }], fixtures: ['b'] }),
      ],
    });
    expect(selectLeaf([parent], item({ title: '周末火锅', author: '老王', tags: [] }))?.id).toBe('c2');
    expect(selectLeaf([parent], item({ title: '火锅', author: '小李', tags: ['探店'] }))?.id).toBe('c1');
    expect(selectLeaf([parent], item({ title: '火锅', author: '小李', tags: [] }))).toBeNull();
    expect(selectLeaf([parent], item({ title: '烧烤', author: '老王', tags: ['探店'] }))).toBeNull();
  });

  it('manual group without matchers never matches and AND relation needs every matcher', () => {
    expect(matchesGroup(node(), item({ title: 'anything' }))).toBe(false);
    const and = node({
      relation: 'and',
      matchers: [
        { field: 'title', keyword: '火锅' },
        { field: 'tag', keyword: '探店' },
      ],
    });
    expect(matchesGroup(and, item({ title: '火锅', tags: ['探店'] }))).toBe(true);
    expect(matchesGroup(and, item({ title: '火锅', tags: [] }))).toBe(false);
  });

  it('AI groups never match on blank prompts and defer to the verdict callback otherwise', () => {
    const ai = node({ kind: 'ai', aiPrompt: '  ', fixtures: ['x'] });
    expect(matchesGroup(ai, item(), () => true)).toBe(false);
    const prompted = node({ kind: 'ai', aiPrompt: '判断是否相关', fixtures: ['x'] });
    expect(matchesGroup(prompted, item(), () => false)).toBe(false);
    expect(matchesGroup(prompted, item(), () => true)).toBe(true);
  });
});

describe('activity policy', () => {
  const policy = {
    enabled: true,
    richMinRecent: 2,
    richWindowHours: 48,
    sparseMinRecent: 1,
    sparseWindowHours: 24,
  };
  const now = 1_000_000;

  it('is always active when disabled', () => {
    expect(checkActivity(item(), { ...policy, enabled: false }, now).active).toBe(true);
  });

  it('uses the first five signals when total signals are rich', () => {
    const timestamps = [now - 100, now - 200, now - 300, now - 400, now - 500, now - 900_000];
    const rich = item({ totalSignals: 6, signalTimestamps: timestamps });
    expect(checkActivity(rich, policy, now).active).toBe(true);
    const stale = item({
      totalSignals: 6,
      signalTimestamps: [now - 500_000, now - 500_000, now - 500_000, now - 500_000, now - 500_000],
    });
    expect(checkActivity(stale, policy, now).active).toBe(false);
  });

  it('uses the sparse window for few signals and flags missing timestamps', () => {
    expect(checkActivity(item({ totalSignals: 2, signalTimestamps: [now - 3600] }), policy, now).active).toBe(true);
    expect(checkActivity(item({ totalSignals: 2, signalTimestamps: [now - 90_000] }), policy, now).active).toBe(
      false,
    );
    expect(checkActivity(item({ totalSignals: 3, signalTimestamps: [] }), policy, now).active).toBe(false);
  });
});

describe('ai parsing and request shape', () => {
  it('extracts shouldWatch through fences, prose and aliases', () => {
    expect(extractShouldWatch('```json\n{"shouldWatch":true}\n```')).toBe(true);
    expect(extractShouldWatch('判定如下 {"should_watch":"false"} 完毕')).toBe(false);
    expect(extractShouldWatch('{"nested":{"shouldWatch":1}}')).toBeNull();
    expect(extractShouldWatch('not json')).toBeNull();
    expect(extractShouldWatch('{"shouldWatch":0.5}')).toBeNull();
  });

  it('sends a single user turn with alphabetically ordered item keys', () => {
    const body = buildRequest('deepseek-chat', item({ title: 'T', author: 'A', tags: ['x'] }), '规则');
    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(messages).toHaveLength(1);
    expect(messages[0]?.role).toBe('user');
    expect(messages[0]?.content).toContain('{"author":"A","tags":["x"],"title":"T"}');
    expect(body.temperature).toBe(0);
    expect(body.stream).toBe(false);
  });
});

describe('templates and migration', () => {
  it('ships ten templates with 120 fixtures total and three block keywords each', () => {
    const catalog = seedTemplates();
    expect(catalog).toHaveLength(10);
    let fixtures = 0;
    for (const summary of catalog) {
      expect(summary.blockKeywords).toHaveLength(3);
      const settings = loadTemplate(summary.id);
      expect(settings.ruleGroups).toHaveLength(2);
      for (const top of settings.ruleGroups) {
        expect(top.children).toHaveLength(2);
        for (const leaf of top.children) {
          expect(leaf.fixtures).toHaveLength(3);
          fixtures += leaf.fixtures.length;
        }
      }
    }
    expect(fixtures).toBe(120);
    expect(() => loadTemplate('missing')).toThrow(AppError);
  });

  it('migrates a flat v1 rules document into the v2 tree', () => {
    const migrated = migrateSettings({
      version: 1,
      rules: [{ field: 'videoDesc', keyword: '火锅' }],
      commentTexts: ['看起来不错'],
      blockKeywords: ['广告'],
    });
    const settings = SettingsSchema.parse(migrated);
    expect(settings.version).toBe(2);
    expect(settings.blockKeywords).toEqual(['广告']);
    expect(settings.ruleGroups).toHaveLength(1);
    expect(settings.ruleGroups[0]?.matchers).toEqual([{ field: 'title', keyword: '火锅' }]);
    expect(settings.ruleGroups[0]?.fixtures).toEqual(['看起来不错']);
  });
});

describe('fixture cooldown rotation', () => {
  it('prefers cooled-down fixtures and the least-used candidate', () => {
    const db = openMemoryDb();
    expect(pickFixture(db, 'g', ['a', 'b'], 1000)).toBe('a');
    markFixtureUsed(db, 'g', 'a');
    expect(pickFixture(db, 'g', ['a', 'b'], 1000)).toBe('b');
    markFixtureUsed(db, 'g', 'b');
    markFixtureUsed(db, 'g', 'b');
    // Both cooling: earliest ready wins (a was used first).
    expect(pickFixture(db, 'g', ['a', 'b'], 60_000)).toBe('a');
    db.close();
  });
});

describe('commands: config tree and settings round-trip', () => {
  it('saves, exports, imports, resets and validates settings', () => {
    const runtime = makeRuntime();
    const account = accountCreate(runtime, '默认账号', 'https://www.douyin.com', null);
    expect(accountList(runtime)).toHaveLength(1);

    const applied = templateApply(runtime, account.id, '01-food');
    expect(applied.ruleGroups).toHaveLength(2);
    expect(settingsGet(runtime, account.id).ruleGroups).toHaveLength(2);

    const exported = settingsExport(runtime, account.id);
    expect(JSON.parse(exported).ruleGroups).toHaveLength(2);

    const imported = settingsImport(runtime, account.id, exported);
    expect(imported.ok).toBe(true);

    const saved = settingsSave(runtime, account.id, JSON.parse(exported) as Settings);
    expect(saved.ok).toBe(true);

    const reset = settingsReset(runtime, account.id);
    expect(reset.ruleGroups).toHaveLength(0);

    const invalid = settingsSave(runtime, account.id, {
      ...reset,
      ruleGroups: [node({ id: 'leaf', name: '空叶子', fixtures: [] })],
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors[0]).toContain('空叶子');

    expect(templateList()).toHaveLength(10);
  });

  it('mutates the rule tree through save/move/delete without touching siblings', () => {
    const runtime = makeRuntime();
    const account = accountCreate(runtime, '默认账号', 'https://www.douyin.com', null);
    const first = ruleGroupSave(runtime, account.id, node({ id: 'a', name: 'A', fixtures: ['x'], position: 0 }));
    const second = ruleGroupSave(runtime, account.id, node({ id: 'b', name: 'B', fixtures: ['y'], position: 1 }));
    expect(settingsGet(runtime, account.id).ruleGroups.map((g) => g.id)).toEqual([first.id, second.id]);

    const child = ruleGroupSave(
      runtime,
      account.id,
      node({ id: 'c', parentId: 'a', name: 'C', fixtures: ['z'] }),
    );
    expect(settingsGet(runtime, account.id).ruleGroups[0]?.children.map((g) => g.id)).toEqual([child.id]);

    ruleGroupMove(runtime, account.id, 'c', null, 0);
    expect(settingsGet(runtime, account.id).ruleGroups.map((g) => g.id)).toEqual(['c', 'a', 'b']);

    expect(() => ruleGroupMove(runtime, account.id, 'a', 'a', 0)).toThrowError(/不能作为自己的父节点/);
    ruleGroupDelete(runtime, account.id, 'c');
    expect(settingsGet(runtime, account.id).ruleGroups.map((g) => g.id)).toEqual(['a', 'b']);
    expect(() => ruleGroupDelete(runtime, account.id, 'c')).toThrowError(/规则组 c/);
  });

  it('rejects unknown accounts and invalid import JSON', () => {
    const runtime = makeRuntime();
    expect(() => settingsGet(runtime, 'missing')).toThrowError(/账号 missing/);
    const account = accountCreate(runtime, '默认账号', 'https://www.douyin.com', null);
    expect(() => settingsImport(runtime, account.id, '{oops')).toThrowError(/JSON 解析失败/);
  });
});
