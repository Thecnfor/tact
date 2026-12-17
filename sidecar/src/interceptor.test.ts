import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveImagePath } from "./workflow.ts";
import {
  AwemeCache,
  awemesFromInline,
  extractAwemes,
  extractCommentTimes,
  extractCommentTotal,
  isPublishSuccess,
  normalizeAweme,
  publishFailureDetail,
} from "./interceptor.ts";

const feedBody = {
  status_code: 0,
  aweme_list: [
    {
      aweme_id: "7300000000000000001",
      aweme_type: 0,
      desc: "火锅探店 #美食",
      share_url: "https://www.douyin.com/video/7300000000000000001",
      author: { nickname: "小张" },
      video_tag: [{ tag_name: "美食" }, { tag_name: "探店" }],
      text_extra: [{ hashtag_name: "火锅" }],
    },
    {
      aweme_id: "7300000000000000002",
      aweme_type: 2,
      desc: "直播回放",
      author: { nickname: "小李" },
    },
    { desc: "no id" },
  ],
};

describe("feed payloads", () => {
  test("normalizes id, author, tags and type", () => {
    const awemes = extractAwemes(feedBody);
    expect(awemes).toHaveLength(2);
    expect(awemes[0]).toEqual({
      awemeId: "7300000000000000001",
      awemeType: 0,
      desc: "火锅探店 #美食",
      author: "小张",
      tags: ["美食", "探店", "火锅"],
      shareUrl: "https://www.douyin.com/video/7300000000000000001",
    });
    expect(awemes[1]!.awemeType).toBe(2);
    expect(awemes[1]!.awemeId).toBe("7300000000000000002");
    expect(awemes[1]!.shareUrl).toContain("7300000000000000002");
  });

  test("rejects entries without an id and non-list bodies", () => {
    expect(normalizeAweme({ desc: "x" })).toBeNull();
    expect(extractAwemes({})).toEqual([]);
    expect(extractAwemes(null)).toEqual([]);
  });

  test("reads the first screen out of an inline payload", () => {
    const awemes = awemesFromInline([{ source: "render", data: { loaderData: { feed: feedBody } } }]);
    expect(awemes.map((a) => a.awemeId)).toEqual(["7300000000000000001", "7300000000000000002"]);
  });
});

describe("aweme cache", () => {
  test("is bounded and evicts the least recently used entry", () => {
    const cache = new AwemeCache(2);
    const make = (id: string) => ({ awemeId: id, awemeType: 0, desc: "", author: "", tags: [], shareUrl: "" });
    cache.set(make("a"));
    cache.set(make("b"));
    cache.get("a"); // refresh a; b becomes the oldest
    cache.set(make("c"));
    expect(cache.has("a")).toBe(true);
    expect(cache.has("b")).toBe(false);
    expect(cache.has("c")).toBe(true);
    expect(cache.size).toBe(2);
  });
});

describe("comment payloads", () => {
  test("extracts unix-second timestamps and normalizes milliseconds", () => {
    const body = {
      total: 42,
      comments: [
        { create_time: 1_700_000_000 },
        { create_time: 1_700_000_000_123 },
        { create_time: "1700000000" },
        { create_time: 0 },
        { text: "no time" },
      ],
    };
    expect(extractCommentTimes(body)).toEqual([1_700_000_000, 1_700_000_000, 1_700_000_000]);
    expect(extractCommentTotal(body)).toBe(42);
    expect(extractCommentTimes({})).toEqual([]);
  });
});

describe("publish verdicts", () => {
  test("status_code 0 is the only success", () => {
    expect(isPublishSuccess({ status_code: 0 })).toBe(true);
    expect(isPublishSuccess({ status_code: "0" })).toBe(true);
    expect(isPublishSuccess({ status_code: 1 })).toBe(false);
    expect(isPublishSuccess({ status_code: 8, status_msg: "频繁" })).toBe(false);
    expect(isPublishSuccess({})).toBe(false);
    expect(isPublishSuccess(null)).toBe(false);
    expect(isPublishSuccess({ data: { status_code: 0 } })).toBe(false);
  });

  test("failure detail names the code and message", () => {
    expect(publishFailureDetail({ status_code: 8, status_msg: "操作频繁" })).toBe("status_code=8: 操作频繁");
    expect(publishFailureDetail({})).toBe("publish response had no status_code");
  });
});

describe("folder attachments", () => {
  test("picks a random image and rejects a folder without one", () => {
    const dir = mkdtempSync(join(tmpdir(), "tact-images-"));
    writeFileSync(join(dir, "a.png"), "x");
    writeFileSync(join(dir, "b.txt"), "x");
    writeFileSync(join(dir, "c.JPG"), "x");

    expect(resolveImagePath(dir, () => 0)).toBe(join(dir, "a.png"));
    expect(resolveImagePath(dir, () => 0.99)).toBe(join(dir, "c.JPG"));
    // A plain file is returned untouched.
    expect(resolveImagePath(join(dir, "a.png"))).toBe(join(dir, "a.png"));

    const empty = mkdtempSync(join(tmpdir(), "tact-empty-"));
    expect(() => resolveImagePath(empty)).toThrow();
  });
});
