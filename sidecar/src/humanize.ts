/**
 * Human-ish input pacing: per-character delays, occasional long pauses, smooth
 * scrolling. Deterministic when seeded, so tests can assert timings.
 *
 * Nothing here is target-specific: the defaults match the reference
 * specification (100–300 ms per character, 10% chance of an extra 300–800 ms
 * pause) and every caller may override them.
 */

import type { Page } from "patchright";

/** Uniform [0,1) generator. */
export type Rng = () => number;

/** mulberry32 — small, fast, seedable. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, Math.max(0, ms));
  return promise;
}

/** Inclusive integer in [min, max]. */
export function randomInt(rng: Rng, min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  if (hi <= lo) return lo;
  return lo + Math.floor(rng() * (hi - lo + 1));
}

export interface TypeOptions {
  /** Per-character delay range, ms. Defaults to 100–300. */
  minDelayMs?: number;
  maxDelayMs?: number;
  /** Probability of an extra long pause after a character. Defaults to 0.1. */
  pauseChance?: number;
  /** Extra pause range, ms. Defaults to 300–800. */
  minPauseMs?: number;
  maxPauseMs?: number;
}

export class Humanizer {
  rng: Rng;

  constructor(rng: Rng = Math.random) {
    this.rng = rng;
  }

  randomInt(min: number, max: number): number {
    return randomInt(this.rng, min, max);
  }

  /** Random pause in [minMs, maxMs]; returns the actual delay. */
  async pause(minMs: number, maxMs: number): Promise<number> {
    const ms = this.randomInt(minMs, maxMs);
    await sleep(ms);
    return ms;
  }

  /**
   * Type into whatever already has focus, one character at a time. Used for the
   * Douyin composer, which must be clicked (not focused) before typing.
   */
  async typeKeystrokes(page: Page, text: string, opts: TypeOptions = {}): Promise<void> {
    const minDelay = opts.minDelayMs ?? 100;
    const maxDelay = opts.maxDelayMs ?? 300;
    const pauseChance = opts.pauseChance ?? 0.1;
    const minPause = opts.minPauseMs ?? 300;
    const maxPause = opts.maxPauseMs ?? 800;

    for (const ch of Array.from(text)) {
      await page.keyboard.type(ch);
      await sleep(this.randomInt(minDelay, maxDelay));
      if (this.rng() < pauseChance) {
        await sleep(this.randomInt(minPause, maxPause));
      }
    }
  }
}

/** Shared humanizer used by the workflow. */
export const defaultHumanizer = new Humanizer();
