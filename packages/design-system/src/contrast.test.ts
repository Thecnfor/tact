import { describe, expect, it } from 'vitest';

function luminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: string, b: string): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * 令牌真源：这些值必须与 `tokens.css` 保持一致（Vercel / Geist 冷中性灰阶）。
 * 改 tokens.css 里的 ink / 表面值时同步改这里——否则对比度回归会静默通过。
 */
const DARK = {
  canvas: '#000000',
  panel: '#0a0a0a',
  inset: '#111111',
  elevated: '#1f1f1f',
  ink: '#fafafa',
  muted: '#a1a1a1',
  faint: '#8f8f8f',
  semantic: ['#3ddc84', '#3b9eff', '#ffb84d', '#ff6b6b', '#9ca3af'],
};

const LIGHT = {
  canvas: '#fafafa',
  panel: '#ffffff',
  inset: '#fafafa',
  elevated: '#f2f2f2',
  ink: '#111111',
  muted: '#555555',
  faint: '#666666',
  semantic: ['#0b7a43', '#0a4bb5', '#8a5300', '#b3261e', '#4b5563'],
};

describe('WCAG 2.2 AA 对比度审计（Geist 基线）', () => {
  it('深色：正文与最弱文字在所有表面都达到 AA', () => {
    for (const surface of [DARK.canvas, DARK.panel, DARK.inset, DARK.elevated]) {
      expect(contrast(DARK.ink, surface), `ink on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(DARK.muted, surface), `muted on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(DARK.faint, surface), `faint on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('浅色：正文与最弱文字在所有表面都达到 AA', () => {
    for (const surface of [LIGHT.canvas, LIGHT.panel, LIGHT.inset, LIGHT.elevated]) {
      expect(contrast(LIGHT.ink, surface), `ink on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(LIGHT.muted, surface), `muted on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(LIGHT.faint, surface), `faint on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('语义文字色在面板底上达到 AA', () => {
    for (const ink of DARK.semantic) {
      expect(contrast(ink, DARK.panel), `dark ${ink}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const ink of LIGHT.semantic) {
      expect(contrast(ink, LIGHT.panel), `light ${ink}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('主操作按钮（黑白反相实心）达到 AA', () => {
    expect(contrast('#0a0a0a', '#fafafa')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', '#171717')).toBeGreaterThanOrEqual(4.5);
  });
});
