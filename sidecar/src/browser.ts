/**
 * Chrome lifecycle: a persistent profile per account, stealth defaults, session
 * capture and the Douyin login handshake.
 *
 * Launch policy:
 *  - Patchright drives the user's own Chrome (`executablePath`).
 *  - The profile directory is supplied by the host and is already per account
 *    (`profiles/<account_id>/`), so cookies, storage and cache never mix.
 *  - `--enable-automation` is removed from the default switch set and
 *    `navigator.webdriver` is masked, so the page sees a normal browser.
 *  - A proxy may be passed per launch; credentials are split out of the URL.
 *
 * Login (`captureLogin`): open `https://www.douyin.com/?recommend=1`, wait up to
 * 6 s for `#login-panel-new` to appear, then up to 180 s for it to disappear,
 * verify `localStorage.HasUserLogin === "1"`, and return the full storage state
 * for the host to keep in the OS keyring.
 */

import { chromium } from "patchright";
import type { BrowserContext, Page } from "patchright";
import { SELECTORS, TIMING } from "./douyin.ts";
import type {
  LaunchParams,
  LaunchResult,
  StorageState,
  Viewport,
  WaitForLoginParams,
  WaitForLoginResult,
} from "./protocol.ts";

export interface BrowserSession {
  context: BrowserContext;
  page: Page;
}

export interface LaunchOutcome extends LaunchResult {
  session: BrowserSession;
}

interface StoredCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Strict" | "Lax" | "None";
}

interface StoredOrigin {
  origin: string;
  localStorage: { name: string; value: string }[];
}

export interface LoginParams {
  url: string;
  /** How long the user gets to finish signing in. Defaults to 180 s. */
  timeoutMs?: number;
}

export interface LoginOutcome {
  storageState: StorageState;
  elapsedMs: number;
}

/** Chrome's own automation switch, stripped from the default argument set. */
const AUTOMATION_SWITCH = "--enable-automation";

function baseArgs(): string[] {
  const args = [
    "--disable-blink-features=AutomationControlled",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-features=Translate,MediaRouter",
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-dev-shm-usage",
  ];
  // Root in a container needs --no-sandbox; a normal user session must not.
  if (typeof process.getuid === "function" && process.getuid() === 0) {
    args.push("--no-sandbox");
  }
  return args;
}

function toViewport(viewport: Viewport | undefined): { width: number; height: number } | null {
  if (!viewport) return null;
  return { width: Math.max(320, Math.round(viewport.width)), height: Math.max(240, Math.round(viewport.height)) };
}

function splitProxy(proxy: string | undefined): { server: string; username?: string; password?: string } | undefined {
  if (!proxy) return undefined;
  try {
    const parsed = new URL(proxy);
    const credentials = parsed.username
      ? { username: decodeURIComponent(parsed.username), password: decodeURIComponent(parsed.password) }
      : {};
    parsed.username = "";
    parsed.password = "";
    return { server: parsed.toString().replace(/\/$/, ""), ...credentials };
  } catch {
    return { server: proxy };
  }
}

/**
 * Launch a persistent Chrome profile and return its first page.
 *
 * `storageState` is applied with `context.setStorageState()` after launch rather
 * than as a launch option, so the same code path serves both a fresh profile and
 * a re-seeded one.
 */
export async function launch(params: LaunchParams): Promise<LaunchOutcome> {
  const viewport = toViewport(params.viewport);
  const timeout = params.timeoutMs && params.timeoutMs > 0 ? params.timeoutMs : 30_000;
  const proxy = splitProxy(params.proxy);

  let context: BrowserContext;
  try {
    context = await chromium.launchPersistentContext(params.userDataDir, {
      executablePath: params.executablePath,
      headless: params.headless,
      args: [...baseArgs(), ...(params.args ?? [])],
      ignoreDefaultArgs: [AUTOMATION_SWITCH],
      ...(proxy ? { proxy } : {}),
      ...(viewport ? { viewport } : { viewport: null }),
      acceptDownloads: true,
      timeout,
    });
  } catch (cause) {
    const error = new Error(`browser launch failed: ${(cause as Error).message}`);
    error.name = "E_BROWSER_LAUNCH";
    throw error;
  }

  await installStealth(context);

  const existing = context.pages();
  const page = existing.length > 0 ? existing[0]! : await context.newPage();

  if (params.startUrl) {
    try {
      await page.goto(params.startUrl, { waitUntil: "domcontentloaded", timeout });
    } catch (cause) {
      await context.close().catch(() => undefined);
      const error = new Error(`navigation to ${params.startUrl} failed: ${(cause as Error).message}`);
      error.name = "E_NAVIGATION";
      throw error;
    }
  }

  const version = (() => {
    try {
      return context.browser()?.version() ?? "unknown";
    } catch {
      return "unknown";
    }
  })();

  return {
    pid: null, // patchright does not expose the child pid across platforms
    version: process.env.TACT_SIDECAR_VERSION ?? "0.2.0",
    browserVersion: version,
    session: { context, page },
  };
}

/**
 * Mask the automation markers a page can read. This runs in every frame before
 * any page script: `navigator.webdriver` is the one Chrome sets itself, and the
 * plugin/language surfaces are the usual secondary tells.
 */
async function installStealth(context: BrowserContext): Promise<void> {
  await context.addInitScript({
    content: `
      (() => {
        const define = (target, key, value) => {
          try {
            Object.defineProperty(target, key, { get: () => value, configurable: true });
          } catch { /* frozen in this frame */ }
        };
        define(Navigator.prototype, "webdriver", undefined);
        define(Navigator.prototype, "languages", ["zh-CN", "zh", "en"]);
        define(Navigator.prototype, "plugins", []);
      })();
    `,
  });
}

export async function close(session: BrowserSession, force = false): Promise<{ closed: true }> {
  try {
    if (force) {
      // Best effort: kill the driver-side connection without graceful teardown.
      await session.context.close().catch(() => undefined);
    } else {
      await session.context.close();
    }
  } catch (cause) {
    const message = (cause as Error).message;
    if (!/closed|disconnected|target/i.test(message)) {
      const error = new Error(`browser close failed: ${message}`);
      error.name = "E_BROWSER_GONE";
      throw error;
    }
  }
  return { closed: true };
}

export async function storageState(session: BrowserSession): Promise<StorageState> {
  const state = await session.context.storageState();
  return { cookies: state.cookies ?? [], origins: state.origins ?? [] };
}

/**
 * Replace the profile's cookies/localStorage with a previously captured state.
 * One call, no per-origin navigation: `setStorageState` writes the origin
 * storage directly and leaves whatever the app stores later intact.
 */
export async function restore(session: BrowserSession, state: StorageState): Promise<{ restored: true }> {
  const cookies = Array.isArray(state.cookies) ? state.cookies : [];
  const origins = Array.isArray(state.origins) ? state.origins : [];
  const payload = {
    cookies: cookies as StoredCookie[],
    origins: origins as StoredOrigin[],
  };
  await session.context.setStorageState(payload);
  return { restored: true };
}

export async function screenshot(session: BrowserSession, path: string, fullPage = false): Promise<{ path: string }> {
  await session.page.screenshot({ path, fullPage });
  return { path };
}

/** `localStorage.HasUserLogin === "1"` in the Douyin origin. */
export async function hasUserLoginFlag(session: BrowserSession): Promise<boolean> {
  try {
    // Main world: Patchright's default evaluate context is isolated.
    return await session.page.evaluate(() => {
      try {
        return window.localStorage.getItem("HasUserLogin") === "1";
      } catch {
        return false;
      }
    }, undefined, undefined, false);
  } catch {
    return false;
  }
}

/**
 * The login handshake, in the reference implementation's order but awaited:
 *
 *  1. `await page.goto(home)` — the original never awaited this and raced its
 *     own selector wait.
 *  2. Wait up to 6 s for the login panel to appear; a timeout is ignored, since
 *     an already-signed-in profile never shows it.
 *  3. Wait up to 180 s for the panel to disappear.
 *  4. Require `localStorage.HasUserLogin === "1"`, otherwise `E_TIMEOUT`.
 *  5. Return the complete storage state for the keyring.
 */
export async function captureLogin(session: BrowserSession, params: LoginParams): Promise<LoginOutcome> {
  const started = Date.now();
  const page = session.page;
  const totalMs = params.timeoutMs && params.timeoutMs > 0 ? params.timeoutMs : TIMING.loginPanelGoneMs;

  try {
    await page.goto(params.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  } catch (cause) {
    const error = new Error(`login navigation failed: ${(cause as Error).message}`);
    error.name = "E_NAVIGATION";
    throw error;
  }

  const panel = SELECTORS.loginPanel;
  try {
    await page.waitForSelector(panel, { state: "visible", timeout: TIMING.loginPanelAppearMs });
  } catch {
    // No panel: either already signed in or the page has not rendered it yet.
  }

  const goneBy = Date.now() + totalMs;
  try {
    await page.waitForSelector(panel, { state: "hidden", timeout: Math.max(1, goneBy - Date.now()) });
  } catch {
    const error = new Error(`login panel ${panel} was still visible after ${totalMs}ms`);
    error.name = "E_TIMEOUT";
    throw error;
  }

  // The panel can detach a beat before the site writes its own flag.
  while (Date.now() < goneBy) {
    if (await hasUserLoginFlag(session)) {
      return { storageState: await storageState(session), elapsedMs: Date.now() - started };
    }
    await new Promise<void>((r) => setTimeout(r, TIMING.loginPollMs));
  }

  const error = new Error(`localStorage.HasUserLogin !== "1" after ${totalMs}ms`);
  error.name = "E_TIMEOUT";
  throw error;
}

/**
 * The generic `session.waitForLogin` handler: poll the flag, and when a
 * `readySelector` is supplied, also wait for it to appear and then detach (the
 * login form disappearing is a stronger signal than the dashboard appearing).
 *
 * The Douyin handshake is `captureLogin`, which additionally navigates to the
 * feed home and enforces `HasUserLogin`.
 */
export async function waitForLogin(session: BrowserSession, params: WaitForLoginParams): Promise<WaitForLoginResult> {
  const started = Date.now();
  const cap = Math.min(params.timeoutMs > 0 ? params.timeoutMs : TIMING.loginPanelGoneMs, TIMING.loginPanelGoneMs);
  const deadline = started + cap;
  const page = session.page;

  let flagSeen = false;
  while (Date.now() < deadline) {
    if (await hasUserLoginFlag(session)) {
      flagSeen = true;
      break;
    }
    await new Promise<void>((r) => setTimeout(r, TIMING.loginPollMs));
  }
  if (!flagSeen) {
    const error = new Error(`login flag ${params.flagKey} was not set within ${cap}ms`);
    error.name = "E_TIMEOUT";
    throw error;
  }

  if (params.readySelector) {
    const selector = params.readySelector;
    try {
      await page.waitForSelector(selector, { state: "visible", timeout: Math.max(1, deadline - Date.now()) });
      await page.waitForSelector(selector, { state: "hidden", timeout: Math.max(1, deadline - Date.now()) });
    } catch {
      // A selector that never detaches is still a completed login if the flag is set.
    }
  }

  if (params.settleMs && params.settleMs > 0) {
    await new Promise<void>((r) => setTimeout(r, params.settleMs));
  }

  return { storageState: await storageState(session), elapsedMs: Date.now() - started };
}
