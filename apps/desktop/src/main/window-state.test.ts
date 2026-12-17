import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clampWindowBounds,
  DEFAULT_WINDOW_HEIGHT,
  DEFAULT_WINDOW_WIDTH,
  type DisplayWorkArea,
  loadWindowState,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  saveWindowState,
} from './window-state.js';

const PRIMARY_1080P: DisplayWorkArea = { x: 0, y: 0, width: 1920, height: 1040 };
const SECONDARY_RIGHT: DisplayWorkArea = { x: 1920, y: 0, width: 1440, height: 900 };

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('clampWindowBounds', () => {
  it('uses desktop defaults clamped cleanly when no saved state exists', () => {
    expect(clampWindowBounds(undefined, [PRIMARY_1080P])).toEqual({
      width: DEFAULT_WINDOW_WIDTH,
      height: DEFAULT_WINDOW_HEIGHT,
      isMaximized: false,
    });
  });

  it('enforces 960x640 minimum dimensions and clamps oversized sizes to workArea', () => {
    const tiny = clampWindowBounds({ width: 400, height: 300, x: 20, y: 20 }, [PRIMARY_1080P]);
    expect(tiny.width).toBe(MIN_WINDOW_WIDTH);
    expect(tiny.height).toBe(MIN_WINDOW_HEIGHT);

    const smallScreen: DisplayWorkArea = { x: 0, y: 0, width: 1280, height: 760 };
    const oversized = clampWindowBounds({ width: 1800, height: 1100, x: 0, y: 0 }, [smallScreen]);
    expect(oversized.width).toBe(1280);
    expect(oversized.height).toBe(760);
  });

  it('pulls offscreen coordinates back onto the matched display', () => {
    const clamped = clampWindowBounds(
      { width: 1100, height: 700, x: 5000, y: -200, isMaximized: true },
      [PRIMARY_1080P, SECONDARY_RIGHT],
    );
    expect(clamped).toEqual({
      width: 1100,
      height: 700,
      x: 1920 - 1100,
      y: 0,
      isMaximized: true,
    });
  });

  it('preserves valid bounds on a secondary monitor', () => {
    const restored = clampWindowBounds(
      { width: 1000, height: 700, x: 2000, y: 50 },
      [PRIMARY_1080P, SECONDARY_RIGHT],
    );
    expect(restored).toEqual({
      width: 1000,
      height: 700,
      x: 2000,
      y: 50,
      isMaximized: false,
    });
  });
});

describe('loadWindowState / saveWindowState', () => {
  it('round-trips persisted window state and tolerates malformed files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tact-win-state-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'window-state.json');

    saveWindowState(filePath, { width: 1200, height: 780, x: 100, y: 60, isMaximized: false });
    expect(loadWindowState(filePath, [PRIMARY_1080P])).toEqual({
      width: 1200,
      height: 780,
      x: 100,
      y: 60,
      isMaximized: false,
    });

    fs.writeFileSync(filePath, '{bad-json', 'utf8');
    expect(loadWindowState(filePath, [PRIMARY_1080P])).toEqual({
      width: DEFAULT_WINDOW_WIDTH,
      height: DEFAULT_WINDOW_HEIGHT,
      isMaximized: false,
    });
  });
});
