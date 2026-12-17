/** Site/flow constants shared by setup, runner and sidecar supervision. */

export const DOUYIN_HOME = 'https://www.douyin.com/?recommend=1';
export const LOGIN_PANEL_SELECTOR = '#login-panel-new';
export const LOGIN_TIMEOUT_MS = 180_000;
export const TEST_LAUNCH_GRACE_MS = 90_000;

export function storageRefFor(accountId: string): string {
  return `storage.${accountId}`;
}
