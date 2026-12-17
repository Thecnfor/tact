/**
 * End-to-end proof of the Douyin engine against a local page that reproduces
 * the site's contract: the `feed-active-video` node with `data-e2e-vid`, the
 * `#videoSideCard` panel, the `x` toggle, `ArrowDown` paging, and the three
 * XHR endpoints with their real payload shapes.
 *
 * The real Chrome is launched and the real `runWorkflow` runs, so this covers
 * interception, the LRU, activity via the host, typing, upload, publish
 * verification and paging. Skips itself when no Chrome binary is available.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "patchright";
import type { BrowserContext, Page } from "patchright";
import { createInterceptor, runWorkflow } from "./workflow.ts";
import type { WorkflowHost } from "./workflow.ts";
import type { Classification, EventKind, Item, WorkflowSummary } from "./protocol.ts";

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

const VIDEOS = [
  { id: "v-1001", author: "小张", desc: "火锅探店 #美食" },
  { id: "v-1002", author: "小李", desc: "烧烤教学 #夜宵" },
  { id: "v-1003", author: "小王", desc: "咖啡拉花 #咖啡" },
];

const COMMENT_TIMES = [1_700_000_000, 1_700_000_100, 1_700_000_200, 1_700_000_300, 1_700_000_400];

/**
 * `scenario` decides what the fixture does:
 *  - `ok`: feed XHR + comments + publish `status_code: 0`
 *  - `reject`: publish `status_code: 8` (the bug the engine must not hide)
 *  - `silent`: publish never answers (timeout ⇒ failure)
 *  - `verify`: publish fails, `.second-verify-panel` appears, then the retry succeeds
 *  - `stuck`: `ArrowDown` does nothing, so the feed never advances
 */
function page_html(): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>douyin fixture</title>
<style>
  body { margin: 0; font-family: sans-serif; }
  #videoSideCard { width: 0; overflow: hidden; float: right; background: #eee; height: 400px; }
  #videoSideCard.open { width: 320px; }
  .commentInput-right-ct { display: flex; gap: 8px; }
  .second-verify-panel { position: fixed; inset: 20% 30%; background: #fff; border: 2px solid #c00; }
  .hidden { display: none !important; }
</style></head>
<body>
  <!-- Mounted hidden on every Douyin page; must not be mistaken for a captcha interstitial. -->
  <iframe src="https://lf-rc1.yhgfb-cn-static.com/obj/rc-verifycenter/rmc-nocaptcha/1.0.0.54/index.html" style="display:none"></iframe>
  <div id="feed"></div>
  <div id="videoSideCard">
    <div id="comments"></div>
    <div class="comment-input-inner-container"><div class="commentInput-right-ct">
      <span aria-label="表情">😀</span>
      <button data-e2e="comment-image-btn" aria-label="图片">图</button>
      <input type="file" accept="image/*" style="width:1px;height:1px;opacity:0.01">
    </div><div id="composer" contenteditable="true" style="min-height:24px;border:1px solid #ccc"></div></div>
  </div>
  <div class="second-verify-panel hidden" id="verify"></div>
<script>
  const VIDEOS = ${JSON.stringify(VIDEOS)};
  const COMMENTS = ${JSON.stringify(COMMENT_TIMES)};
  const scenario = new URLSearchParams(location.search).get("scenario") ?? "ok";
  let index = 0;
  let panelOpen = false;
  let typed = "";

  const feed = document.getElementById("feed");
  const card = document.getElementById("videoSideCard");
  const composer = document.getElementById("composer");
  const verify = document.getElementById("verify");
  // What was in the composer at the moment of each publish, in order.
  window.__published = [];
  window.__typed = () => typed;
  window.__publishCount = 0;

  function render() {
    feed.innerHTML = VIDEOS.map((video, i) =>
      '<div data-e2e="feed-active-video" data-e2e-vid="' + video.id + '" ' +
      'style="height:120px;border:1px solid #999;' + (i === index ? "" : "display:none") + '">' +
      '<div data-e2e="video-author">' + video.author + '</div>' +
      '<div data-e2e="video-desc">' + video.desc + '</div>' +
      '</div>').join("");
  }
  render();

  function feedXhr() {
    const body = { status_code: 0, aweme_list: VIDEOS.map((video, i) => ({
      aweme_id: video.id, aweme_type: i === 2 ? 2 : 0, desc: video.desc,
      author: { nickname: video.author }, video_tag: [{ tag_name: "fixture" }],
    })) };
    fetch("/aweme/v1/web/tab/feed/", { method: "POST", body: JSON.stringify(body) });
  }

  function commentXhr() {
    const body = { status_code: 0, total: COMMENTS.length,
      comments: COMMENTS.map((time) => ({ create_time: time, text: "c" })) };
    fetch("/aweme/v1/web/comment/list/", { method: "POST", body: JSON.stringify(body) });
  }

  function setPanel(open) {
    panelOpen = open;
    card.classList.toggle("open", open);
    if (open) commentXhr();
  }

  function publish() {
    window.__publishCount += 1;
    window.__published.push(composer.textContent ?? "");
    const body = scenario === "reject"
      ? { status_code: 8, status_msg: "操作频繁" }
      : { status_code: 0 };
    if (scenario === "silent") return;
    if (scenario === "verify" && window.__publishCount === 1) {
      fetch("/aweme/v1/web/comment/publish", { method: "POST", body: JSON.stringify({ status_code: 5 }) })
        .then(() => verify.classList.remove("hidden"));
      return;
    }
    // Like the real composer: a successful publish empties the editor.
    fetch("/aweme/v1/web/comment/publish", { method: "POST", body: JSON.stringify(body) })
      .then(() => {
        if (body.status_code === 0) {
          composer.textContent = "";
          typed = "";
        }
      });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "x" && !event.target.closest("[contenteditable]")) {
      setPanel(!panelOpen);
      return;
    }
    if (event.key === "ArrowDown") {
      if (scenario === "stuck") return; // a wedged feed: the active video never changes
      index = Math.min(index + 1, VIDEOS.length - 1);
      render();
      feedXhr();
      return;
    }
    if (event.key === "Enter" && event.target === composer) {
      event.preventDefault();
      publish();
    }
  });

  composer.addEventListener("input", () => { typed = composer.textContent ?? ""; });
  // Like the real composer: clicking anywhere in the container focuses the editor.
  document.querySelector(".comment-input-inner-container").addEventListener("click", () => composer.focus());
  document.querySelector('[data-e2e="comment-image-btn"]').addEventListener("click", () => {
    document.querySelector('input[type="file"]').click();
  });
  document.querySelector('input[type="file"]').addEventListener("change", (event) => {
    window.__uploaded = event.target.files?.[0]?.name ?? "";
  });
  // The human "solves" the captcha: the overlay clears 1.2s after it appears.
  // A page-side timer is the only way to model an out-of-band human action the
  // engine can only observe, so this is intentional real time.
  window.__solveVerify = () => verify.classList.add("hidden");
  const observer = new MutationObserver(() => {
    if (verify.classList.contains("hidden")) return;
    setTimeout(window.__solveVerify, 1200);
  });
  observer.observe(verify, { attributes: true, attributeFilter: ["class"] });

  feedXhr();
</script>
</body></html>`;
}

interface Harness {
  server: ReturnType<typeof Bun.serve>;
  url: string;
}

function startServer(): Harness {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/") {
        return new Response(page_html(), { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      if (url.pathname.startsWith("/aweme/")) {
        // Echo the fixture's own body back: the page already shaped the payload.
        return request.text().then((text) => new Response(text, { headers: { "content-type": "application/json" } }));
      }
      return new Response("not found", { status: 404 });
    },
  });
  return { server, url: `http://localhost:${server.port}/` };
}

interface RunCapture {
  summary: WorkflowSummary;
  events: { kind: EventKind; message: string; payload?: unknown }[];
  items: Item[];
  records: { outcome: string; skipReason: string | null; item: Item }[];
  /** Composer contents at each publish, in order. */
  published: string[];
  /** File name the fixture's file input received. */
  uploaded: string;
}

async function runFixture(
  context: BrowserContext,
  baseUrl: string,
  scenario: string,
  limits = { maxDurationMs: 90_000, maxItems: 2 },
  options: { attachmentPath?: string } = {},
): Promise<RunCapture> {
  const page: Page = await context.newPage();
  const events: RunCapture["events"] = [];
  const items: Item[] = [];
  const records: RunCapture["records"] = [];
  let seq = 0;

  const host: WorkflowHost = {
    call: async <T,>(method: string, params: unknown): Promise<T> => {
      const record = params as { item: Item; outcome: string; skipReason: string | null };
      if (method === "host.classify") {
        const item = record.item;
        items.push(item);
        const classification: Classification =
          item.itemType !== 0
            ? { action: "skip", skipReason: "skip-nonstandard", dwellMs: 0 }
            : {
                action: "run",
                ruleGroupId: "leaf",
                fixture: "看着真香，锅底什么味？",
                attachmentPath: options.attachmentPath ?? null,
                dwellMs: 0,
              };
        return classification as T;
      }
      if (method === "host.activity") {
        const item = record.item;
        return { active: (item.totalSignals ?? 0) >= 3, detail: `signals=${item.totalSignals}` } as T;
      }
      if (method === "host.record") {
        records.push({ outcome: record.outcome, skipReason: record.skipReason, item: record.item });
        seq += 1;
        return { ok: true } as T;
      }
      if (method === "host.shouldContinue") {
        return { continue: seq < limits.maxItems } as T;
      }
      throw new Error(`unexpected host method ${method}`);
    },
    emit: (kind, message, payload) => {
      events.push({ kind, message, payload });
    },
  };

  const interceptor = createInterceptor(page);
  const summary = await runWorkflow({
    jobId: `fixture-${scenario}`,
    url: `${baseUrl}?scenario=${scenario}`,
    limits,
    page,
    interceptor,
    host,
    isCancelled: () => false,
  });
  interceptor.dispose();
  // Main world: the fixture's state lives on the page, not in Patchright's
  // isolated evaluation context. Read what was submitted, not the live editor:
  // a successful publish empties the composer.
  const probe = await page
    .evaluate(
      () => {
        const published = Reflect.get(window, "__published");
        const uploaded = Reflect.get(window, "__uploaded");
        return {
          published: Array.isArray(published) ? published.map(String) : [],
          uploaded: typeof uploaded === "string" ? uploaded : "",
        };
      },
      undefined,
      undefined,
      false,
    )
    .catch(() => ({ published: [] as string[], uploaded: "" }));
  const { published, uploaded } = probe;
  await page.close().catch(() => undefined);
  return { summary, events, items, records, published, uploaded };
}

const chrome = chromePath();
const describeIfChrome = chrome ? describe : describe.skip;

describeIfChrome("douyin engine against a site-shaped fixture", () => {
  let harness: Harness;
  let context: BrowserContext;

  beforeAll(async () => {
    harness = startServer();
    context = await chromium.launchPersistentContext(`/tmp/tact-fixture-${Date.now()}`, {
      executablePath: chrome!,
      headless: true,
      ignoreDefaultArgs: ["--enable-automation"],
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
      viewport: { width: 1280, height: 800 },
    });
  }, 60_000);

  afterAll(async () => {
    await context?.close().catch(() => undefined);
    harness?.server.stop(true);
  });

  test("confirms a comment from the publish response and pages on", async () => {
    // Three items so the third (aweme_type 2) is reached and rejected.
    const run = await runFixture(context, harness.url, "ok", { maxDurationMs: 120_000, maxItems: 3 });
    expect(run.summary.confirmed).toBeGreaterThanOrEqual(1);
    expect(run.summary.stopReason).toBe("completed");

    const kinds = run.events.map((event) => event.kind);
    for (const expected of ["ready", "loaded", "processing", "open-panel", "activity", "browse", "attempt", "confirmed"]) {
      expect(kinds).toContain(expected as EventKind);
    }

    // The first video's metadata came from the feed XHR, with its tags.
    expect(run.items[0]?.key).toBe("v-1001");
    expect(run.items[0]?.author).toBe("小张");
    expect(run.items[0]?.tags).toEqual(["fixture"]);

    // The comment payload drove the activity gate.
    expect(run.items[0]?.totalSignals).toBe(COMMENT_TIMES.length);
    expect(run.items[0]?.signalTimestamps.length).toBe(COMMENT_TIMES.length);

    // The composer held exactly the fixture text when Enter was pressed.
    expect(run.published[0]).toBe("看着真香，锅底什么味？");

    // Paging reached the next video, which is skipped as a non-standard type.
    const skipped = run.records.filter((record) => record.outcome === "skipped");
    expect(skipped.map((record) => record.skipReason)).toContain("skip-nonstandard");
    expect(run.items.map((item) => item.key)).toContain("v-1003");
  }, 120_000);

  test("uploads a random image from a folder attachment before publishing", async () => {
    const folder = mkdtempSync(join(tmpdir(), "tact-attach-"));
    writeFileSync(join(folder, "one.png"), "x");
    writeFileSync(join(folder, "two.png"), "x");

    const run = await runFixture(
      context,
      harness.url,
      "ok",
      { maxDurationMs: 90_000, maxItems: 1 },
      { attachmentPath: folder },
    );
    expect(run.summary.confirmed).toBe(1);
    expect(["one.png", "two.png"]).toContain(run.uploaded);
    expect(run.published[0]).toBe("看着真香，锅底什么味？");
  }, 120_000);

  test("a feed that never advances is never commented on twice", async () => {
    const run = await runFixture(context, harness.url, "stuck", { maxDurationMs: 120_000, maxItems: 5 });
    // Exactly one comment: the same video must not be re-processed after a
    // failed page advance.
    expect(run.published).toHaveLength(1);
    expect(run.summary.confirmed).toBe(1);
    expect(run.summary.stopReason).toBe("fatal");
    const kinds = run.events.map((event) => event.kind);
    expect(kinds).toContain("failed");
  }, 180_000);

  test("a non-zero publish status is a failure carrying a reason", async () => {
    const run = await runFixture(context, harness.url, "reject", { maxDurationMs: 90_000, maxItems: 1 });
    expect(run.summary.confirmed).toBe(0);
    expect(run.summary.failed).toBeGreaterThanOrEqual(1);
    const failed = run.records.find((record) => record.outcome === "failed");
    expect(failed?.skipReason).toContain("status_code=8");
    expect(run.events.map((event) => event.kind)).toContain("failed");
  }, 120_000);

  test("a missing publish response is a failure, never a success", async () => {
    const run = await runFixture(context, harness.url, "silent", { maxDurationMs: 90_000, maxItems: 1 });
    expect(run.summary.confirmed).toBe(0);
    expect(run.summary.failed).toBeGreaterThanOrEqual(1);
    const failed = run.records.find((record) => record.outcome === "failed");
    expect(failed?.skipReason).toContain("no publish response");
  }, 120_000);

  test("a verification overlay hands off to the human and the retry decides", async () => {
    const run = await runFixture(context, harness.url, "verify", { maxDurationMs: 120_000, maxItems: 1 });
    const kinds = run.events.map((event) => event.kind);
    expect(kinds).toContain("challenge");
    expect(kinds).toContain("challenge-cleared");
    expect(run.summary.confirmed).toBe(1);
    expect(run.summary.failed).toBe(0);
  }, 150_000);
});
