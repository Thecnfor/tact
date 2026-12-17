import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge 默认不认识 `text-meta` / `text-body` 这类自定义字阶，
 * 会把它们和 `text-[var(--accent-ink)]` 归为同一组 text-*，合并时丢掉其中一个——
 * 表现为主按钮白底白字。这里显式登记字阶组，字号与文字色从此互不冲突。
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['meta', 'dense', 'body', 'subtitle', 'title', 'display'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const VIZ_PALETTE_DARK = [
  '#6C9BE8',
  '#F0A44B',
  '#34C2B0',
  '#A78BFA',
  '#F08A5D',
  '#9DC15A',
  '#4FC3E8',
  '#E17FD0',
] as const;

export const VIZ_PALETTE_LIGHT = [
  '#3B6FD4',
  '#D97706',
  '#0E9384',
  '#7C3AED',
  '#C2410C',
  '#4D7C0F',
  '#0891B2',
  '#A21CAF',
] as const;

/**
 * Token 数量的唯一展示口径：过万用「万」，过亿用「亿」，避免 k/M/原始数字混用。
 * 仅用于展示，不参与计算。
 */
export function formatTokenCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 100_000_000) {
    const text = (value / 100_000_000).toFixed(1).replace(/\.0$/, '');
    return `${text}亿`;
  }
  if (abs >= 10_000) {
    const text = (value / 10_000).toFixed(1).replace(/\.0$/, '');
    return `${text}万`;
  }
  return String(Math.round(value));
}

export function formatSignedChange(
  value: number,
  convention: 'cn' | 'intl' | 'mono' = 'cn',
  unit = '',
): { text: string; arrow: '▲' | '▼' | '—'; colorClass: string } {
  if (Math.abs(value) < 1e-9) {
    return { text: `0.00${unit}`, arrow: '—', colorClass: 'text-[var(--text-tertiary)]' };
  }
  const isUp = value > 0;
  const arrow = isUp ? '▲' : '▼';
  const sign = isUp ? '+' : '−';
  const text = `${arrow} ${sign}${Math.abs(value).toFixed(2)}${unit}`;
  if (convention === 'mono') {
    return { text, arrow, colorClass: 'text-[var(--text-primary)]' };
  }
  const isRed = (convention === 'cn' && isUp) || (convention === 'intl' && !isUp);
  return {
    text,
    arrow,
    colorClass: isRed ? 'text-[var(--danger-ink)]' : 'text-[var(--ok-ink)]',
  };
}

export * from './a2ui/index.js';
export * from './components.js';
export * from './ui/data-table.js';
export * from './ui/virtual-list.js';
