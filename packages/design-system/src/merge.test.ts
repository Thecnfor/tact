import { describe, expect, it } from 'vitest';
import { cn } from './index.js';

/**
 * 回归锁：自定义字阶（text-body 等）与任意值文字色（text-[var(--…)]）
 * 必须同时保留。tailwind-merge 会把它们当成同一组，导致主按钮白底白字。
 */
describe('cn 类名合并', () => {
  it('字号与文字色互不覆盖', () => {
    const merged = cn('text-[var(--accent-ink)]', 'text-body');
    expect(merged).toContain('text-[var(--accent-ink)]');
    expect(merged).toContain('text-body');
  });

  it('后写的文字色覆盖先写的文字色，但仍保留字号', () => {
    const merged = cn('text-dense', 'text-[var(--danger-ink)]', 'text-[var(--text-secondary)]');
    expect(merged).toContain('text-dense');
    expect(merged).toContain('text-[var(--text-secondary)]');
    expect(merged).not.toContain('text-[var(--danger-ink)]');
  });
});
