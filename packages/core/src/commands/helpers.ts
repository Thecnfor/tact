import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import {
  type AiSettings,
  type RuleGroupNode,
  SETTINGS_VERSION,
  type Settings,
  type SettingsValidation,
  SettingsValidationSchema,
} from '@tact/contracts';
import { isFile } from '../config/paths.js';
import { metaDelete, metaGet, metaSet } from '../db/index.js';
import { loadTree as loadTreeRows, replaceTree } from '../db/rules.js';
import { migrateSettings } from '../engine/migrate.js';
import { AppError, HostProtocolError } from '../errors.js';
import { isExecutable } from '../platform/chrome.js';
import { Sidecar } from '../sidecar/manager.js';
import type { HostHandler } from '../sidecar/transport.js';
import { AI_KEYRING_KEY, AI_SETTINGS_META, type AppRuntime, CHROME_PATH_META, ensureDir } from '../state.js';

export function settingsKey(accountId: string): string {
  return `settings.${accountId}`;
}

export function loadSettings(runtime: AppRuntime, accountId: string): Settings {
  // Fail loudly for an unknown account instead of silently creating settings.
  const row = runtime.db.prepare('SELECT id FROM accounts WHERE id = ?1').get(accountId);
  if (!row) throw AppError.notFound(`账号 ${accountId}`);
  const raw = metaGet(runtime.db, settingsKey(accountId));
  if (raw === null) return defaultSettings();
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (err) {
    console.error('[tact] settings document is corrupt:', err);
    throw AppError.internal(
      `账号设置已损坏，请重置后重新配置: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return migrateSettings(value);
}

export function defaultSettings(): Settings {
  return migrateSettings({ version: SETTINGS_VERSION });
}

export function storeSettings(runtime: AppRuntime, accountId: string, settings: Settings): void {
  metaSet(runtime.db, settingsKey(accountId), JSON.stringify(settings));
}

export function loadTree(runtime: AppRuntime, accountId: string): RuleGroupNode[] {
  return loadTreeRows(runtime.db, accountId);
}

export function validateSettings(settings: Settings): SettingsValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (settings.ruleGroups.length === 0) {
    errors.push('至少需要配置一个规则组');
  }

  const walk = (nodes: RuleGroupNode[]) => {
    for (const node of nodes) {
      if (node.children.length === 0) {
        const hasFixture = node.fixtures.some((f) => f.trim().length > 0);
        const hasAttachment = node.attachment !== null && node.attachment.path.trim().length > 0;
        if (!hasFixture && !hasAttachment) {
          errors.push(`叶子规则组「${displayName(node.name)}」需要至少一条文案或一个附件`);
        }
        if (node.kind === 'ai' && !(node.aiPrompt ?? '').trim()) {
          errors.push(`AI 规则组「${displayName(node.name)}」需要填写判定提示词`);
        }
      }
      walk(node.children);
    }
  };
  walk(settings.ruleGroups);

  if (settings.limits.maxActions < 1 || settings.limits.maxActions > 999) {
    errors.push('单次处理上限需在 1–999 之间（含跳过与未追踪）');
  }
  if (settings.limits.maxDurationSeconds < 60) {
    errors.push('最长运行时长不得少于 60 秒');
  }
  if (settings.limits.consecutiveFailureLimit < 1) {
    errors.push('连续失败熔断阈值需大于 0');
  }
  if (settings.dwell.enabled && settings.dwell.minSeconds > settings.dwell.maxSeconds) {
    errors.push('停留时长下限不能大于上限');
  }
  if (settings.dwell.enabled && settings.dwell.maxSeconds > 120) {
    warnings.push('停留时长上限较大，单次任务可能耗时很久');
  }
  if (settings.fixtureCooldownMs < 0) {
    errors.push('文案冷却时间不能为负数');
  }

  return SettingsValidationSchema.parse({ ok: errors.length === 0, errors, warnings });
}

function displayName(name: string): string {
  return name.trim().length === 0 ? '未命名' : name;
}

/** Write the tree rows only (settings document untouched). */
export function persistTreeRows(
  runtime: AppRuntime,
  accountId: string,
  groups: RuleGroupNode[],
): RuleGroupNode[] {
  const normalized = normalizeGroups(groups, accountId);
  replaceTree(runtime.db, accountId, normalized);
  return normalized;
}

/** Persist the tree and mirror it into the account's settings document. */
export function persistTree(runtime: AppRuntime, accountId: string, groups: RuleGroupNode[]): void {
  const normalized = persistTreeRows(runtime, accountId, groups);
  const settings = loadSettings(runtime, accountId);
  settings.version = SETTINGS_VERSION;
  settings.ruleGroups = normalized;
  storeSettings(runtime, accountId, settings);
}

/** Assign ids to new nodes and force the owning account id on every node. */
export function normalizeGroups(
  groups: RuleGroupNode[],
  accountId: string,
  parentId: string | null = null,
): RuleGroupNode[] {
  return groups.map((node, idx) => {
    const id = node.id.trim().length === 0 ? randomUUID() : node.id;
    return {
      ...node,
      id,
      accountId,
      parentId,
      position: idx,
      children: normalizeGroups(node.children, accountId, id),
    };
  });
}

export function loadChromePath(runtime: AppRuntime): string | null {
  try {
    const stored = metaGet(runtime.db, CHROME_PATH_META);
    if (!stored) return null;
    if (!isExecutable(stored)) return null;
    return stored;
  } catch {
    return null;
  }
}

export function storeChromePath(runtime: AppRuntime, chromePath: string | null): void {
  if (chromePath === null) metaDelete(runtime.db, CHROME_PATH_META);
  else metaSet(runtime.db, CHROME_PATH_META, chromePath);
}

/** Persisted chrome path first (if still executable), then runtime slot. */
export function resolvedChromePath(runtime: AppRuntime): string | null {
  return loadChromePath(runtime) ?? runtime.chromePathValue();
}

export function storeAiSettings(runtime: AppRuntime, settings: AiSettings): void {
  metaSet(runtime.db, AI_SETTINGS_META, JSON.stringify(settings));
}

export async function hasAiApiKey(runtime: AppRuntime): Promise<boolean> {
  try {
    const key = await runtime.secrets.get(AI_KEYRING_KEY);
    return (key ?? '').trim().length > 0;
  } catch {
    return false;
  }
}

const rejectHandler: HostHandler = {
  async handle(method: string): Promise<unknown> {
    throw new HostProtocolError('E_PROTOCOL', `host RPC ${method} is unavailable during setup`);
  },
};

/** One-shot sidecar for setup flows (test launch / login). Always shut down. */
export async function withSidecar<T>(runtime: AppRuntime, fn: (sidecar: Sidecar) => Promise<T>): Promise<T> {
  const file = runtime.paths.sidecarPath;
  if (!file || !isFile(file)) {
    throw new AppError('E_SIDECAR', 'sidecar 可执行文件缺失，请先构建 sidecar');
  }
  const sidecar = await Sidecar.spawn({
    sidecarPath: file,
    env: {},
    handler: rejectHandler,
    events: runtime.events,
  });
  try {
    return await fn(sidecar);
  } finally {
    await sidecar.shutdown();
  }
}

export function ensureDirIo(dir: string): void {
  try {
    ensureDir(dir);
  } catch (err) {
    throw new AppError('E_IO', err instanceof Error ? err.message : String(err));
  }
}

export function removeDirBestEffort(dir: string): void {
  try {
    if (!fs.existsSync(dir)) return;
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    console.warn('[tact] profile cleanup failed:', err instanceof Error ? err.message : String(err));
  }
}
