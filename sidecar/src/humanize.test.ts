import { describe, expect, test } from "bun:test";
import { Humanizer, createRng, randomInt } from "./humanize.ts";

describe("seeded rng", () => {
  test("same seed reproduces the same sequence", () => {
    const a = createRng(42);
    const b = createRng(42);
    const left = Array.from({ length: 8 }, () => a());
    const right = Array.from({ length: 8 }, () => b());
    expect(left).toEqual(right);
  });

  test("values stay in [0,1)", () => {
    const rng = createRng(7);
    for (let i = 0; i < 500; i += 1) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  test("randomInt is inclusive and in range", () => {
    const rng = createRng(11);
    const seen = new Set<number>();
    for (let i = 0; i < 400; i += 1) {
      const value = randomInt(rng, 100, 300);
      expect(value).toBeGreaterThanOrEqual(100);
      expect(value).toBeLessThanOrEqual(300);
      seen.add(value);
    }
    expect(seen.size).toBeGreaterThan(1);
    expect(randomInt(createRng(1), 5, 5)).toBe(5);
    const swapped = randomInt(createRng(1), 9, 2);
    expect(swapped).toBeGreaterThanOrEqual(2);
    expect(swapped).toBeLessThanOrEqual(9);
  });
});

describe("humanizer pacing", () => {
  test("pause honours the requested window", async () => {
    const humanizer = new Humanizer(createRng(3));
    for (let i = 0; i < 5; i += 1) {
      const started = Date.now();
      const waited = await humanizer.pause(10, 25);
      const elapsed = Date.now() - started;
      expect(waited).toBeGreaterThanOrEqual(10);
      expect(waited).toBeLessThanOrEqual(25);
      expect(elapsed).toBeGreaterThanOrEqual(9);
    }
  });
});
