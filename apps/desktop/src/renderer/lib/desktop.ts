import type { UiRuntimeFlags } from '@tact/contracts';

/**
 * Single nullable entry point for Electron host capabilities. Browser-only
 * previews have no `window.tactDesktop`, so every desktop-specific affordance
 * must degrade explicitly instead of assuming the host exists.
 */
export interface WindowChrome {
  overlayColor: string;
  overlaySymbolColor: string;
  backgroundColor: string;
}

export type SaveTextResult = { path: string } | { canceled: true } | { error: string };
export type OpenTextResult = { path: string; content: string } | { canceled: true } | { error: string };
export interface DebugOpenResult {
  ok: boolean;
  message: string;
}

export interface DesktopBridge {
  platform?: string;
  uiFlags?: UiRuntimeFlags | null;
  minimize: () => void;
  maximize: () => void;
  close: () => void;
  setWindowChrome?: (chrome: WindowChrome) => void;
  copyText?: (text: string) => Promise<boolean>;
  hasKey?: () => Promise<boolean>;
  pickPath?: (kind: 'file' | 'folder') => Promise<string | null>;
  saveTextFile?: (defaultName: string, content: string) => Promise<SaveTextResult>;
  openTextFile?: () => Promise<OpenTextResult>;
  openDouyinDebug?: (params: {
    accountId: string;
    chromePath: string;
    url?: string;
  }) => Promise<DebugOpenResult>;
}

export function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { tactDesktop?: DesktopBridge }).tactDesktop ?? null;
}
