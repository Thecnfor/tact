/**
 * Live acceptance run against real douyin.com on a real desktop.
 *
 * This is NOT a fixture test: it launches the user's own Chrome against the
 * live site, with the user's own logged-in profile, and publishes at most one
 * (or two) comments. Every step is instrumented so a failing selector can be
 * pasted back verbatim.
 *
 * Chain: it drives the exact modules the compiled sidecar bundles —
 * `browser.ts` (launch/stealth/login), `interceptor.ts` (the three XHRs),
 * `dom.ts` (semantic resolution, panel, composer), `humanize.ts` (typing),
 * `workflow.ts` (`uploadImage`, `resolveImagePath`). Only the stdio framing is
 * skipped, because the probes need raw response bodies and per-candidate
 * selector results that the `event` notifications do not carry.
 *
 * Usage:
 *   bun scripts/live-e2e-verify.ts --user-data-dir .tmp-live-profile --keyword 火锅
 *   bun scripts/live-e2e-verify.ts --video-url https://www.douyin.com/video/7... --max 1
 *
 * Nothing is written to the repository: artifacts go to `.tmp-debug/`, and the
 * login state stays in the profile directory Chrome already owns (never dumped).
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";
import type { Locator, Page } from "patchright";
import { close, hasUserLoginFlag, launch } from "../src/browser.ts";
import type { BrowserSession } from "../src/browser.ts";
import { captchaPageVisible, focusComposer, openPanel, readActiveVideo, readVideoDomMeta } from "../src/dom.ts";
import { DOUYIN_HOME, NETWORK, SELECTORS, TIMING } from "../src/douyin.ts";
import { Humanizer } from "../src/humanize.ts";
import {
  Interceptor,
  awemesFromInline,
  extractCommentTimes,
  extractCommentTotal,
  readInlineData,
} from "../src/interceptor.ts";
import { resolveImagePath, uploadImage } from "../src/workflow.ts";

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

interface Options {
  userDataDir: string;
  chrome: string;
  keyword: string | null;
  videoUrl: string | null;
  /** Entry page for the first navigation; defaults to the feed home. */
  entryUrl: string | null;
  max: number;
  scanLimit: number;
  comment: string;
  image: string | null;
  loginTimeoutMs: number;
  requireActive: boolean;
  reportPath: string;
  debugDir: string;
}

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH ?? "",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

function detectChrome(): string {
  for (const candidate of CHROME_CANDIDATES) {
    if (candidate.length === 0) continue;
    try {
      // A size check only: never read a 200 MB binary into memory.
      if (statSync(candidate).size > 0) return candidate;
    } catch {
      // Not this one.
    }
  }
  throw new Error("未找到 Chrome，请用 --chrome <路径> 指定可执行文件");
}

function parseArgs(argv: string[]): Options {
  const value = (name: string): string | null => {
    const index = argv.indexOf(`--${name}`);
    if (index === -1) return null;
    const next = argv[index + 1];
    return next && !next.startsWith("--") ? next : "";
  };
  const flag = (name: string): boolean => argv.includes(`--${name}`);

  const int = (name: string, fallback: number, min: number, max: number): number => {
    const parsed = Number.parseInt(value(name) ?? "", 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  };

  return {
    userDataDir: resolvePath(value("user-data-dir") || ".tmp-live-profile"),
    chrome: value("chrome") || detectChrome(),
    keyword: value("keyword") || null,
    videoUrl: value("video-url") || null,
    entryUrl: value("url") || null,
    // Safety: a real account is at stake, so the ceiling is 2 regardless of input.
    max: int("max", 1, 1, 2),
    scanLimit: int("scan-limit", 10, 1, 50),
    comment: value("comment") || "这个看着好有食欲！请问是在哪家店呀？😋",
    image: value("image") || null,
    loginTimeoutMs: int("login-timeout", 180_000, 10_000, 300_000),
    requireActive: flag("require-active"),
    reportPath: resolvePath(value("report") || ".tmp-debug/live-e2e-report.json"),
    debugDir: resolvePath(value("debug-dir") || ".tmp-debug"),
  };
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

type ProbeStatus = "PASS" | "FAIL" | "SKIP";

interface Probe {
  id: string;
  iteration: number;
  name: string;
  status: ProbeStatus;
  detail: string;
  raw: unknown;
  at: string;
}

const probes: Probe[] = [];
const artifacts: { screenshots: string[]; domDumps: string[] } = { screenshots: [], domDumps: [] };
const startedAt = new Date();
let iteration = 1;

function stamp(): string {
  return new Date().toISOString();
}

function line(text: string): void {
  process.stdout.write(`${text}\n`);
}

function probeId(base: string): string {
  return iteration > 1 ? `${base}#${iteration}` : base;
}

function record(base: string, name: string, status: ProbeStatus, detail: string, raw: unknown): Probe {
  const probe: Probe = { id: probeId(base), iteration, name, status, detail, raw, at: stamp() };
  probes.push(probe);
  line(`\n[${status}] ${probe.id} — ${name}`);
  line(`       ${detail}`);
  if (raw !== undefined && raw !== null) {
    for (const entry of JSON.stringify(raw, null, 2).split("\n")) line(`       ${entry}`);
  }
  return probe;
}

/** One main-world read; Patchright evaluates in an isolated world by default. */
async function mainWorld<T>(page: Page, fn: () => T): Promise<T | null> {
  try {
    return await page.evaluate(fn, undefined, undefined, false);
  } catch {
    return null;
  }
}

/** Per-candidate selector report: what matched, what did not. */
async function selectorReport(
  page: Page,
  specs: readonly string[],
): Promise<{ css: string; count: number; visible: boolean }[]> {
  const out: { css: string; count: number; visible: boolean }[] = [];
  for (const css of specs) {
    const locator = page.locator(css).first();
    let count = 0;
    try {
      count = await page.locator(css).count();
    } catch {
      count = -1;
    }
    const visible = count > 0 ? await locator.isVisible().catch(() => false) : false;
    out.push({ css, count, visible });
  }
  return out;
}

async function saveScreenshot(page: Page, dir: string, name: string): Promise<string> {
  const path = join(dir, `${name}.png`);
  await page.screenshot({ path, fullPage: false }).catch(() => undefined);
  artifacts.screenshots.push(path);
  return path;
}

async function saveDomSnippet(page: Page, dir: string, name: string): Promise<string> {
  const path = join(dir, `${name}.html`);
  const html = await page
    .evaluate((selector) => {
      const panel = document.querySelector(selector);
      const target = panel instanceof HTMLElement ? panel : document.body;
      return target?.outerHTML ?? "";
    }, SELECTORS.commentPanel)
    .catch(() => "");
  writeFileSync(path, html, "utf8");
  artifacts.domDumps.push(path);
  return path;
}

// ---------------------------------------------------------------------------
// Activity: the same thresholds `engine/activity.ts` applies in the host
// ---------------------------------------------------------------------------

interface ActivityVerdict {
  active: boolean;
  detail: string;
  sample: number[];
  recent: number;
  windowHours: number;
  need: number;
}

const RICH_SIGNAL_THRESHOLD = 5;
const RICH_SAMPLE = 5;

function checkActivity(times: number[], total: number, nowSecs: number): ActivityVerdict {
  const signals = times.filter((t) => t > 0);
  const count = total > 0 ? total : signals.length;
  const inWindow = (values: number[], hours: number): number =>
    values.filter((t) => {
      const age = nowSecs - t;
      return age >= 0 && age <= hours * 3600;
    }).length;

  if (count >= RICH_SIGNAL_THRESHOLD) {
    const sample = signals.slice(0, RICH_SAMPLE);
    const recent = inWindow(sample, 48);
    return {
      active: recent >= 2,
      detail: `前5条中有${recent}条在2天内（需≥2）`,
      sample,
      recent,
      windowHours: 48,
      need: 2,
    };
  }
  const recent = inWindow(signals, 24);
  return {
    active: recent >= 1,
    detail: `共${count}条，有${recent}条在1天内（需≥1）`,
    sample: signals,
    recent,
    windowHours: 24,
    need: 1,
  };
}

// ---------------------------------------------------------------------------
// Video resolution
// ---------------------------------------------------------------------------

interface ResolvedVideo {
  vid: string;
  desc: string;
  author: string;
  tags: string[];
  source: "feed-cache" | "inline" | "dom";
}

function vidFromUrl(url: string): string | null {
  const match = /\/video\/(\d+)/.exec(url);
  return match?.[1] ?? null;
}

async function waitForFeedEntry(interceptor: Interceptor, vid: string, budgetMs: number): Promise<ResolvedVideo | null> {
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    const hit = interceptor.feed.get(vid);
    if (hit) return { vid, desc: hit.desc, author: hit.author, tags: hit.tags, source: "feed-cache" };
    await Bun.sleep(100);
  }
  return null;
}

async function panelOpen(page: Page): Promise<boolean> {
  return (
    (await page
      .evaluate((selector) => {
        const panel = document.querySelector(selector);
        return panel instanceof HTMLElement && panel.clientWidth > 0;
      }, SELECTORS.commentPanel)
      .catch(() => false)) === true
  );
}

/** Move to the next feed video and wait until a different one is active. */
async function advance(page: Page, previousVid: string, humanizer: Humanizer): Promise<boolean> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.()).catch(() => undefined);
  await page.keyboard.press("ArrowDown").catch(() => undefined);
  const changed = await page
    .waitForFunction(
      (previous) => {
        const nodes = Array.from(document.querySelectorAll('[data-e2e="feed-active-video"]'));
        return nodes.some(
          (n) =>
            (n as HTMLElement).offsetParent !== null &&
            (n.getAttribute("data-e2e-vid") ?? "") !== previous &&
            (n.getAttribute("data-e2e-vid") ?? "").length > 0,
        );
      },
      previousVid,
      { timeout: 8_000 },
    )
    .then(() => true)
    .catch(() => false);
  await humanizer.pause(800, 1_600);
  return changed;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

interface SessionState {
  options: Options;
  session: BrowserSession;
  page: Page;
  interceptor: Interceptor;
  humanizer: Humanizer;
  inline: Map<string, { desc: string; author: string; tags: string[] }>;
  mirror: { kind: string; message: string; at: string }[];
  emit: (kind: string, message: string) => void;
  confirmed: number;
}

interface AttemptResult {
  /** A publish was confirmed by `status_code === 0`. */
  published: boolean;
  /** Stop the whole run (gate failure, fatal error, or the cap was reached). */
  stop: boolean;
  reason: string | null;
}

/** Probe 2: resolve the active video from the feed cache, inline payload or DOM. */
async function resolveVideo(state: SessionState, probe: boolean): Promise<ResolvedVideo | null> {
  const { page, interceptor, options } = state;
  const targetVid = options.videoUrl ? vidFromUrl(options.videoUrl) : null;
  const scanTrace: unknown[] = [];

  for (let attempt = 0; attempt < options.scanLimit; attempt += 1) {
    const active = await readActiveVideo(page);
    const vid = targetVid ?? active?.vid ?? null;
    if (!vid) {
      scanTrace.push({ attempt, note: "no active video" });
      await Bun.sleep(1_000);
      continue;
    }

    const fromFeed = await waitForFeedEntry(interceptor, vid, 2_500);
    if (fromFeed) {
      if (probe) {
        record("probe-2", "tab/feed 拦截 / 首屏兜底", "PASS", "元信息来自 tab/feed 拦截", {
          source: fromFeed.source,
          feedCacheSize: interceptor.feed.size,
          video: fromFeed,
        });
      }
      return fromFeed;
    }

    const fromInline = state.inline.get(vid);
    if (fromInline) {
      const resolved: ResolvedVideo = { vid, ...fromInline, source: "inline" };
      if (probe) {
        record("probe-2", "tab/feed 拦截 / 首屏兜底", "PASS", "元信息来自 __RENDER_DATA__ 兜底", {
          source: resolved.source,
          feedCacheSize: interceptor.feed.size,
          video: resolved,
        });
      }
      return resolved;
    }

    const root: Locator = active?.element ?? page.locator("body").first();
    const dom = await readVideoDomMeta(page, root);
    scanTrace.push({ attempt, vid, feedCached: interceptor.feed.size, dom });
    if (dom.desc.length > 0 || dom.author.length > 0) {
      const resolved: ResolvedVideo = { vid, desc: dom.desc, author: dom.author, tags: dom.tags, source: "dom" };
      if (probe) {
        record("probe-2", "tab/feed 拦截 / 首屏兜底", "PASS", "元信息来自 DOM 兜底（无标签/类型）", {
          source: resolved.source,
          feedCacheSize: interceptor.feed.size,
          video: resolved,
        });
      }
      return resolved;
    }

    if (targetVid) break;
    if (!(await advance(page, vid, state.humanizer))) break;
  }

  if (probe) {
    record(
      "probe-2",
      "tab/feed 拦截 / 首屏兜底",
      "FAIL",
      "既未抓到 tab/feed，也未从 __RENDER_DATA__ / DOM 取得元信息",
      {
        feedCacheSize: interceptor.feed.size,
        inlineSources: [...state.inline.keys()].length,
        scanTrace,
      },
    );
  }
  return null;
}

/** Probes 3–6 for one video. */
async function attempt(state: SessionState): Promise<AttemptResult> {
  const { page, interceptor, humanizer, options } = state;
  const video = await resolveVideo(state, iteration === 1);
  if (!video) return { published: false, stop: true, reason: "未能识别当前视频" };

  line(`\n目标视频: ${video.vid} | 作者 ${video.author || "?"} | 描述 ${video.desc || "?"}`);
  if (video.tags.length > 0) line(`标签: ${video.tags.join(" / ")}`);

  // --- keyword gate -----------------------------------------------------
  if (options.keyword && !options.videoUrl) {
    const haystack = `${video.desc} ${video.author} ${video.tags.join(" ")}`.toLowerCase();
    const hit = haystack.includes(options.keyword.toLowerCase());
    record(
      "gate",
      `测试关键词「${options.keyword}」`,
      hit ? "PASS" : "FAIL",
      hit ? "当前视频命中关键词，进入完整发评流程" : "未命中关键词，为避免误触不执行发评",
      { keyword: options.keyword, desc: video.desc, author: video.author, tags: video.tags },
    );
    if (!hit) return { published: false, stop: true, reason: "未命中测试关键词" };
  }

  // --- probe 3: comment/list + activity ---------------------------------
  const commentWaiter = interceptor.arm(NETWORK.comments, { timeoutMs: TIMING.commentListMs });
  const wasOpen = await panelOpen(page);
  await openPanel(page);
  let commentBody: unknown = null;
  let commentError: string | null = null;
  try {
    commentBody = await commentWaiter.armed;
  } catch (cause) {
    commentError = (cause as Error).message;
  } finally {
    commentWaiter.dispose();
  }

  const times = extractCommentTimes(commentBody);
  const total = extractCommentTotal(commentBody) ?? times.length;
  const verdict = checkActivity(times, total, Math.floor(Date.now() / 1000));
  const nowOpen = await panelOpen(page);

  record(
    "probe-3",
    "comment/list 捕获与活跃度",
    times.length > 0 ? "PASS" : "FAIL",
    times.length > 0
      ? `捕获 ${times.length} 条时间戳（total=${total}），${verdict.detail}`
      : `未捕获到评论数据：${commentError ?? "响应体无 comments"}`,
    {
      panelWasOpen: wasOpen,
      panelOpenNow: nowOpen,
      commentError,
      total,
      timestamps: times.slice(0, 10),
      verdict,
      rawSample: commentBody === null ? null : JSON.stringify(commentBody).slice(0, 1_500),
    },
  );
  if (times.length === 0) {
    await saveDomSnippet(page, options.debugDir, `probe3-iter${iteration}`);
    await saveScreenshot(page, options.debugDir, `probe3-iter${iteration}`);
    return { published: false, stop: true, reason: "评论数据未捕获" };
  }
  if (options.requireActive && !verdict.active) {
    record("probe-3-gate", "活跃度门槛", "FAIL", `按 --require-active 要求，${verdict.detail} 未达标`, verdict);
    return { published: false, stop: true, reason: "活跃度未达标" };
  }

  // --- probe 4: composer focus / clear / humanized typing ---------------
  const composer = await focusComposer(page);
  const activeElement = await mainWorld(page, () => {
    const el = document.activeElement as HTMLElement | null;
    return {
      tag: el?.tagName ?? null,
      contentEditable: el?.isContentEditable ?? false,
      ariaLabel: el?.getAttribute("aria-label") ?? null,
    };
  });
  await Bun.sleep(TIMING.afterInputClickMs);

  const readComposer = async (): Promise<string> =>
    (await mainWorld(page, () => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "INPUT")) {
        return (el as HTMLTextAreaElement).value ?? el.textContent ?? "";
      }
      const editor = document.querySelector(
        '.comment-input-inner-container [contenteditable="true"], .comment-input-inner-container textarea',
      );
      if (editor instanceof HTMLTextAreaElement) return editor.value;
      return editor?.textContent ?? "";
    })) ?? "";

  const beforeClear = await readComposer();
  await page.keyboard.press("ControlOrMeta+A").catch(() => undefined);
  await page.keyboard.press("Backspace").catch(() => undefined);
  const afterClear = await readComposer();

  const typeStarted = Date.now();
  await humanizer.typeKeystrokes(page, options.comment, {
    minDelayMs: TIMING.typeMinMs,
    maxDelayMs: TIMING.typeMaxMs,
    pauseChance: TIMING.typePauseChance,
    minPauseMs: TIMING.typePauseMinMs,
    maxPauseMs: TIMING.typePauseMaxMs,
  });
  const typeMs = Date.now() - typeStarted;
  const afterType = await readComposer();
  const typedOk = afterType.replace(/\s+/g, "").includes(options.comment.replace(/\s+/g, ""));

  record(
    "probe-4",
    "输入框聚焦 / 清空 / 逐字拟人化输入",
    composer !== null && typedOk ? "PASS" : "FAIL",
    composer === null
      ? "未定位到评论输入框容器"
      : typedOk
        ? `输入成功，${options.comment.length} 字耗时 ${typeMs}ms`
        : `输入内容不一致：期望「${options.comment}」，实际「${afterType}」`,
    {
      composerResolved: composer !== null,
      activeElement,
      beforeClear,
      afterClear,
      afterType,
      expected: options.comment,
      chars: options.comment.length,
      typeMs,
      perCharMs: Math.round(typeMs / Math.max(1, options.comment.length)),
      candidates: {
        container: await selectorReport(page, SELECTORS.commentInput),
        editor: await selectorReport(page, SELECTORS.commentEditor),
      },
    },
  );
  if (composer === null || !typedOk) {
    await saveDomSnippet(page, options.debugDir, `probe4-iter${iteration}`);
    await saveScreenshot(page, options.debugDir, `probe4-iter${iteration}`);
    return { published: false, stop: true, reason: "评论输入失败" };
  }
  await humanizer.pause(TIMING.afterTypeMinMs, TIMING.afterTypeMaxMs);

  // --- probe 5: image upload (optional) ---------------------------------
  if (options.image) {
    const imagePath = resolveImagePath(options.image);
    const triggerCandidates = await selectorReport(page, SELECTORS.imageTrigger);
    const inputCandidates = await selectorReport(page, SELECTORS.imageInput);
    const previewSelectors = [
      '.comment-input-inner-container img[src^="blob:"]',
      ".commentInput-right-ct img",
      '[class*="commentInput"] img',
      '[class*="preview"] img',
      '[class*="upload"] img',
    ];
    const previewBefore = await selectorReport(page, previewSelectors);

    let uploadError: string | null = null;
    let via: string | null = null;
    try {
      const result = await uploadImage(page, imagePath);
      via = result.via;
    } catch (cause) {
      uploadError = (cause as Error).message;
    }
    await Bun.sleep(TIMING.uploadPreviewMs);

    const previewAfter = await selectorReport(page, previewSelectors);
    const totalOf = (rows: { count: number }[]): number => rows.reduce((sum, row) => sum + Math.max(0, row.count), 0);
    const before = totalOf(previewBefore);
    const after = totalOf(previewAfter);
    const previewOk = uploadError === null && after > before;

    record(
      "probe-5",
      "图片上传与预览",
      previewOk ? "PASS" : "FAIL",
      uploadError
        ? `上传失败：${uploadError}`
        : previewOk
          ? `已通过 ${via} 上传，预览图 ${before} → ${after}`
          : `上传未报错但未检测到预览（preview ${before} → ${after}）`,
      { imagePath, via, uploadError, previewBefore: before, previewAfter: after, previewSelectors: previewAfter, triggerCandidates, inputCandidates },
    );

    if (!previewOk) {
      const domPath = await saveDomSnippet(page, options.debugDir, `probe5-iter${iteration}`);
      const shotPath = await saveScreenshot(page, options.debugDir, `probe5-iter${iteration}`);
      line(`       已保存诊断：${domPath} / ${shotPath}`);
      // An upload failure must cancel the comment, exactly like production.
      return { published: false, stop: true, reason: "图片上传未成功，已按产品逻辑取消本次评论" };
    }
  } else {
    record("probe-5", "图片上传与预览", "SKIP", "未指定 --image，跳过", null);
  }

  // --- probe 7a: verification hook, armed before submitting -------------
  const verifyHook = { armed: true, appeared: false, error: null as string | null };
  const verifyWatcher = page
    .waitForSelector(SELECTORS.verifyPanel[0]!, { state: "attached", timeout: 20_000 })
    .then(() => {
      verifyHook.appeared = true;
    })
    .catch((cause: unknown) => {
      const message = (cause as Error).message;
      if (!/timeout/i.test(message)) verifyHook.error = message;
    });

  // --- probe 6: publish response ----------------------------------------
  await humanizer.pause(TIMING.beforeSubmitMinMs, TIMING.beforeSubmitMaxMs);
  let httpStatus: number | null = null;
  const publishWaiter = interceptor.arm(NETWORK.publish, {
    timeoutMs: TIMING.publishMs,
    onStatus: (status) => {
      httpStatus = status;
    },
  });
  state.emit("attempt", "submitting comment");
  let publishBody: unknown = null;
  let publishError: string | null = null;
  const submitStarted = Date.now();
  await page.keyboard.press("Enter");
  try {
    publishBody = await publishWaiter.armed;
  } catch (cause) {
    publishError = (cause as Error).message;
  } finally {
    publishWaiter.dispose();
  }
  const submitMs = Date.now() - submitStarted;
  const statusCode =
    publishBody !== null && typeof publishBody === "object" && "status_code" in publishBody
      ? (publishBody as { status_code: unknown }).status_code
      : null;
  const published = statusCode === 0;

  record(
    "probe-6",
    "comment/publish 响应与 status_code",
    published ? "PASS" : "FAIL",
    publishError
      ? `未捕获发布响应：${publishError}`
      : published
        ? `status_code === 0，评论确认发布（HTTP ${httpStatus ?? "?"}）`
        : `status_code = ${JSON.stringify(statusCode)}，按规则判定失败（HTTP ${httpStatus ?? "?"}）`,
    { httpStatus, submitMs, statusCode, published, publishError, response: publishBody },
  );
  state.emit(published ? "confirmed" : "failed", published ? "comment published" : `status_code=${String(statusCode)}`);
  if (!published) await saveScreenshot(page, options.debugDir, `probe6-iter${iteration}`);

  await verifyWatcher;
  record(
    "probe-7a",
    "验证码弹窗检测钩子",
    verifyHook.error === null ? "PASS" : "FAIL",
    verifyHook.error !== null
      ? `钩子异常：${verifyHook.error}`
      : verifyHook.appeared
        ? "提交后出现 .second-verify-panel，钩子已捕获（请人工确认该面板是否已处理）"
        : "钩子就绪，本次未触发验证码",
    verifyHook,
  );

  if (published) state.confirmed += 1;
  // A rejected publish ends the acceptance run: scrolling on to other videos
  // after a failure is exactly the "keep hammering" behaviour this script is
  // meant to rule out.
  return {
    published,
    stop: !published,
    reason: published ? null : `status_code=${JSON.stringify(statusCode)}`,
  };
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  mkdirSync(options.debugDir, { recursive: true });
  mkdirSync(dirname(options.reportPath), { recursive: true });

  line("=== 抖音实盘验收 (live-e2e-verify) ===");
  line(`Chrome      : ${options.chrome}`);
  line(`Profile     : ${options.userDataDir}`);
  line(`模式        : ${options.videoUrl ? `指定视频 ${options.videoUrl}` : `关键词「${options.keyword ?? "(未设置)"}」`}`);
  line(`发布上限    : ${options.max}`);
  line(`评论文案    : ${options.comment}`);
  line(`图片        : ${options.image ?? "(不传图)"}`);

  const humanizer = new Humanizer();
  const interceptor = new Interceptor();
  const mirror: { kind: string; message: string; at: string }[] = [];
  const emit = (kind: string, message: string): void => {
    mirror.push({ kind, message, at: stamp() });
    line(`   · ${kind}: ${message}`);
  };

  const launchStarted = Date.now();
  const outcome = await launch({
    executablePath: options.chrome,
    headless: false,
    userDataDir: options.userDataDir,
    args: ["--no-first-run"],
    viewport: { width: 1440, height: 900 },
    timeoutMs: 60_000,
    startUrl: options.entryUrl ?? options.videoUrl ?? DOUYIN_HOME,
  });
  const session = outcome.session;
  const page = session.page;
  interceptor.attach(page);

  const loginInfo: Record<string, unknown> = { launchMs: Date.now() - launchStarted, reused: false, waitedMs: 0 };
  let exitCode = 0;

  const state: SessionState = {
    options,
    session,
    page,
    interceptor,
    humanizer,
    inline: new Map(),
    mirror,
    emit,
    confirmed: 0,
  };

  try {
    // --- login ----------------------------------------------------------
    // `localStorage.HasUserLogin` only exists on douyin.com; a harness dry run
    // against another origin is reported as SKIP rather than blocking forever.
    const entryUrl = options.entryUrl ?? options.videoUrl ?? DOUYIN_HOME;
    const isDouyin = (() => {
      try {
        return new URL(entryUrl).hostname.endsWith("douyin.com");
      } catch {
        return false;
      }
    })();
    if (!isDouyin) {
      loginInfo.skipped = true;
      loginInfo.loggedIn = null;
      line(`\n登录态: 入口 ${entryUrl} 非抖音域名，跳过 HasUserLogin 检查`);
      record("login", "登录态", "SKIP", "入口非抖音域名，未检查 HasUserLogin", loginInfo);
    }

    let loggedIn = isDouyin ? await hasUserLoginFlag(session) : true;
    if (isDouyin && !loggedIn) {
      line("\n>>> 请在浏览器中手动扫码登录（最长等待 180 秒）");
      const loginStarted = Date.now();
      const deadline = loginStarted + options.loginTimeoutMs;
      while (Date.now() < deadline) {
        if (await hasUserLoginFlag(session)) {
          loggedIn = true;
          break;
        }
        await Bun.sleep(TIMING.loginPollMs);
      }
      loginInfo.waitedMs = Date.now() - loginStarted;
    } else {
      loginInfo.reused = true;
    }
    if (isDouyin) {
      loginInfo.loggedIn = loggedIn;
      loginInfo.stateLocation = "profile dir (never exported)";
      line(
        `\n登录态: ${loggedIn ? (loginInfo.reused ? "复用 Profile 中已保存的登录" : "刚刚完成扫码登录") : "未登录"}`,
      );
    }
    if (!loggedIn) {
      record("login", "登录态", "FAIL", `localStorage.HasUserLogin 在 ${options.loginTimeoutMs}ms 内未变为 "1"`, loginInfo);
      throw new Error("未完成登录，终止验收");
    }

    // A captcha interstitial can precede the feed even with a valid session.
    if (await captchaPageVisible(page)) {
      line("\n>>> 检测到验证码中间页，请在浏览器中完成验证（最长 180 秒）");
      const until = Date.now() + 180_000;
      while (Date.now() < until && (await captchaPageVisible(page))) await Bun.sleep(TIMING.verifyPollMs);
      if (await captchaPageVisible(page)) {
        record("preflight", "验证码中间页", "FAIL", "验证码在 180s 内未清除", null);
        throw new Error("验证码未清除");
      }
      line("验证码已清除，等待推荐流加载…");
      await page
        .waitForSelector(SELECTORS.activeVideo[0]!, { state: "attached", timeout: 30_000 })
        .catch(() => undefined);
      if (options.videoUrl) {
        await page.goto(options.videoUrl, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => undefined);
      }
    }

    // --- probe 1: navigator.webdriver -----------------------------------
    const webdriver = await mainWorld(page, () => navigator.webdriver);
    const webdriverOk = webdriver === false || webdriver === undefined;
    record(
      "probe-1",
      "navigator.webdriver 伪装",
      webdriverOk ? "PASS" : "FAIL",
      webdriver === null
        ? "无法读取 navigator.webdriver（evaluate 失败）"
        : webdriverOk
          ? `navigator.webdriver = ${String(webdriver)}（正常浏览器取值）`
          : `navigator.webdriver = ${String(webdriver)}，自动化特征暴露`,
      {
        webdriver: webdriver === undefined ? "undefined" : webdriver,
        title: await page.title().catch(() => ""),
        url: page.url(),
      },
    );

    // Index the server-rendered first screen once: those videos never travel
    // through `tab/feed`.
    const inlinePayloads = await readInlineData(page).catch(() => []);
    for (const aweme of awemesFromInline(inlinePayloads)) {
      if (!state.inline.has(aweme.awemeId)) {
        state.inline.set(aweme.awemeId, { desc: aweme.desc, author: aweme.author, tags: aweme.tags });
      }
    }
    line(`\n首屏内联数据：${inlinePayloads.length} 段，索引视频 ${state.inline.size} 条`);

    // --- attempts -------------------------------------------------------
    while (state.confirmed < options.max) {
      if (iteration > 1) line(`\n--- 第 ${iteration} 轮 ---`);
      const result = await attempt(state);
      if (result.stop) break;
      if (state.confirmed >= options.max) break;
      if (options.videoUrl) break; // a single explicit video is attempted once

      const active = await readActiveVideo(page);
      const previous = active?.vid ?? "";
      if (!(await advance(page, previous, humanizer))) {
        record("feed", "翻页", "FAIL", "按 ArrowDown 后未出现新的视频", { previous });
        break;
      }
      iteration += 1;
    }
  } catch (cause) {
    line(`\n运行中止：${(cause as Error).message}`);
    if (exitCode === 0) exitCode = 1;
  } finally {
    // --- probe 7b: teardown --------------------------------------------
    const teardownStarted = Date.now();
    await close(session, true).catch(() => undefined);
    const lingering = await findLingeringChrome(options.userDataDir);
    record(
      "probe-7b",
      "浏览器进程干净销毁",
      lingering.length === 0 ? "PASS" : "FAIL",
      lingering.length === 0
        ? `上下文已关闭，无残留进程（${Date.now() - teardownStarted}ms）`
        : `仍有 ${lingering.length} 个进程持有该 profile`,
      { lingering: lingering.slice(0, 5), closeMs: Date.now() - teardownStarted },
    );
    if (lingering.length > 0) exitCode = 1;
    interceptor.dispose();
  }

  const finishedAt = new Date();
  const report = {
    meta: {
      tool: "live-e2e-verify",
      chain: "in-process sidecar modules (browser/interceptor/dom/humanize/workflow)",
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      platform: `${process.platform}/${process.arch}`,
      browserVersion: outcome.browserVersion,
      profileDir: options.userDataDir,
      mode: options.videoUrl ? "video-url" : "keyword",
      entryUrl: options.entryUrl,
      videoUrl: options.videoUrl,
      keyword: options.keyword,
      maxCount: options.max,
      commentText: options.comment,
      image: options.image,
      iterations: iteration,
      confirmed: state.confirmed,
    },
    login: loginInfo,
    probes,
    events: mirror,
    artifacts,
    summary: {
      passed: probes.filter((p) => p.status === "PASS").length,
      failed: probes.filter((p) => p.status === "FAIL").length,
      skipped: probes.filter((p) => p.status === "SKIP").length,
      ok: probes.every((p) => p.status !== "FAIL"),
    },
  };
  writeFileSync(options.reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  line("\n=== 结果 ===");
  for (const probe of probes) {
    line(`  ${probe.status.padEnd(4)} ${probe.id.padEnd(12)} ${probe.name}`);
  }
  line(`\n诊断报告：${options.reportPath}`);
  if (artifacts.screenshots.length + artifacts.domDumps.length > 0) {
    line(`诊断产物：${[...artifacts.screenshots, ...artifacts.domDumps].join(", ")}`);
  }
  const ok = report.summary.ok && exitCode === 0;
  line(ok ? "LIVE E2E PASS" : "LIVE E2E FAIL");
  return ok ? 0 : 1;
}

/**
 * Chrome processes still holding the profile.
 *
 * The match must be a real browser process: the harness's own command line also
 * contains `--user-data-dir <profile>`, so filtering on the path alone would
 * always report a leak. We require the executable name to be a Chrome/Chromium
 * binary and skip our own pid and its parent shell.
 */
async function findLingeringChrome(userDataDir: string): Promise<string[]> {
  // Give the driver a moment to reap the child after `context.close()`.
  await Bun.sleep(600);
  const isBrowser = (comm: string): boolean => /chrome|chromium/i.test(comm);
  const skipPids = new Set([process.pid, process.ppid]);

  if (process.platform === "linux") {
    const found: string[] = [];
    let entries: string[] = [];
    try {
      entries = readdirSync("/proc");
    } catch {
      return found;
    }
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number.parseInt(entry, 10);
      if (skipPids.has(pid)) continue;
      try {
        const comm = readFileSync(`/proc/${entry}/comm`, "utf8").trim();
        if (!isBrowser(comm)) continue;
        const cmdline = readFileSync(`/proc/${entry}/cmdline`, "utf8").split("\0").join(" ");
        if (cmdline.includes(userDataDir)) found.push(`${entry} (${comm}): ${cmdline.slice(0, 160)}`);
      } catch {
        // Process exited between listing and reading.
      }
    }
    return found;
  }

  try {
    const result = Bun.spawnSync(["ps", "-A", "-o", "pid=,comm=,command="]);
    if (result.exitCode !== 0) return [];
    return result.stdout
      .toString()
      .split("\n")
      .map((row) => row.trim())
      .filter((row) => {
        if (row.length === 0) return false;
        const [pidText, comm] = row.split(/\s+/, 2);
        if (skipPids.has(Number.parseInt(pidText ?? "", 10))) return false;
        return isBrowser(comm ?? "") && row.includes(userDataDir);
      })
      .map((row) => row.slice(0, 200));
  } catch {
    return [];
  }
}

const code = await main().catch((cause: unknown) => {
  line(`致命错误：${(cause as Error).stack ?? String(cause)}`);
  return 1;
});
process.exit(code);
