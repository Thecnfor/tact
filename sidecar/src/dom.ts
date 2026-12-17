/**
 * Douyin DOM access. Every lookup is semantic and ordered; there is no
 * `nth-child` path anywhere, and the image button is found by `data-e2e`,
 * `aria-label`/`title` or icon class rather than by position.
 *
 * Each candidate gets a small budget; the first visible hit wins.
 */

import type { Locator, Page } from "patchright";
import { SELECTORS, VIDEO_ID_ATTR } from "./douyin.ts";

export const CANDIDATE_BUDGET_MS = 3_000;

export interface ResolveOptions {
  /** Per-candidate visibility budget. Defaults to CANDIDATE_BUDGET_MS. */
  budgetMs?: number;
  /** Require the element to be visible (default true). */
  visible?: boolean;
}

export function codedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/**
 * Try each CSS candidate in order. Returns the first locator that becomes
 * visible (or attached, when `visible: false`) within its own budget.
 */
export async function resolve(
  page: Page,
  specs: readonly string[] | undefined,
  opts: ResolveOptions = {},
): Promise<Locator | null> {
  if (!specs || specs.length === 0) return null;
  const budgetMs = opts.budgetMs ?? CANDIDATE_BUDGET_MS;
  for (const css of specs) {
    const locator = page.locator(css).first();
    try {
      if (opts.visible === false) {
        await locator.waitFor({ state: "attached", timeout: budgetMs });
      } else {
        await locator.waitFor({ state: "visible", timeout: budgetMs });
      }
      return locator;
    } catch {
      // Candidate missed its window; fall through to the next strategy.
    }
  }
  return null;
}

export interface ActiveVideo {
  vid: string;
  element: Locator;
}

/**
 * The currently playing video. Douyin can keep several feed nodes in the DOM,
 * so the visible one carrying a `data-e2e-vid` wins (checked newest-first).
 */
export async function readActiveVideo(page: Page): Promise<ActiveVideo | null> {
  const all = page.locator(SELECTORS.activeVideo[0]);
  const count = await all.count().catch(() => 0);
  for (let index = count - 1; index >= 0; index -= 1) {
    const element = all.nth(index);
    if (!(await element.isVisible().catch(() => false))) continue;
    const vid = (await element.getAttribute(VIDEO_ID_ATTR, { timeout: 1_000 }).catch(() => null))?.trim() ?? "";
    if (vid.length > 0) return { vid, element };
  }
  return null;
}

async function firstText(root: Page | Locator, specs: readonly string[]): Promise<string> {
  for (const css of specs) {
    const locator = root.locator(css).first();
    try {
      if ((await locator.count()) === 0) continue;
      const text = (await locator.innerText({ timeout: 1_000 })).trim();
      if (text.length > 0) return text;
    } catch {
      // Empty or detached: try the next strategy.
    }
  }
  return "";
}

async function firstTexts(root: Page | Locator, specs: readonly string[]): Promise<string[]> {
  for (const css of specs) {
    const locator = root.locator(css);
    try {
      if ((await locator.count()) === 0) continue;
      const texts = (await locator.allInnerTexts()).map((t) => t.trim()).filter((t) => t.length > 0);
      if (texts.length > 0) return texts;
    } catch {
      // try the next strategy
    }
  }
  return [];
}

export interface VideoDomMeta {
  author: string;
  desc: string;
  tags: string[];
}

/**
 * Metadata rendered in the DOM for the active video. This is the fallback for
 * the first screen, whose payload never travels through `tab/feed`.
 */
export async function readVideoDomMeta(page: Page, element: Locator): Promise<VideoDomMeta> {
  const author = (await firstText(element, SELECTORS.author)) || (await firstText(page, SELECTORS.author));
  const desc = (await firstText(element, SELECTORS.desc)) || (await firstText(page, SELECTORS.desc));
  const scopedTags = await firstTexts(element, SELECTORS.tags);
  const domTags = scopedTags.length > 0 ? scopedTags : await firstTexts(page, SELECTORS.tags);
  // The first screen renders hashtags as plain text inside the description
  // rather than as link nodes; recover them so tag matchers work without XHR.
  const tags = domTags.length > 0 ? domTags : hashtagsFromDesc(desc);
  return { author, desc, tags };
}

function hashtagsFromDesc(desc: string): string[] {
  const out: string[] = [];
  for (const match of desc.matchAll(/#([^#\s]+)/g)) {
    const tag = match[1]?.trim() ?? "";
    if (tag.length > 0 && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/**
 * Focus the comment composer: click the container, then verify the caret landed
 * in an editable and click the editor itself when it did not. Returns the
 * editor locator, or null when neither the container nor the editor resolved.
 */
export async function focusComposer(page: Page): Promise<Locator | null> {
  const container = await resolve(page, SELECTORS.commentInput, { budgetMs: 3_000 });
  if (!container) return null;
  await container.click({ timeout: 5_000 }).catch(() => undefined);

  const focused = await page
    .evaluate(() => {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) return false;
      return active.isContentEditable || active.tagName === "TEXTAREA" || active.tagName === "INPUT";
    })
    .catch(() => false);
  if (focused) return container;

  const editor = await resolve(page, SELECTORS.commentEditor, { budgetMs: 1_000 });
  if (editor) await editor.click({ timeout: 5_000 }).catch(() => undefined);
  return editor ?? container;
}

/** `#videoSideCard.clientWidth > 0` means the comment panel is open. */
export async function isPanelOpen(page: Page): Promise<boolean> {
  try {
    return await page.evaluate((selector) => {
      const panel = document.querySelector(selector);
      return panel instanceof HTMLElement && panel.clientWidth > 0;
    }, SELECTORS.commentPanel);
  } catch {
    return false;
  }
}

/**
 * Open the comment panel with the site's `x` shortcut.
 *
 * `x` is a toggle, so a panel left open by a previous attempt is closed first;
 * otherwise the press would shut it and no `comment/list` request would fire.
 * The caller arms its listener before calling this.
 */
export async function openPanel(page: Page): Promise<void> {
  if (await isPanelOpen(page)) await closePanel(page);
  await page.keyboard.press("x");
}

/**
 * Close the comment panel: `x` first, then the comment icon button when the
 * side card is still laid out (the shortcut is ignored while a field has focus).
 *
 * `x` is a toggle, so it is only pressed when the panel is actually open —
 * otherwise closing a panel that was never opened would open it.
 */
export async function closePanel(page: Page, onFallback?: () => void): Promise<boolean> {
  if (!(await isPanelOpen(page))) return true;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.()).catch(() => undefined);
  await page.keyboard.press("x").catch(() => undefined);
  await new Promise<void>((r) => setTimeout(r, 400));
  if (!(await isPanelOpen(page))) return true;

  onFallback?.();
  const icon = await resolve(page, SELECTORS.commentIcon, { budgetMs: 1_000 });
  if (icon) await icon.click({ timeout: 2_000 }).catch(() => undefined);
  await new Promise<void>((r) => setTimeout(r, 400));
  return !(await isPanelOpen(page));
}

/**
 * Whether the page is the captcha interstitial rather than the feed. Detected by
 * the verification iframe, so it does not depend on the page title's language.
 *
 * Douyin keeps a hidden `rmc-nocaptcha` iframe mounted on every page, so mere
 * presence is not a challenge; the frame has to be visibly laid out.
 */
export async function captchaPageVisible(page: Page): Promise<boolean> {
  try {
    return await page.evaluate((selectors) => {
      const visible = (element: Element): boolean => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const style = getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
      };
      return selectors.some((css) =>
        Array.from(document.querySelectorAll(css)).some((element) => visible(element)),
      );
    }, SELECTORS.captchaFrame);
  } catch {
    return false;
  }
}

/** Whether the human-verification overlay is on screen. */
export async function verifyPanelVisible(page: Page): Promise<boolean> {
  const panel = await resolve(page, SELECTORS.verifyPanel, { budgetMs: 1_000 });
  if (!panel) return false;
  return panel.isVisible({ timeout: 500 }).catch(() => false);
}

/**
 * Wait for the verification overlay to disappear, polling every `pollMs`.
 * Returns true when it cleared inside `handoffMs`.
 */
export async function waitVerifyGone(page: Page, handoffMs: number, pollMs = 500): Promise<boolean> {
  const deadline = Date.now() + handoffMs;
  while (Date.now() < deadline) {
    if (!(await verifyPanelVisible(page))) return true;
    await new Promise<void>((r) => setTimeout(r, pollMs));
  }
  return !(await verifyPanelVisible(page));
}
