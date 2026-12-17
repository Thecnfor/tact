import fs from 'node:fs';
import path from 'node:path';
import {
  type Account,
  type ChromeCandidate,
  LaunchResultSchema,
  type LaunchTestResult,
  type LoginResult,
  METHOD_BROWSER_LAUNCH,
  type NewAccount,
  type RuntimeInfo,
  SETTINGS_VERSION,
  type SetupState,
} from '@tact/contracts';
import {
  DOUYIN_HOME,
  LOGIN_PANEL_SELECTOR,
  LOGIN_TIMEOUT_MS,
  storageRefFor,
  TEST_LAUNCH_GRACE_MS,
} from '../constants.js';
import { insertAccount, listAccounts, touchAccount, updateStorageRef } from '../db/accounts.js';
import { newId } from '../db/index.js';
import { AppError } from '../errors.js';
import { detect, detectFirstExisting, isExecutable } from '../platform/chrome.js';
import { type AppRuntime, loadAiSettings, settledSettingsDefaults } from '../state.js';
import {
  ensureDirIo,
  removeDirBestEffort,
  resolvedChromePath,
  storeChromePath,
  storeSettings,
  withSidecar,
} from './helpers.js';

export { DOUYIN_HOME, LOGIN_PANEL_SELECTOR, LOGIN_TIMEOUT_MS };

function rustOs(): string {
  if (process.platform === 'darwin') return 'macos';
  if (process.platform === 'win32') return 'windows';
  return process.platform;
}

function rustArch(): string {
  if (process.arch === 'x64') return 'x86_64';
  if (process.arch === 'arm64') return 'aarch64';
  if (process.arch === 'ia32') return 'x86';
  return process.arch;
}

export function buildRuntimeInfo(runtime: AppRuntime): RuntimeInfo {
  return {
    version: runtime.version,
    os: rustOs(),
    arch: rustArch(),
    sidecarPath: runtime.paths.sidecarPath,
    sidecarPresent: runtime.paths.sidecarPresent(),
    dataDir: runtime.paths.dataDir,
    dbPath: runtime.paths.dbPath,
    debug: runtime.debug,
  };
}

export async function setupState(runtime: AppRuntime): Promise<SetupState> {
  const accounts = listAccounts(runtime.db);
  const account = accounts[0] ?? null;
  let hasStorage = false;
  if (account?.storageRef) {
    hasStorage = await runtime.secrets.exists(account.storageRef);
  }
  const chromePath = resolvedChromePath(runtime);
  const chromeCandidates = detect();
  const ai = await loadAiSettings(runtime);
  return {
    account,
    hasStorage,
    chromePath,
    chromeCandidates,
    ai,
    runtime: buildRuntimeInfo(runtime),
  };
}

export async function setupTestChrome(runtime: AppRuntime, chromePath: string): Promise<LaunchTestResult> {
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  if (!isExecutable(chromePath)) {
    return {
      ok: false,
      browserVersion: null,
      message: `路径不可执行: ${chromePath}`,
      elapsedMs: elapsed(),
    };
  }

  const dataDir = path.join(runtime.paths.dataDir, 'chrome-test');
  const params = {
    executablePath: chromePath,
    headless: true,
    userDataDir: dataDir,
    proxy: null,
    args: ['--no-first-run', '--no-default-browser-check'],
    viewport: null,
    timeoutMs: 30_000,
    startUrl: null,
  };

  try {
    const launch = await withSidecar(runtime, async (sidecar) => {
      const value = await sidecar.callTimeout(METHOD_BROWSER_LAUNCH, params, TEST_LAUNCH_GRACE_MS);
      return LaunchResultSchema.parse(value);
    });
    storeChromePath(runtime, chromePath);
    runtime.setChromePath(chromePath);
    return {
      ok: true,
      browserVersion: launch.browserVersion,
      message: '浏览器启动成功',
      elapsedMs: elapsed(),
    };
  } catch (err) {
    const appErr = AppError.from(err);
    return {
      ok: false,
      browserVersion: null,
      message: appErr.display(),
      elapsedMs: elapsed(),
    };
  }
}

export async function setupLogin(runtime: AppRuntime, accountId: string): Promise<LoginResult> {
  const started = Date.now();
  const elapsed = () => Date.now() - started;
  const account = runtime.db.prepare('SELECT id FROM accounts WHERE id = ?1').get(accountId) as
    | { id: string }
    | undefined;
  if (!account) throw AppError.notFound(`账号 ${accountId}`);
  const executable = resolvedChromePath(runtime) ?? detectFirstExisting();
  if (!executable) {
    throw AppError.invalid('未找到 Chrome，请先选择浏览器可执行文件');
  }

  const profileDir = runtime.paths.profileDir(accountId);
  ensureDirIo(profileDir);

  const launch = {
    executablePath: executable,
    headless: false,
    userDataDir: profileDir,
    proxy: (
      runtime.db.prepare('SELECT proxy FROM accounts WHERE id = ?1').get(accountId) as {
        proxy: string | null;
      }
    ).proxy,
    args: ['--disable-blink-features=AutomationControlled'],
    viewport: null,
    timeoutMs: 30_000,
    startUrl: DOUYIN_HOME,
  };

  let outcome: { ok: true; storageState: unknown } | { ok: false; error: AppError };
  try {
    outcome = await withSidecar(runtime, async (sidecar) => {
      const launched = await sidecar.launchBrowser(launch);
      console.info(`[tact] login browser launched (version ${launched.browserVersion})`);
      const result = await sidecar.captureLogin(LOGIN_TIMEOUT_MS);
      return { ok: true as const, storageState: result.storageState };
    });
  } catch (err) {
    outcome = { ok: false, error: AppError.from(err) };
  }

  if (!outcome.ok) {
    return {
      ok: false,
      accountId,
      message: outcome.error.display(),
      elapsedMs: elapsed(),
    };
  }

  const reference = storageRefFor(accountId);
  const payload = JSON.stringify(outcome.storageState);
  await runtime.secrets.set(reference, payload);
  updateStorageRef(runtime.db, accountId, reference);
  touchAccount(runtime.db, accountId);
  console.info(`[tact] stored storage state for ${accountId} (${Buffer.byteLength(payload, 'utf8')} bytes)`);
  return {
    ok: true,
    accountId,
    message: '登录状态已保存',
    elapsedMs: elapsed(),
  };
}

export async function setupLogout(runtime: AppRuntime, accountId: string): Promise<void> {
  const row = runtime.db.prepare('SELECT id, storage_ref FROM accounts WHERE id = ?1').get(accountId) as
    | { id: string; storage_ref: string | null }
    | undefined;
  if (!row) throw AppError.notFound(`账号 ${accountId}`);
  if (row.storage_ref) {
    await runtime.secrets.delete(row.storage_ref);
  }
  updateStorageRef(runtime.db, accountId, null);
  removeDirBestEffort(runtime.paths.profileDir(accountId));
}

export function accountCreate(
  runtime: AppRuntime,
  label: string,
  targetOrigin: string,
  proxy: string | null,
): Account {
  const input: NewAccount = { label, targetOrigin, proxy };
  const id = newId();
  const profileDir = runtime.paths.profileDir(id);
  ensureDirIo(profileDir);
  let account: Account;
  try {
    account = insertAccount(runtime.db, input, id, profileDir);
  } catch (err) {
    throw AppError.from(err);
  }
  const settings = { ...settledSettingsDefaults(), version: SETTINGS_VERSION };
  storeSettings(runtime, account.id, settings);
  return account;
}

export function accountList(runtime: AppRuntime): Account[] {
  return listAccounts(runtime.db);
}

export async function chromeSelect(runtime: AppRuntime): Promise<string | null> {
  return runtime.chromeSelect();
}

export function chromeDetect(): ChromeCandidate[] {
  return detect();
}

export function runtimeInfo(runtime: AppRuntime): RuntimeInfo {
  return buildRuntimeInfo(runtime);
}

export function profileExists(runtime: AppRuntime, accountId: string): boolean {
  return fs.existsSync(runtime.paths.profileDir(accountId));
}
