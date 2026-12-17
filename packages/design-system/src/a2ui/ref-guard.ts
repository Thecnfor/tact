export type RefCheck =
  | { status: 'ok'; evidenceId: string }
  | { status: 'streaming_pending' }
  | { status: 'literal_violation'; reason: string };

export type EvidenceResolver = (evidenceId: string) => { value: number; unit?: string } | null;

const REF_PATTERN = /^ref\(\s*["']?([^"')]+)["']?\s*\)$/;

export const REF_NUMERIC_FIELDS: Record<string, string[]> = {
  MetricCard: ['value'],
  MetricWithCI: ['value', 'ci_low', 'ci_high', 'p_value'],
};

export function parseRef(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = REF_PATTERN.exec(value.trim());
  return m ? m[1].trim() : null;
}

export function checkNumericRef(value: unknown, streaming = false): RefCheck {
  const evidenceId = parseRef(value);
  if (evidenceId) return { status: 'ok', evidenceId };

  if (typeof value === 'string' && streaming) {
    const trimmed = value.trim();
    if (trimmed.startsWith('ref(') && !trimmed.endsWith(')')) {
      return { status: 'streaming_pending' };
    }
  }

  if (typeof value === 'number') {
    return {
      status: 'literal_violation',
      reason: '结构化数值字段只接受 ref("ev_xxx") 证据引用，不允许 LLM 直接产出字面数字。',
    };
  }
  if (typeof value === 'string') {
    return {
      status: 'literal_violation',
      reason: '结构化数值字段只接受 ref("ev_xxx") 证据引用，当前为未核验文本。',
    };
  }
  return {
    status: 'literal_violation',
    reason: '结构化数值字段缺失或类型非法。',
  };
}

export function resolveNumericField(
  raw: unknown,
  resolveEvidence: EvidenceResolver | undefined,
  streaming = false,
): { text: string; unverified: boolean; pending: boolean; evidenceId?: string } {
  const check = checkNumericRef(raw, streaming);
  if (check.status === 'streaming_pending') {
    return { text: '…', unverified: false, pending: true };
  }
  if (check.status === 'literal_violation') {
    return { text: typeof raw === 'string' ? raw : '未核验', unverified: true, pending: false };
  }
  const resolved = resolveEvidence?.(check.evidenceId);
  if (!resolved) {
    return {
      text: `未核验（${check.evidenceId}）`,
      unverified: true,
      pending: false,
      evidenceId: check.evidenceId,
    };
  }
  return {
    text: `${resolved.value}${resolved.unit ? ` ${resolved.unit}` : ''}`,
    unverified: false,
    pending: false,
    evidenceId: check.evidenceId,
  };
}
