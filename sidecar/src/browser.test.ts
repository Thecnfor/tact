/**
 * Browser lifecycle against real Chrome: stealth defaults, per-account profile
 * isolation, session capture/restore, and the Douyin login handshake.
 *
 * Skips itself when no Chrome binary is available.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureLogin, close, launch, restore, storageState } from "./browser.ts";
import type { BrowserSession } from "./browser.ts";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH ?? "",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

function chromePath(): string | null {
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate && Bun.file(candidate).size > 0) return candidate;
  }
  return null;
}

/** Every process whose command line carries `needle`. Linux-only helper. */
function commandLinesWith(needle: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const raw = readFileSync(`/proc/${entry}/cmdline`, "utf8");
      const line = raw.split("\0").join(" ");
      if (line.includes(needle)) out.push(line);
    } catch {
      // Process vanished between listing and reading.
    }
  }
  return out;
}

const chrome = chromePath();
const describeIfChrome = chrome ? describe : describe.skip;

function profileDir(): string {
  return mkdtempSync(join(tmpdir(), "tact-browser-"));
}

describeIfChrome("chrome lifecycle", () => {
  const sessions: BrowserSession[] = [];

  afterAll(async () => {
    for (const session of sessions) await close(session, true).catch(() => undefined);
  });

  async function open(dir = profileDir()): Promise<BrowserSession> {
    const outcome = await launch({
      executablePath: chrome!,
      headless: true,
      userDataDir: dir,
      args: ["--no-first-run"],
      timeoutMs: 45_000,
    });
    sessions.push(outcome.session);
    return outcome.session;
  }

  test("masks navigator.webdriver and drops --enable-automation", async () => {
    const dir = profileDir();
    const session = await open(dir);

    // A normal browser reports `false` (or an undefined masked getter); the
    // automation build reports `true`. Anything but `true` proves the switch is
    // gone and the mask applied.
    const webdriver = await session.page.evaluate(
      () => navigator.webdriver,
      undefined,
      undefined,
      false,
    );
    expect(webdriver).not.toBe(true);

    if (process.platform === "linux") {
      const lines = commandLinesWith(dir);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line).not.toContain("--enable-automation");
      }
    }
  }, 90_000);

  test("keeps one profile per account directory", async () => {
    const first = profileDir();
    const second = profileDir();
    const a = await open(first);
    const b = await open(second);
    expect(a.context === b.context).toBe(false);
    expect(readdirSync(first).length).toBeGreaterThan(0);
    expect(readdirSync(second).length).toBeGreaterThan(0);
  }, 90_000);

  test("round-trips a cookie through storage state and restore", async () => {
    const session = await open();
    await session.page.goto("about:blank");
    await session.context.addCookies([
      {
        name: "tact_probe",
        value: "42",
        domain: "example.com",
        path: "/",
        expires: Math.floor(Date.now() / 1000) + 3_600,
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);
    const state = await storageState(session);
    expect(state.cookies.length).toBe(1);

    const other = await open();
    await restore(other, state);
    const names = (await other.context.cookies()).map((cookie) => cookie.name);
    expect(names).toContain("tact_probe");
  }, 120_000);
});

const LOGIN_PAGE = `<!doctype html>
<html><head><meta charset="utf-8"><title>login fixture</title></head><body>
<div id="login-panel-new" style="display:none">请登录</div>
<script>
  const params = new URLSearchParams(location.search);
  const outcome = params.get("outcome") ?? "ok";
  const panel = document.getElementById("login-panel-new");
  // The panel appears first, exactly like the real page.
  setTimeout(() => { panel.style.display = "block"; }, 50);
  if (outcome === "ok") {
    setTimeout(() => {
      panel.style.display = "none";
      localStorage.setItem("HasUserLogin", "1");
    }, 400);
  }
  // "timeout": the panel stays and the flag is never written.
</script>
</body></html>`;

describeIfChrome("douyin login handshake", () => {
  let server: ReturnType<typeof Bun.serve>;
  let baseUrl: string;
  let session: BrowserSession | null = null;

  afterAll(async () => {
    if (session) await close(session, true).catch(() => undefined);
    server?.stop(true);
  });

  async function boot(): Promise<string> {
    server = Bun.serve({
      port: 0,
      fetch: () => new Response(LOGIN_PAGE, { headers: { "content-type": "text/html; charset=utf-8" } }),
    });
    baseUrl = `http://localhost:${server.port}/`;
    const outcome = await launch({
      executablePath: chrome!,
      headless: true,
      userDataDir: profileDir(),
      args: [],
      timeoutMs: 45_000,
    });
    session = outcome.session;
    return baseUrl;
  }

  test("returns the full storage state once the flag is set", async () => {
    const url = await boot();
    const result = await captureLogin(session!, { url: `${url}?outcome=ok`, timeoutMs: 20_000 });
    expect(result.storageState.cookies).toBeDefined();
    const origins = result.storageState.origins as { origin: string; localStorage: { name: string; value: string }[] }[];
    const origin = origins.find((entry) => entry.origin === new URL(url).origin);
    expect(origin?.localStorage.some((entry) => entry.name === "HasUserLogin" && entry.value === "1")).toBe(true);
    expect(result.elapsedMs).toBeGreaterThan(0);
  }, 120_000);

  test("fails with E_TIMEOUT when the flag never appears", async () => {
    const url = baseUrl ?? (await boot());
    const error = await captureLogin(session!, { url: `${url}?outcome=timeout`, timeoutMs: 2_000 }).catch(
      (cause: unknown) => cause as Error,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe("E_TIMEOUT");
  }, 120_000);
});
