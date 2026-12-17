import type { Item, Matcher, RuleGroupNode } from '@tact/contracts';

/**
 * Recursive rule-tree matching.
 *
 * - Siblings are an OR chain in priority order; the first hit wins, so an
 *   earlier manual group short-circuits every later AI group.
 * - Parent and child are AND: a matching parent with no matching child voids
 *   the branch.
 * - Only leaves carry fixtures/attachments.
 * - A manual group with no matchers never matches.
 * - An AI group with a blank prompt never matches and never asks the provider.
 * - An AI failure is `false`; it never aborts the walk.
 */

export type Verdict = (node: RuleGroupNode, item: Item) => boolean;

export const noVerdict: Verdict = () => false;

function containsCi(haystack: string, lowercaseNeedle: string): boolean {
  return haystack.toLowerCase().includes(lowercaseNeedle);
}

function matcherHit(matcher: Matcher, item: Item): boolean {
  const keyword = matcher.keyword.trim().toLowerCase();
  if (!keyword) return false;
  switch (matcher.field) {
    case 'nickName':
      return containsCi(item.author, keyword);
    case 'title':
      return containsCi(item.title, keyword);
    case 'tag':
      return item.tags.some((tag) => containsCi(tag, keyword));
  }
}

function manualHit(node: RuleGroupNode, item: Item): boolean {
  if (node.matchers.length === 0) return false;
  if (node.relation === 'and') return node.matchers.every((m) => matcherHit(m, item));
  return node.matchers.some((m) => matcherHit(m, item));
}

function selfMatches(node: RuleGroupNode, item: Item, verdict: Verdict): boolean {
  if (node.kind === 'manual') return manualHit(node, item);
  const prompt = node.aiPrompt;
  if (!prompt?.trim()) return false;
  return verdict(node, item);
}

/** Deepest matching node: the node itself if a leaf, otherwise first matching descendant. */
export function matchedLeaf(
  node: RuleGroupNode,
  item: Item,
  verdict: Verdict = noVerdict,
): RuleGroupNode | null {
  if (!selfMatches(node, item, verdict)) return null;
  if (node.children.length === 0) return node;
  for (const child of node.children) {
    const hit = matchedLeaf(child, item, verdict);
    if (hit) return hit;
  }
  return null;
}

/** Does this node (and, for inner nodes, at least one child) match? */
export function matchesGroup(node: RuleGroupNode, item: Item, verdict: Verdict = noVerdict): boolean {
  if (!selfMatches(node, item, verdict)) return false;
  if (node.children.length === 0) return true;
  return node.children.some((child) => matchesGroup(child, item, verdict));
}

/** First top-level branch whose subtree matches, resolved to the matched leaf. */
export function selectLeaf(
  groups: RuleGroupNode[],
  item: Item,
  verdict: Verdict = noVerdict,
): RuleGroupNode | null {
  for (const group of groups) {
    const hit = matchedLeaf(group, item, verdict);
    if (hit) return hit;
  }
  return null;
}

/** First top-level branch whose subtree matches, returned as the parent. */
export function selectBranch(
  groups: RuleGroupNode[],
  item: Item,
  verdict: Verdict = noVerdict,
): RuleGroupNode | null {
  for (const group of groups) {
    if (matchesGroup(group, item, verdict)) return group;
  }
  return null;
}

/** Leaf groups must carry fixture copy or an attachment path to be actionable. */
export function isActionable(node: RuleGroupNode): boolean {
  return node.fixtures.length > 0 || Boolean(node.attachment && node.attachment.path.trim().length > 0);
}

async function selfMatchesAsync(
  node: RuleGroupNode,
  item: Item,
  verdict: (node: RuleGroupNode, item: Item) => Promise<boolean>,
): Promise<boolean> {
  if (node.kind === 'manual') return manualHit(node, item);
  const prompt = node.aiPrompt;
  if (!prompt?.trim()) return false;
  return verdict(node, item);
}

async function matchedLeafAsync(
  node: RuleGroupNode,
  item: Item,
  verdict: (node: RuleGroupNode, item: Item) => Promise<boolean>,
): Promise<RuleGroupNode | null> {
  if (!(await selfMatchesAsync(node, item, verdict))) return null;
  if (node.children.length === 0) return node;
  for (const child of node.children) {
    const hit = await matchedLeafAsync(child, item, verdict);
    if (hit) return hit;
  }
  return null;
}

/** Async sibling walk with lazy AI evaluation — only reached AI nodes call the provider. */
export async function selectLeafAsync(
  groups: RuleGroupNode[],
  item: Item,
  verdict: (node: RuleGroupNode, item: Item) => Promise<boolean>,
): Promise<RuleGroupNode | null> {
  for (const group of groups) {
    const hit = await matchedLeafAsync(group, item, verdict);
    if (hit) return hit;
  }
  return null;
}
