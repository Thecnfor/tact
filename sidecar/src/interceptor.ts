/**
 * Response capture for the Douyin feed engine.
 *
 * Three payloads matter, and each has a different consumer:
 *
 *  1. `tab/feed` — every `aweme_list[]` entry is normalized and pushed into a
 *     bounded LRU keyed by `aweme_id`. The engine reads the cache to resolve the
 *     active video's metadata.
 *  2. `comment/list` — `comments[]` is reduced to unix-second timestamps and
 *     handed to the host's activity policy (`host.activity`).
 *  3. `comment/publish` — `status_code` is the ONLY success signal. A timeout or
 *     any non-zero value is a failure; the engine never infers success.
 *
 * `arm()` subscribes *before* the action that triggers the request, so a fast
 * response can never be missed (the reference implementation's race).
 */

import type { Page, Response } from "patchright";
import { NETWORK } from "./douyin.ts";

export interface AwemeInfo {
  awemeId: string;
  awemeType: number;
  desc: string;
  author: string;
  tags: string[];
  shareUrl: string;
}

export type BodyPredicate = (body: unknown, status: number) => boolean;

export interface Armed {
  /** Resolves with the first body matching the pattern (and predicate). */
  armed: Promise<unknown>;
  /** Stop listening; `armed` rejects with `E_CANCELLED` if not settled yet. */
  dispose(): void;
}

export interface ArmOptions {
  timeoutMs: number;
  predicate?: BodyPredicate;
  /** Abort the subscription when this fires. */
  signal?: AbortSignal;
  /** Observe the HTTP status of the matching response. */
  onStatus?: (status: number) => void;
}

interface PendingArm {
  pattern: string;
  predicate?: BodyPredicate;
  onStatus?: (status: number) => void;
  settle: (outcome: { ok: true; body: unknown } | { ok: false; error: Error }) => void;
  timer: ReturnType<typeof setTimeout>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Ids arrive as strings; a numeric id is still usable, at its own precision. */
function asId(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number.parseInt(value.trim(), 10);
  return null;
}

/** `video_tag[].tag_name` and the newer `text_extra[].hashtag_name` both occur. */
function awemeTags(raw: Record<string, unknown>): string[] {
  const tags: string[] = [];
  const videoTag = raw["video_tag"];
  if (Array.isArray(videoTag)) {
    for (const entry of videoTag) {
      const tag = asText(asRecord(entry)?.["tag_name"]);
      if (tag.length > 0 && !tags.includes(tag)) tags.push(tag);
    }
  }
  const textExtra = raw["text_extra"];
  if (Array.isArray(textExtra)) {
    for (const entry of textExtra) {
      const tag = asText(asRecord(entry)?.["hashtag_name"]);
      if (tag.length > 0 && !tags.includes(tag)) tags.push(tag);
    }
  }
  return tags;
}

/** Normalize one `aweme_list` entry. Returns null when it has no id. */
export function normalizeAweme(raw: unknown): AwemeInfo | null {
  const record = asRecord(raw);
  if (!record) return null;
  const awemeId = asId(record["aweme_id"]) || asId(record["awemeId"]);
  if (awemeId.length === 0) return null;

  const authorRecord = asRecord(record["author"]);
  const author = asText(authorRecord?.["nickname"]) || asText(authorRecord?.["name"]);

  const typeRaw = asNumber(record["aweme_type"]);
  const shareUrl = asText(record["share_url"]) || `${"https://www.douyin.com"}/video/${awemeId}`;

  return {
    awemeId,
    awemeType: typeRaw ?? 0,
    desc: asText(record["desc"]),
    author,
    tags: awemeTags(record),
    shareUrl,
  };
}

/** Every normalizable entry of a feed body's `aweme_list`. */
export function extractAwemes(body: unknown): AwemeInfo[] {
  const record = asRecord(body);
  const list = record?.["aweme_list"];
  if (!Array.isArray(list)) return [];
  const out: AwemeInfo[] = [];
  for (const entry of list) {
    const aweme = normalizeAweme(entry);
    if (aweme) out.push(aweme);
  }
  return out;
}

/** Unix seconds from a comment body. Tolerates ms timestamps and numeric strings. */
export function extractCommentTimes(body: unknown): number[] {
  const record = asRecord(body);
  const comments = record?.["comments"];
  if (!Array.isArray(comments)) return [];
  const times: number[] = [];
  for (const entry of comments) {
    const raw = asNumber(asRecord(entry)?.["create_time"]);
    if (raw === null || raw <= 0) continue;
    times.push(raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw));
  }
  return times;
}

/** Total comment count claimed by the payload, when present. */
export function extractCommentTotal(body: unknown): number | null {
  const record = asRecord(body);
  if (!record) return null;
  return asNumber(record["total"]) ?? asNumber(record["total_number"]);
}

/**
 * `status_code === 0` is the sole success criterion. A missing field, a string
 * other than `"0"`, a nested-only field, or an HTTP failure all mean failure.
 */
export function isPublishSuccess(body: unknown): boolean {
  const record = asRecord(body);
  if (!record) return false;
  if (!("status_code" in record)) return false;
  return asNumber(record["status_code"]) === 0;
}

/** Reason text for a failed publish body, for `skipReason`. */
export function publishFailureDetail(body: unknown): string {
  const record = asRecord(body);
  if (!record) return "publish response was not a JSON object";
  const status = asNumber(record["status_code"]);
  const message = asText(record["status_msg"]) || asText(record["message"]);
  if (status === null) return "publish response had no status_code";
  return message.length > 0 ? `status_code=${status}: ${message}` : `status_code=${status}`;
}

/**
 * Bounded LRU keyed by `aweme_id`. Reads refresh recency; the oldest entry is
 * evicted past `maxEntries`, so a long run can never grow without bound.
 */
export class AwemeCache {
  private readonly map = new Map<string, AwemeInfo>();

  constructor(readonly maxEntries = 2_000) {}

  get size(): number {
    return this.map.size;
  }

  /** Peek and mark as recently used. */
  get(awemeId: string): AwemeInfo | undefined {
    const hit = this.map.get(awemeId);
    if (!hit) return undefined;
    this.map.delete(awemeId);
    this.map.set(awemeId, hit);
    return hit;
  }

  has(awemeId: string): boolean {
    return this.map.has(awemeId);
  }

  set(aweme: AwemeInfo): void {
    this.map.delete(aweme.awemeId);
    this.map.set(aweme.awemeId, aweme);
    while (this.map.size > Math.max(1, this.maxEntries)) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.map.delete(oldest.value);
    }
  }

  /** Insert a batch in feed order; later duplicates win. */
  setAll(awemes: AwemeInfo[]): void {
    for (const aweme of awemes) this.set(aweme);
  }

  clear(): void {
    this.map.clear();
  }
}

export interface InlineData {
  source: string;
  data: unknown;
}

/**
 * Pull server-rendered payloads out of the document. `__RENDER_DATA__` is
 * URI-encoded JSON; the rest are plain JSON script tags.
 */
export async function readInlineData(page: Page): Promise<InlineData[]> {
  // The fourth argument selects the main world: Patchright evaluates in an
  // isolated world by default, where page globals such as `__RENDER_DATA__` do
  // not exist.
  return page.evaluate(() => {
    const out: { source: string; data: unknown }[] = [];
    const push = (source: string, data: unknown): void => {
      if (data !== undefined && data !== null) out.push({ source, data });
    };
    const parseMaybe = (raw: unknown): unknown => {
      if (typeof raw !== "string") return raw;
      const trimmed = raw.trim();
      if (trimmed.length === 0) return undefined;
      let decoded = trimmed;
      try {
        decoded = decodeURIComponent(trimmed);
      } catch {
        /* not URI-encoded */
      }
      for (const candidate of [decoded, trimmed]) {
        try {
          return JSON.parse(candidate);
        } catch {
          /* try next form */
        }
      }
      return undefined;
    };

    const win = window as unknown as Record<string, unknown>;
    push("render", parseMaybe(win["__RENDER_DATA__"]));
    push("next", parseMaybe(win["__NEXT_DATA__"]));
    push("initial", parseMaybe(win["__INITIAL_STATE__"]));

    for (const script of Array.from(document.querySelectorAll('script[type="application/json"]'))) {
      push(`script:${script.id || script.getAttribute("data-source") || "inline"}`, parseMaybe(script.textContent));
    }
    return out;
  }, undefined, undefined, false);
}

/**
 * Walk inline payloads for any `aweme_list` array. Used for the first screen,
 * which is server-rendered and never travels through `tab/feed`.
 */
export function awemesFromInline(payloads: InlineData[]): AwemeInfo[] {
  const found = new Map<string, AwemeInfo>();
  const visit = (node: unknown, depth: number): void => {
    if (depth > 14 || node === null || node === undefined) return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, depth + 1);
      return;
    }
    const record = asRecord(node);
    if (!record) return;
    const list = record["aweme_list"];
    if (Array.isArray(list)) {
      for (const entry of list) {
        const aweme = normalizeAweme(entry);
        if (aweme && !found.has(aweme.awemeId)) found.set(aweme.awemeId, aweme);
      }
    }
    for (const value of Object.values(record)) {
      if (value !== null && typeof value === "object") visit(value, depth + 1);
    }
  };
  for (const payload of payloads) visit(payload.data, 0);
  return [...found.values()];
}

function isJsonContentType(headers: Record<string, string>): boolean {
  const ctype = headers["content-type"] ?? headers["Content-Type"] ?? "";
  return ctype.includes("json") || ctype.includes("text/plain") || ctype === "";
}

/**
 * Watches the page's responses: feed bodies always feed the cache, and every
 * armed waiter is settled by the first matching body.
 */
export class Interceptor {
  private arms = new Set<PendingArm>();
  private detach: (() => void) | null = null;
  private attached = false;

  constructor(readonly feed = new AwemeCache()) {}

  /** Listen for the three Douyin endpoints. Idempotent. */
  attach(page: Page): void {
    if (this.attached) return;
    this.attached = true;
    const onResponse = (response: Response): void => {
      void this.ingest(response);
    };
    page.on("response", onResponse);
    this.detach = () => {
      page.off("response", onResponse);
      this.attached = false;
    };
  }

  /** Whether a URL belongs to one of the three watched endpoints. */
  static endpoint(url: string): "feed" | "comments" | "publish" | null {
    if (url.includes(NETWORK.feed)) return "feed";
    if (url.includes(NETWORK.comments)) return "comments";
    if (url.includes(NETWORK.publish)) return "publish";
    return null;
  }

  private async ingest(response: Response): Promise<void> {
    const url = response.url();
    if (Interceptor.endpoint(url) === null) return;
    if (!isJsonContentType(response.headers())) return;

    let body: unknown;
    try {
      const text = await response.text();
      body = JSON.parse(text);
    } catch {
      return; // aborted or non-JSON: nothing to cache
    }

    if (url.includes(NETWORK.feed)) {
      const awemes = extractAwemes(body);
      if (awemes.length > 0) this.feed.setAll(awemes);
    }

    this.deliver(url, body, response.status());
  }

  private deliver(url: string, body: unknown, status: number): void {
    for (const arm of [...this.arms]) {
      if (!url.includes(arm.pattern)) continue;
      let matched = true;
      if (arm.predicate) {
        try {
          matched = arm.predicate(body, status);
        } catch {
          matched = false;
        }
      }
      if (!matched) continue;
      arm.onStatus?.(status);
      clearTimeout(arm.timer);
      this.arms.delete(arm);
      arm.settle({ ok: true, body });
    }
  }

  /**
   * Subscribe now, act after. `armed` settles on the first matching response or
   * rejects with `E_TIMEOUT` / `E_CANCELLED`.
   */
  arm(pattern: string, opts: ArmOptions): Armed {
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    let settled = false;
    const settle: PendingArm["settle"] = (outcome) => {
      if (settled) return;
      settled = true;
      this.arms.delete(arm);
      if (outcome.ok) resolve(outcome.body);
      else reject(outcome.error);
    };
    const arm: PendingArm = {
      pattern,
      predicate: opts.predicate,
      onStatus: opts.onStatus,
      settle,
      timer: setTimeout(() => {
        const error = new Error(`no response matching "${pattern}" within ${opts.timeoutMs}ms`);
        error.name = "E_TIMEOUT";
        settle({ ok: false, error });
      }, Math.max(1, opts.timeoutMs)),
    };
    this.arms.add(arm);

    const onAbort = (): void => {
      const error = new Error(`waiter for "${pattern}" cancelled`);
      error.name = "E_CANCELLED";
      settle({ ok: false, error });
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    if (opts.signal?.aborted) onAbort();

    return {
      armed: promise,
      dispose: () => {
        clearTimeout(arm.timer);
        this.arms.delete(arm);
        opts.signal?.removeEventListener("abort", onAbort);
        if (!settled) {
          settled = true;
          const error = new Error(`waiter for "${pattern}" disposed`);
          error.name = "E_CANCELLED";
          reject(error);
        }
      },
    };
  }

  dispose(): void {
    for (const arm of [...this.arms]) {
      clearTimeout(arm.timer);
      this.arms.delete(arm);
      const error = new Error("interceptor disposed");
      error.name = "E_CANCELLED";
      arm.settle({ ok: false, error });
    }
    this.detach?.();
    this.detach = null;
    this.attached = false;
  }
}
