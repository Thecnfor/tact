/**
 * Renderer-local UI flags (template banner / Douyin limit hint dismissal).
 * This module is the single allowlisted place that reads raw localStorage;
 * feature components only call these helpers.
 */
export const TEMPLATE_ALERT_DISMISSED_KEY = 'laizan-template-alert-dismissed';
export const DOUYIN_LIMIT_DIALOG_DISMISSED_KEY = 'laizan-douyin-limit-dialog-dismissed';

export function readStoredFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function writeStoredFlag(key: string, dismissed: boolean): void {
  try {
    if (dismissed) window.localStorage.setItem(key, '1');
    else window.localStorage.removeItem(key);
  } catch {
    /* storage disabled: dismissal is per-session only */
  }
}
