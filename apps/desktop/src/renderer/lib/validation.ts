import type { RuleGroupNode, Settings, SettingsValidation } from '@tact/contracts';

export function leafIsConfigured(group: RuleGroupNode): boolean {
  return (
    group.fixtures.some((fixture) => fixture.trim().length > 0) ||
    (group.attachment !== null && group.attachment.path.trim().length > 0)
  );
}

export function collectLeaves(groups: RuleGroupNode[]): RuleGroupNode[] {
  const out: RuleGroupNode[] = [];
  const walk = (nodes: RuleGroupNode[]) => {
    for (const node of nodes) {
      if (node.children.length === 0) out.push(node);
      else walk(node.children);
    }
  };
  walk(groups);
  return out;
}

function displayName(name: string): string {
  return name.trim().length === 0 ? '未命名' : name;
}

/**
 * Client mirror of `commands::validate_settings` so the UI can block an invalid
 * run before an RPC round trip. The backend stays authoritative.
 */
export function validateSettings(settings: Settings): SettingsValidation {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (settings.ruleGroups.length === 0) {
    errors.push('请至少配置一个规则组');
  }

  const leaves = collectLeaves(settings.ruleGroups);
  if (leaves.some((leaf) => !leafIsConfigured(leaf))) {
    errors.push('还有未配置评论内容的规则组，请完善配置');
  }

  for (const leaf of leaves) {
    if (!leafIsConfigured(leaf)) {
      errors.push(`叶子规则组「${displayName(leaf.name)}」需要至少一条文案或一个附件`);
    }
    if (leaf.kind === 'ai' && (leaf.aiPrompt ?? '').trim().length === 0) {
      errors.push(`AI 规则组「${displayName(leaf.name)}」需要填写判定提示词`);
    }
  }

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

  return { ok: errors.length === 0, errors, warnings };
}
