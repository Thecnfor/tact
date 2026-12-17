/**
 * The Douyin feed engine: walk the recommendation feed, filter videos, judge
 * activity, type a comment, verify the publish response, page on.
 *
 * Decision ownership stays split with the host:
 *  - the host decides `run`/`skip` (`host.classify`), the activity verdict
 *    (`host.activity`) and when to stop (`host.shouldContinue`), so thresholds,
 *    the rule tree and the circuit breaker live in the host only;
 *  - this module owns DOM and network observation, and nothing else.
 *
 * Success is decided exclusively by the publish response's `status_code === 0`.
 * A timeout, a non-zero status or a missing field is a failure carrying a
 * `skipReason`; the reference implementation's "no captcha ⇒ success" bug is
 * deliberately not reproduced.
 *
 * Progress events use the protocol's existing `EventKind` vocabulary. Each
 * payload carries `stage`, the reference specification's own name, so the
 * mapping in §3.14 stays visible in the log:
 *
 *   ready → ready            loaded → loaded          processing → processing
 *   info-miss → item-miss    skip-nonstandard         skip-blocked   fast-skip
 *   watch → dwell            open-comment → open-panel activity       browse
 *   try-comment → attempt    comment-success → confirmed
 *   comment-fail → failed    inactive
 *   verify-dialog → challenge    verify-success → challenge-cleared
 *   verify-timeout → challenge-timeout   verify-error → challenge-error
 *   completed → completed
 */

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "patchright";
import {
  captchaPageVisible,
  closePanel,
  codedError,
  focusComposer,
  openPanel,
  readActiveVideo,
  readVideoDomMeta,
  resolve,
  verifyPanelVisible,
  waitVerifyGone,
} from "./dom.ts";
import type { AwemeInfo } from "./interceptor.ts";
import {
  Interceptor,
  awemesFromInline,
  extractCommentTimes,
  extractCommentTotal,
  isPublishSuccess,
  publishFailureDetail,
  readInlineData,
} from "./interceptor.ts";
import { DOUYIN_ORIGIN, NETWORK, SELECTORS, TIMING } from "./douyin.ts";
import type { Humanizer } from "./humanize.ts";
import { defaultHumanizer } from "./humanize.ts";
import type {
  Classification,
  ContinueDecision,
  EventKind,
  Item,
  JobCounts,
  Outcome,
  RunContext,
  RunLimits,
  WorkflowSummary,
} from "./protocol.ts";

export interface WorkflowHost {
  /** Sidecar → host RPC (`host.classify` / `host.record` / `host.activity` / …). */
  call<T>(method: string, params: unknown, timeoutMs?: number): Promise<T>;
  /** Sidecar → host notification `event`. */
  emit(kind: EventKind, message: string, payload?: unknown): void;
}

export interface WorkflowCtx {
  jobId: string;
  url: string;
  limits: RunLimits;
  context?: RunContext;
  page: Page;
  interceptor: Interceptor;
  host: WorkflowHost;
  humanizer?: Humanizer;
  /** Cancellation latch shared with `workflow.cancel`. */
  isCancelled(): boolean;
}

const MAX_CONSECUTIVE_MISSES = 5;
const MAX_CONSECUTIVE_FAILURES = 5;
/** How many failed page advances before the feed is declared stuck. */
const MAX_STALLED_ADVANCES = 5;

function emptyCounts(): JobCounts {
  return { attempted: 0, confirmed: 0, failed: 0, skipped: 0, untracked: 0 };
}

function toItem(aweme: AwemeInfo): Item {
  return {
    key: aweme.awemeId,
    title: aweme.desc,
    author: aweme.author,
    tags: aweme.tags,
    url: aweme.shareUrl,
    itemType: aweme.awemeType,
    signalTimestamps: [],
    totalSignals: 0,
  };
}

interface ActiveResolution {
  vid: string;
  /** Null when neither the feed cache, the inline payload nor the DOM had it. */
  aweme: AwemeInfo | null;
}

/**
 * Give the feed XHR a short grace window before falling back to the DOM: the
 * cache carries tags and the real `aweme_type`, the DOM carries neither. This
 * only waits when the id is still unknown, so a hit costs nothing.
 */
async function awaitFeedEntry(interceptor: Interceptor, vid: string, budgetMs: number): Promise<AwemeInfo | null> {
  const deadline = Date.now() + budgetMs;
  while (Date.now() < deadline) {
    const hit = interceptor.feed.get(vid);
    if (hit) return hit;
    await new Promise<void>((r) => setTimeout(r, 100));
  }
  return null;
}

/**
 * Resolve the active video's metadata: feed cache, then the server-rendered
 * payload (first screen), then the DOM. Returns null only when the active
 * element itself carries no id.
 */
async function resolveActiveVideo(
  page: Page,
  interceptor: Interceptor,
  inline: Map<string, AwemeInfo>,
): Promise<ActiveResolution | null> {
  const active = await readActiveVideo(page);
  if (!active) return null;

  const cached =
    interceptor.feed.get(active.vid) ?? (await awaitFeedEntry(interceptor, active.vid, 2_500)) ?? inline.get(active.vid) ?? null;
  if (cached) return { vid: active.vid, aweme: cached };

  const dom = await readVideoDomMeta(page, active.element);
  if (dom.author.length === 0 && dom.desc.length === 0 && dom.tags.length === 0) {
    return { vid: active.vid, aweme: null };
  }
  return {
    vid: active.vid,
    aweme: {
      awemeId: active.vid,
      awemeType: 0,
      desc: dom.desc,
      author: dom.author,
      tags: dom.tags,
      shareUrl: `${DOUYIN_ORIGIN}/video/${active.vid}`,
    },
  };
}

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp"];

/**
 * Resolve a configured attachment to one concrete image. A file is used as-is;
 * a folder yields a random image from it (the reference implementation's
 * `commentImageType: "folder"` mode).
 */
export function resolveImagePath(configuredPath: string, random: () => number = Math.random): string {
  let isDirectory = false;
  try {
    isDirectory = statSync(configuredPath).isDirectory();
  } catch {
    // Missing path: hand it to the upload step, which reports the failure.
    return configuredPath;
  }
  if (!isDirectory) return configuredPath;

  // Sorted so the choice is reproducible for a given seed, independent of the
  // filesystem's directory order.
  const candidates = readdirSync(configuredPath)
    .filter((name) => IMAGE_EXTENSIONS.includes(name.slice(name.lastIndexOf(".")).toLowerCase()))
    .sort();
  if (candidates.length === 0) {
    throw codedError("E_UPLOAD", `no image files in ${configuredPath}`);
  }
  const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
  return join(configuredPath, candidates[index]!);
}

export interface UploadOutcome {
  /** Which mechanism actually delivered the file. */
  via: "input" | "filechooser";
  path: string;
}

/**
 * Upload one image. A real file input is preferred; otherwise click the
 * semantic trigger and take the `filechooser` event it opens.
 *
 * Returns which path succeeded so a diagnostic caller can report it; the
 * workflow itself only cares that it did not throw.
 */
export async function uploadImage(page: Page, filePath: string): Promise<UploadOutcome> {
  const input = await resolve(page, SELECTORS.imageInput, { budgetMs: 1_000, visible: false });
  if (input) {
    try {
      await input.setInputFiles(filePath, { timeout: 10_000 });
      return { via: "input", path: filePath };
    } catch {
      // Transient input: fall through to the chooser path.
    }
  }

  const trigger = await resolve(page, SELECTORS.imageTrigger, { budgetMs: 2_000 });
  if (!trigger) throw codedError("E_UPLOAD", "no image input and no image trigger resolved");

  const chooser = page.waitForEvent("filechooser", { timeout: TIMING.uploadChooserMs });
  await trigger.click({ timeout: 5_000 });
  const fileChooser = await chooser;
  await fileChooser.setFiles(filePath);
  return { via: "filechooser", path: filePath };
}

type Emit = (kind: EventKind, message: string, payload?: unknown) => void;

export interface PublishResult {
  ok: boolean;
  reason: string | null;
  httpStatus: number | null;
}

/** Arm the publish listener, press `Enter`, and judge from `status_code` alone. */
async function publishOnce(
  interceptor: Interceptor,
  page: Page,
  onStatus: (status: number) => void,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const waiter = interceptor.arm(NETWORK.publish, {
    timeoutMs: TIMING.publishMs,
    onStatus,
  });
  try {
    await page.keyboard.press("Enter");
    const body = await waiter.armed;
    if (isPublishSuccess(body)) return { ok: true };
    return { ok: false, reason: publishFailureDetail(body) };
  } catch (cause) {
    const name = (cause as Error).name;
    const reason =
      name === "E_TIMEOUT"
        ? `no publish response within ${TIMING.publishMs}ms`
        : `publish failed: ${(cause as Error).message}`;
    return { ok: false, reason };
  } finally {
    waiter.dispose();
  }
}

/**
 * Submit and judge. A verification overlay hands control to the human for up to
 * 60 s; if it clears, the human's own retry is awaited and judged the same way.
 */
async function submitComment(ctx: WorkflowCtx, emit: Emit): Promise<PublishResult> {
  const { page, interceptor } = ctx;
  let httpStatus: number | null = null;
  const onStatus = (status: number): void => {
    httpStatus = status;
  };

  emit("attempt", "submitting comment", { stage: "try-comment" });
  const first = await publishOnce(interceptor, page, onStatus);
  if (first.ok) return { ok: true, reason: null, httpStatus };

  if (!(await verifyPanelVisible(page))) {
    return { ok: false, reason: first.reason, httpStatus };
  }

  emit("challenge", "verification panel detected; waiting for human handoff", {
    stage: "verify-dialog",
    handoffMs: TIMING.verifyMs,
    publishReason: first.reason,
  });
  let cleared: boolean;
  try {
    cleared = await waitVerifyGone(page, TIMING.verifyMs, TIMING.verifyPollMs);
  } catch (cause) {
    emit("challenge-error", `verification detection failed: ${(cause as Error).message}`, {
      stage: "verify-error",
    });
    throw cause;
  }
  if (!cleared) {
    emit("challenge-timeout", `verification panel still present after ${TIMING.verifyMs}ms`, {
      stage: "verify-timeout",
    });
    throw codedError("E_VERIFY_TIMEOUT", "verification handoff timed out");
  }
  emit("challenge-cleared", "verification panel cleared", { stage: "verify-success" });

  // The dialog stole focus; the composer must be re-activated before Enter.
  await focusComposer(page);

  const retry = await publishOnce(interceptor, page, onStatus);
  return { ok: retry.ok, reason: retry.ok ? null : retry.reason, httpStatus };
}

interface AttemptOutcome {
  outcome: Extract<Outcome, "confirmed" | "failed" | "skipped">;
  reason: string | null;
  detail: string | null;
  httpStatus: number | null;
  attemptMs: number;
  /** A verification handoff that could not be completed ends the job. */
  fatal?: boolean;
}

/**
 * Comment on the current video: open the panel, judge activity, browse, type,
 * upload, submit. The caller owns dwell and paging.
 */
async function commentOnVideo(
  ctx: WorkflowCtx,
  video: Item,
  classification: Classification,
  emit: Emit,
  seq: number,
): Promise<AttemptOutcome> {
  const { page, interceptor, host } = ctx;
  const humanizer = ctx.humanizer ?? defaultHumanizer;
  const started = Date.now();
  const finish = (
    outcome: AttemptOutcome["outcome"],
    reason: string | null,
    detail: string | null = null,
    httpStatus: number | null = null,
  ): AttemptOutcome => ({ outcome, reason, detail, httpStatus, attemptMs: Date.now() - started });

  // Arm the comment listener BEFORE pressing `x`.
  const commentWaiter = interceptor.arm(NETWORK.comments, { timeoutMs: TIMING.commentListMs });
  emit("open-panel", `opening comments for ${video.key}`, { key: video.key, stage: "open-comment" });
  await openPanel(page);
  try {
    const body = await commentWaiter.armed;
    const times = extractCommentTimes(body);
    const total = extractCommentTotal(body) ?? times.length;
    video.signalTimestamps = times;
    video.totalSignals = Math.max(total, times.length);

    const verdict = await host.call<{ active: boolean; detail: string } | null>(
      "host.activity",
      { jobId: ctx.jobId, seq, item: video },
      30_000,
    );
    if (verdict) {
      emit("activity", verdict.detail, { key: video.key, active: verdict.active });
      if (!verdict.active) {
        emit("inactive", verdict.detail, { key: video.key });
        return finish("skipped", "inactive", verdict.detail);
      }
    }
  } catch (cause) {
    // No comment payload: the gate cannot run. The host owns the policy, so a
    // disabled gate proceeds and an enabled one rejects the video.
    const detail = `comment list not captured: ${(cause as Error).message}`;
    const verdict = await host.call<{ active: boolean; detail: string } | null>(
      "host.activity",
      { jobId: ctx.jobId, seq, item: video },
      30_000,
    );
    if (verdict) {
      emit("activity", detail, { key: video.key, active: false });
      emit("inactive", detail, { key: video.key });
      return finish("skipped", "inactive", detail);
    }
  } finally {
    commentWaiter.dispose();
  }

  const browsed = await humanizer.pause(TIMING.browseMinMs, TIMING.browseMaxMs);
  emit("browse", `browsed comments for ${browsed}ms`, { key: video.key, ms: browsed, stage: "browse-comment" });

  const composer = await focusComposer(page);
  if (!composer) return finish("failed", "comment input unavailable");
  await new Promise<void>((r) => setTimeout(r, TIMING.afterInputClickMs));

  const text = classification.fixture ?? "";
  if (text.length > 0) {
    // A previous failed attempt can leave its draft behind; the comment must be
    // exactly the chosen fixture, so the composer is cleared first.
    await page.keyboard.press("ControlOrMeta+A").catch(() => undefined);
    await page.keyboard.press("Backspace").catch(() => undefined);
    await humanizer.typeKeystrokes(page, text, {
      minDelayMs: TIMING.typeMinMs,
      maxDelayMs: TIMING.typeMaxMs,
      pauseChance: TIMING.typePauseChance,
      minPauseMs: TIMING.typePauseMinMs,
      maxPauseMs: TIMING.typePauseMaxMs,
    });
  }
  await humanizer.pause(TIMING.afterTypeMinMs, TIMING.afterTypeMaxMs);

  if (classification.attachmentPath) {
    try {
      const imagePath = resolveImagePath(classification.attachmentPath, () => humanizer.rng());
      await uploadImage(page, imagePath);
      await new Promise<void>((r) => setTimeout(r, TIMING.uploadPreviewMs));
    } catch (cause) {
      // An upload failure cancels the comment rather than publishing text only.
      return finish("failed", `image upload failed: ${(cause as Error).message}`);
    }
  }

  await humanizer.pause(TIMING.beforeSubmitMinMs, TIMING.beforeSubmitMaxMs);
  try {
    const publish = await submitComment(ctx, emit);
    return publish.ok
      ? finish("confirmed", null, null, publish.httpStatus)
      : finish("failed", publish.reason, null, publish.httpStatus);
  } catch (cause) {
    const error = cause as Error;
    return {
      ...finish("failed", `verification handoff failed: ${error.message}`),
      fatal: error.name === "E_VERIFY_TIMEOUT" || error.name === "E_TIMEOUT",
    };
  }
}

/**
 * Close the comment panel (with the icon fallback), press `ArrowDown`, and wait
 * for the next active video. Returns false when none appeared in time.
 */
async function advanceFeed(page: Page, emit: Emit, previousVid: string): Promise<boolean> {
  const closed = await closePanel(page, () =>
    emit("log", "closed the comment panel via the comment icon", { stage: "close-fallback" }),
  );
  if (!closed) emit("failed", "comment panel stayed open after close attempts");

  await page.keyboard.press("ArrowDown").catch(() => undefined);
  try {
    await page.waitForFunction(
      (previous) => {
        const nodes = Array.from(document.querySelectorAll('[data-e2e="feed-active-video"]'));
        return nodes.some(
          (node) =>
            (node as HTMLElement).offsetParent !== null &&
            (node.getAttribute("data-e2e-vid") ?? "") !== previous &&
            (node.getAttribute("data-e2e-vid") ?? "").length > 0,
        );
      },
      previousVid,
      { timeout: TIMING.nextVideoMs },
    );
    return true;
  } catch {
    emit("log", "next video did not appear", { stage: "page-stalled" });
    return false;
  }
}

export async function runWorkflow(ctx: WorkflowCtx): Promise<WorkflowSummary> {
  const { jobId, page, limits, host } = ctx;
  const humanizer = ctx.humanizer ?? defaultHumanizer;
  const started = Date.now();
  const deadline = started + Math.max(0, limits.maxDurationMs);
  const counts = emptyCounts();
  let seq = 0;
  let stopReason: WorkflowSummary["stopReason"] = "completed";
  let consecutiveMisses = 0;
  let consecutiveFailures = 0;
  let stalledAdvances = 0;
  /**
   * Videos already handled this run. A page advance that does not land on a new
   * video would otherwise re-process — and re-comment on — the same one, which
   * is both a duplicate action and the loudest possible bot signal.
   */
  const handled = new Set<string>();

  const emit: Emit = (kind, message, payload) => {
    host.emit(kind, message, payload);
  };

  const finish = (): WorkflowSummary => {
    const durationMs = Math.max(0, Date.now() - started);
    emit("completed", `run finished: ${stopReason}`, { ...counts, stopReason, durationMs });
    return { jobId, ...counts, stopReason, durationMs };
  };

  // --- navigate -----------------------------------------------------------
  try {
    await page.goto(ctx.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    emit("loaded", `navigated to ${ctx.url}`, { url: page.url() });
  } catch (cause) {
    emit("failed", `navigation failed: ${(cause as Error).message}`);
    stopReason = "fatal";
    return finish();
  }

  ctx.interceptor.attach(page);

  // The first screen is server-rendered: index its payload before any XHR.
  const inline = new Map<string, AwemeInfo>();
  try {
    for (const aweme of awemesFromInline(await readInlineData(page))) {
      if (!inline.has(aweme.awemeId)) inline.set(aweme.awemeId, aweme);
    }
  } catch {
    // No inline payload: the feed cache and the DOM still cover later videos.
  }
  emit("ready", "feed listener attached", { inlineRecords: inline.size });

  // Either the feed hydrates or Douyin serves its captcha interstitial. Wait for
  // whichever lands first instead of checking once at `domcontentloaded`.
  const outcome = await page
    .waitForFunction(
      () => {
        if (document.querySelector('[data-e2e="feed-active-video"]')) return "feed";
        const frames = Array.from(
          document.querySelectorAll('iframe[src*="verifycenter"], iframe[src*="rmc.bytedance.com"]'),
        );
        const visible = frames.some((frame) => {
          const rect = frame.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return false;
          const style = getComputedStyle(frame);
          return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
        });
        return visible ? "captcha" : false;
      },
      undefined,
      { timeout: TIMING.firstVideoMs },
    )
    .then((handle) => handle.jsonValue() as Promise<string>)
    .catch(() => "none");

  if (outcome === "captcha") {
    // Hand the window to the human; the engine only observes the result.
    emit("challenge", "captcha interstitial detected; waiting for human handoff", {
      stage: "verify-dialog",
      handoffMs: TIMING.verifyMs,
    });
    let cleared = false;
    const handoffUntil = Date.now() + TIMING.verifyMs;
    while (Date.now() < handoffUntil) {
      if (!(await captchaPageVisible(page))) {
        cleared = true;
        break;
      }
      await new Promise<void>((r) => setTimeout(r, TIMING.verifyPollMs));
    }
    if (!cleared) {
      emit("challenge-timeout", `captcha interstitial still present after ${TIMING.verifyMs}ms`, {
        stage: "verify-timeout",
      });
      stopReason = "fatal";
      return finish();
    }
    emit("challenge-cleared", "captcha cleared", { stage: "verify-success" });
    // The verification page navigates back to the feed once solved.
    try {
      await page.waitForFunction(
        () => document.querySelector('[data-e2e="feed-active-video"]') !== null,
        undefined,
        { timeout: TIMING.firstVideoMs },
      );
    } catch {
      emit("failed", "feed did not load after the captcha cleared");
      stopReason = "fatal";
      return finish();
    }
    emit("loaded", "first video ready");
  } else if (outcome === "feed") {
    emit("loaded", "first video ready");
  } else {
    emit("failed", "first video did not appear");
    stopReason = "fatal";
    return finish();
  }

  // --- main loop ----------------------------------------------------------
  while (true) {
    if (ctx.isCancelled()) {
      stopReason = "cancelled";
      break;
    }
    if (Date.now() >= deadline) {
      stopReason = "max_duration";
      break;
    }
    if (counts.attempted + counts.skipped + counts.untracked >= limits.maxItems) break;

    const active = await resolveActiveVideo(page, ctx.interceptor, inline);
    if (!active) {
      counts.untracked += 1;
      consecutiveMisses += 1;
      emit("item-miss", `could not read the active video (miss ${consecutiveMisses})`, {
        stage: "info-miss",
        outcome: "untracked",
      });
      await host.call("host.record", {
        jobId,
        seq,
        item: {
          key: `untracked-${seq}`,
          title: "",
          author: "",
          tags: [],
          url: null,
          itemType: 0,
          signalTimestamps: [],
          totalSignals: 0,
        },
        outcome: "untracked",
        skipReason: "active video id unavailable",
      });
      seq += 1;
      if (consecutiveMisses >= MAX_CONSECUTIVE_MISSES) break;
      await humanizer.pause(TIMING.fastSkipMinMs, TIMING.fastSkipMaxMs);
      await advanceFeed(page, emit, "");
      continue;
    }

    if (!active.aweme) {
      counts.untracked += 1;
      consecutiveMisses += 1;
      const unknown: Item = {
        key: active.vid,
        title: "",
        author: "",
        tags: [],
        url: `${DOUYIN_ORIGIN}/video/${active.vid}`,
        itemType: 0,
        signalTimestamps: [],
        totalSignals: 0,
      };
      emit("item-miss", `no metadata for video ${active.vid}; recorded as untracked`, {
        stage: "info-miss",
        key: active.vid,
        outcome: "untracked",
      });
      await host.call("host.record", {
        jobId,
        seq,
        item: unknown,
        outcome: "untracked",
        skipReason: "video metadata unavailable",
      });
      seq += 1;
      if (consecutiveMisses >= MAX_CONSECUTIVE_MISSES) break;
      await humanizer.pause(TIMING.fastSkipMinMs, TIMING.fastSkipMaxMs);
      await advanceFeed(page, emit, active.vid);
      continue;
    }

    consecutiveMisses = 0;

    if (handled.has(active.vid)) {
      stalledAdvances += 1;
      emit("log", `feed did not advance past ${active.vid} (stall ${stalledAdvances})`, {
        stage: "page-stalled",
        key: active.vid,
      });
      if (stalledAdvances >= MAX_STALLED_ADVANCES) {
        emit("failed", "feed stopped advancing; ending the job");
        stopReason = "fatal";
        break;
      }
      await humanizer.pause(TIMING.afterCloseMinMs, TIMING.afterCloseMaxMs);
      await advanceFeed(page, emit, active.vid);
      continue;
    }
    stalledAdvances = 0;
    handled.add(active.vid);

    const item = toItem(active.aweme);
    emit("processing", `processing ${item.key}`, { key: item.key, title: item.title });

    let classification: Classification;
    try {
      classification = await host.call<Classification>("host.classify", { jobId, seq, item }, 30_000);
    } catch (cause) {
      emit("failed", `classify failed: ${(cause as Error).message}`);
      stopReason = "fatal";
      break;
    }

    if (classification.action === "skip") {
      const reason = classification.skipReason ?? "fast-skip";
      counts.skipped += 1;
      const kind: EventKind =
        reason === "skip-nonstandard" ? "skip-nonstandard" : reason === "skip-blocked" ? "skip-blocked" : "fast-skip";
      emit(kind, reason, { key: item.key });
      await host.call("host.record", {
        jobId,
        seq,
        item,
        outcome: "skipped",
        skipReason: reason,
        ruleGroupId: classification.ruleGroupId ?? null,
      });
      seq += 1;
      await humanizer.pause(TIMING.fastSkipMinMs, TIMING.fastSkipMaxMs);
      await advanceFeed(page, emit, active.vid);
      continue;
    }

    const dwellMs = classification.dwellMs > 0 ? classification.dwellMs : 0;
    if (dwellMs > 0) {
      emit("dwell", `watching for ${Math.round(dwellMs / 1000)}s`, { dwellMs, stage: "watch" });
      await humanizer.pause(dwellMs, dwellMs);
    }

    const result = await commentOnVideo(ctx, item, classification, emit, seq);

    if (result.outcome === "confirmed") {
      counts.attempted += 1;
      counts.confirmed += 1;
      consecutiveFailures = 0;
      emit("confirmed", `comment published (${counts.confirmed}/${limits.maxItems})`, {
        key: item.key,
        stage: "comment-success",
        confirmed: counts.confirmed,
        max: limits.maxItems,
      });
    } else if (result.outcome === "skipped") {
      counts.skipped += 1;
    } else {
      counts.attempted += 1;
      counts.failed += 1;
      consecutiveFailures += 1;
      emit("failed", result.reason ?? "comment failed", {
        key: item.key,
        stage: "comment-fail",
        skipReason: result.reason,
      });
    }

    await host.call("host.record", {
      jobId,
      seq,
      item,
      outcome: result.outcome,
      skipReason: result.reason,
      fixture: classification.fixture ?? null,
      ruleGroupId: classification.ruleGroupId ?? null,
      attemptMs: result.attemptMs,
      httpStatus: result.httpStatus,
      detail: result.detail,
    });
    seq += 1;

    if (result.fatal) {
      emit("failed", "verification could not be completed; ending the job");
      stopReason = "fatal";
      break;
    }

    if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      stopReason = "circuit_open";
      break;
    }

    // The cap is reached: close the panel like the reference does, but do not
    // press ArrowDown or wait for a next video the run will never process.
    if (counts.attempted + counts.skipped + counts.untracked >= limits.maxItems) {
      if (result.outcome === "confirmed") {
        await humanizer.pause(TIMING.afterCommentMinMs, TIMING.afterCommentMaxMs);
      }
      await closePanel(page, () =>
        emit("log", "closed the comment panel via the comment icon", { stage: "close-fallback" }),
      );
      await humanizer.pause(TIMING.afterCloseMinMs, TIMING.afterCloseMaxMs);
      stopReason = "completed";
      break;
    }

    if (result.outcome === "confirmed") {
      await humanizer.pause(TIMING.afterCommentMinMs, TIMING.afterCommentMaxMs);
    }
    await humanizer.pause(TIMING.roundEndMinMs, TIMING.roundEndMaxMs);
    await advanceFeed(page, emit, active.vid);
    await humanizer.pause(TIMING.afterCloseMinMs, TIMING.afterCloseMaxMs);

    let decision: ContinueDecision;
    try {
      decision = await host.call<ContinueDecision>("host.shouldContinue", { jobId, counts }, 30_000);
    } catch (cause) {
      emit("failed", `shouldContinue failed: ${(cause as Error).message}`);
      stopReason = "fatal";
      break;
    }
    if (!decision.continue) {
      stopReason = decision.reason === "circuit_open" ? "circuit_open" : "completed";
      break;
    }
  }

  return finish();
}

/** Build the interceptor for a run and attach it to the page. */
export function createInterceptor(page: Page): Interceptor {
  const interceptor = new Interceptor();
  interceptor.attach(page);
  return interceptor;
}
