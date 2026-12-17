import type { RuleGroupNode } from '@tact/contracts';
import { newId } from './utils';

export function createGroup(accountId: string, parentId: string | null, position: number): RuleGroupNode {
  return {
    id: newId(),
    accountId,
    parentId,
    position,
    kind: 'manual',
    name: '新规则组',
    relation: 'or',
    matchers: [{ field: 'title', keyword: '' }],
    aiPrompt: null,
    fixtures: [],
    attachment: null,
    children: [],
  };
}

/** Immutable map over the whole tree: the matched node is replaced by `fn`'s result. */
export function mapGroup(
  groups: RuleGroupNode[],
  groupId: string,
  fn: (group: RuleGroupNode) => RuleGroupNode,
): RuleGroupNode[] {
  return groups.map((group) => {
    if (group.id === groupId) return fn(group);
    if (group.children.length === 0) return group;
    return { ...group, children: mapGroup(group.children, groupId, fn) };
  });
}

export function removeGroup(groups: RuleGroupNode[], groupId: string): RuleGroupNode[] {
  return groups
    .filter((group) => group.id !== groupId)
    .map((group) =>
      group.children.length === 0 ? group : { ...group, children: removeGroup(group.children, groupId) },
    );
}

export function insertChild(
  groups: RuleGroupNode[],
  parentId: string | null,
  child: RuleGroupNode,
): RuleGroupNode[] {
  if (parentId === null) return [...groups, { ...child, parentId: null, position: groups.length }];
  return groups.map((group) => {
    if (group.id === parentId) {
      const children = [...group.children, { ...child, parentId, position: group.children.length }];
      return { ...group, children };
    }
    if (group.children.length === 0) return group;
    return { ...group, children: insertChild(group.children, parentId, child) };
  });
}

export function findGroup(groups: RuleGroupNode[], groupId: string): RuleGroupNode | null {
  for (const group of groups) {
    if (group.id === groupId) return group;
    const found = findGroup(group.children, groupId);
    if (found) return found;
  }
  return null;
}

/** Deep-clone a subtree with fresh ids so copy never aliases the source. */
export function cloneGroupTree(
  node: RuleGroupNode,
  parentId: string | null,
  idFactory: () => string = newId,
): RuleGroupNode {
  const id = idFactory();
  return {
    ...node,
    id,
    parentId,
    position: 0,
    matchers: node.matchers.map((matcher) => ({ ...matcher })),
    fixtures: [...node.fixtures],
    attachment: node.attachment ? { ...node.attachment, extensions: [...node.attachment.extensions] } : null,
    children: node.children.map((child, index) => ({
      ...cloneGroupTree(child, id, idFactory),
      position: index,
    })),
  };
}
