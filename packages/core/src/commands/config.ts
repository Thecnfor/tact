import {
  type RuleGroupNode,
  SETTINGS_VERSION,
  type Settings,
  type SettingsValidation,
  type TemplateSummary,
} from '@tact/contracts';
import { newId } from '../db/index.js';
import { migrateSettings } from '../engine/migrate.js';
import { loadTemplate, seedTemplates } from '../engine/templates.js';
import { AppError } from '../errors.js';
import type { AppRuntime } from '../state.js';
import { requireAccount } from '../state.js';
import {
  defaultSettings,
  loadSettings,
  loadTree as loadTreeRows,
  normalizeGroups,
  persistTree,
  persistTreeRows,
  storeSettings,
  validateSettings,
} from './helpers.js';

export function loadTree(runtime: AppRuntime, accountId: string): RuleGroupNode[] {
  return loadTreeRows(runtime, accountId);
}

function settingsGetInner(runtime: AppRuntime, accountId: string): Settings {
  const settings = loadSettings(runtime, accountId);
  const tree = loadTree(runtime, accountId);
  if (tree.length > 0 || settings.ruleGroups.length === 0) {
    settings.ruleGroups = tree;
  }
  return settings;
}

export function settingsGet(runtime: AppRuntime, accountId: string): Settings {
  return settingsGetInner(runtime, accountId);
}

export function settingsSave(runtime: AppRuntime, accountId: string, settings: Settings): SettingsValidation {
  requireAccount(runtime, accountId);
  const normalized: Settings = {
    ...settings,
    version: SETTINGS_VERSION,
    ruleGroups: normalizeGroups(settings.ruleGroups, accountId),
  };
  const validation = validateSettings(normalized);
  if (!validation.ok) return validation;
  const ruleGroups = persistTreeRows(runtime, accountId, normalized.ruleGroups);
  storeSettings(runtime, accountId, { ...normalized, ruleGroups });
  return validation;
}

export function settingsValidate(
  runtime: AppRuntime,
  accountId: string,
  settings: Settings,
): SettingsValidation {
  requireAccount(runtime, accountId);
  return validateSettings(settings);
}

export function settingsExport(runtime: AppRuntime, accountId: string): string {
  return JSON.stringify(settingsGetInner(runtime, accountId), null, 2);
}

export function settingsImport(runtime: AppRuntime, accountId: string, json: string): SettingsValidation {
  requireAccount(runtime, accountId);
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (err) {
    throw AppError.invalid(`JSON 解析失败: ${err instanceof Error ? err.message : String(err)}`);
  }
  const settings = migrateSettings(value);
  settings.ruleGroups = normalizeGroups(settings.ruleGroups, accountId);
  const validation = validateSettings(settings);
  if (!validation.ok) return validation;
  const ruleGroups = persistTreeRows(runtime, accountId, settings.ruleGroups);
  settings.version = SETTINGS_VERSION;
  storeSettings(runtime, accountId, { ...settings, ruleGroups });
  return validation;
}

export function settingsReset(runtime: AppRuntime, accountId: string): Settings {
  requireAccount(runtime, accountId);
  const fresh: Settings = { ...defaultSettings(), version: SETTINGS_VERSION };
  persistTree(runtime, accountId, []);
  storeSettings(runtime, accountId, fresh);
  return fresh;
}

export function ruleGroupSave(runtime: AppRuntime, accountId: string, group: RuleGroupNode): RuleGroupNode {
  requireAccount(runtime, accountId);
  const id = group.id.trim().length === 0 ? newId() : group.id;
  const requestedParent = group.parentId;
  const requestedPosition = Math.max(0, Math.trunc(group.position));
  const tree = loadTree(runtime, accountId);
  const existing = takeNode(tree, id);

  const node: RuleGroupNode = {
    ...group,
    id,
    accountId,
    parentId: requestedParent,
    children: group.children.length === 0 && existing ? existing.children : group.children,
  };
  node.children = normalizeGroups(node.children, accountId);

  if (requestedParent !== null) {
    if (containsNode(node, requestedParent)) {
      throw AppError.invalid('不能把规则组移动到它自己的子树里');
    }
    const siblings = findNode(tree, requestedParent);
    if (!siblings) throw AppError.notFound(`父规则组 ${requestedParent}`);
    const index = Math.min(requestedPosition, siblings.children.length);
    siblings.children.splice(index, 0, node);
  } else {
    const index = Math.min(requestedPosition, tree.length);
    tree.splice(index, 0, node);
  }

  renumber(tree, null);
  persistTree(runtime, accountId, tree);
  return findNode(loadTree(runtime, accountId), id) ?? node;
}

export function ruleGroupDelete(runtime: AppRuntime, accountId: string, groupId: string): void {
  requireAccount(runtime, accountId);
  const tree = loadTree(runtime, accountId);
  if (!removeNode(tree, groupId)) {
    throw AppError.notFound(`规则组 ${groupId}`);
  }
  renumber(tree, null);
  persistTree(runtime, accountId, tree);
}

export function ruleGroupMove(
  runtime: AppRuntime,
  accountId: string,
  groupId: string,
  parentId: string | null,
  position: number,
): void {
  requireAccount(runtime, accountId);
  if (parentId === groupId) {
    throw AppError.invalid('规则组不能作为自己的父节点');
  }
  const tree = loadTree(runtime, accountId);
  const detached = takeNode(tree, groupId);
  if (!detached) throw AppError.notFound(`规则组 ${groupId}`);

  if (parentId !== null && parentId !== undefined) {
    if (containsNode(detached, parentId)) {
      throw AppError.invalid('不能把规则组移动到它自己的子树里');
    }
    const siblings = findNode(tree, parentId);
    if (!siblings) throw AppError.notFound(`父规则组 ${parentId}`);
    const index = Math.min(Math.max(0, Math.trunc(position)), siblings.children.length);
    detached.parentId = parentId;
    siblings.children.splice(index, 0, detached);
  } else {
    const index = Math.min(Math.max(0, Math.trunc(position)), tree.length);
    detached.parentId = null;
    tree.splice(index, 0, detached);
  }
  renumber(tree, null);
  persistTree(runtime, accountId, tree);
}

export function templateList(): TemplateSummary[] {
  return seedTemplates();
}

export function templateApply(runtime: AppRuntime, accountId: string, templateId: string): Settings {
  requireAccount(runtime, accountId);
  const settings = loadTemplate(templateId);
  settings.version = SETTINGS_VERSION;
  settings.ruleGroups = normalizeGroups(settings.ruleGroups, accountId);
  const ruleGroups = persistTreeRows(runtime, accountId, settings.ruleGroups);
  storeSettings(runtime, accountId, { ...settings, ruleGroups });
  return { ...settings, ruleGroups };
}

function removeNode(nodes: RuleGroupNode[], id: string): boolean {
  const index = nodes.findIndex((n) => n.id === id);
  if (index >= 0) {
    nodes.splice(index, 1);
    return true;
  }
  for (const node of nodes) {
    if (removeNode(node.children, id)) return true;
  }
  return false;
}

function findNode(nodes: RuleGroupNode[], id: string): RuleGroupNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNode(node.children, id);
    if (found) return found;
  }
  return null;
}

function takeNode(nodes: RuleGroupNode[], id: string): RuleGroupNode | null {
  const index = nodes.findIndex((n) => n.id === id);
  if (index >= 0) return nodes.splice(index, 1)[0] ?? null;
  for (const node of nodes) {
    const found = takeNode(node.children, id);
    if (found) return found;
  }
  return null;
}

function containsNode(node: RuleGroupNode, id: string): boolean {
  if (node.id === id) return true;
  return node.children.some((child) => containsNode(child, id));
}

function renumber(nodes: RuleGroupNode[], parentId: string | null): void {
  nodes.forEach((node, index) => {
    node.position = index;
    node.parentId = parentId;
    renumber(node.children, node.id);
  });
}
