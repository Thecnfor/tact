import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const DEFAULT_WINDOW_WIDTH = 1600;
export const DEFAULT_WINDOW_HEIGHT = 1000;
export const MIN_WINDOW_WIDTH = 960;
export const MIN_WINDOW_HEIGHT = 640;

export interface DisplayWorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

const WindowStateSchema = z.object({
  width: z.number().int().finite(),
  height: z.number().int().finite(),
  x: z.number().int().finite().optional(),
  y: z.number().int().finite().optional(),
  isMaximized: z.boolean().optional(),
});

export type PersistedWindowState = z.infer<typeof WindowStateSchema>;

export interface ResolvedWindowBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized: boolean;
}

function intersectionArea(a: DisplayWorkArea, b: DisplayWorkArea): number {
  const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return xOverlap * yOverlap;
}

function pickDisplay(
  displays: readonly DisplayWorkArea[],
  candidate?: Partial<DisplayWorkArea>,
): DisplayWorkArea | undefined {
  if (displays.length === 0) return undefined;
  if (
    candidate &&
    typeof candidate.x === 'number' &&
    typeof candidate.y === 'number' &&
    typeof candidate.width === 'number' &&
    typeof candidate.height === 'number'
  ) {
    const rect: DisplayWorkArea = {
      x: candidate.x,
      y: candidate.y,
      width: candidate.width,
      height: candidate.height,
    };
    let best: DisplayWorkArea | undefined;
    let bestArea = 0;
    for (const d of displays) {
      const area = intersectionArea(rect, d);
      if (area > bestArea) {
        bestArea = area;
        best = d;
      }
    }
    if (best) return best;
  }
  return displays[0];
}

/** Clamp persisted window dimensions & coordinates inside an active display work area. */
export function clampWindowBounds(
  saved: Partial<PersistedWindowState> | null | undefined,
  displays: readonly DisplayWorkArea[],
): ResolvedWindowBounds {
  const rawWidth = typeof saved?.width === 'number' ? Math.round(saved.width) : DEFAULT_WINDOW_WIDTH;
  const rawHeight = typeof saved?.height === 'number' ? Math.round(saved.height) : DEFAULT_WINDOW_HEIGHT;
  const isMaximized = Boolean(saved?.isMaximized);

  const display = pickDisplay(displays, {
    x: saved?.x,
    y: saved?.y,
    width: rawWidth,
    height: rawHeight,
  });

  const maxW = display ? Math.max(MIN_WINDOW_WIDTH, display.width) : Number.MAX_SAFE_INTEGER;
  const maxH = display ? Math.max(MIN_WINDOW_HEIGHT, display.height) : Number.MAX_SAFE_INTEGER;
  const width = Math.min(Math.max(rawWidth, MIN_WINDOW_WIDTH), maxW);
  const height = Math.min(Math.max(rawHeight, MIN_WINDOW_HEIGHT), maxH);

  if (!display || typeof saved?.x !== 'number' || typeof saved?.y !== 'number') {
    return { width, height, isMaximized };
  }

  const maxX = display.x + Math.max(0, display.width - width);
  const maxY = display.y + Math.max(0, display.height - height);
  const x = Math.min(Math.max(Math.round(saved.x), display.x), maxX);
  const y = Math.min(Math.max(Math.round(saved.y), display.y), maxY);
  return { width, height, x, y, isMaximized };
}

export function loadWindowState(
  filePath: string,
  displays: readonly DisplayWorkArea[],
): ResolvedWindowBounds {
  try {
    if (!fs.existsSync(filePath)) return clampWindowBounds(undefined, displays);
    const parsed = WindowStateSchema.safeParse(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    return clampWindowBounds(parsed.success ? parsed.data : undefined, displays);
  } catch {
    return clampWindowBounds(undefined, displays);
  }
}

export function saveWindowState(filePath: string, state: PersistedWindowState): void {
  const parsed = WindowStateSchema.safeParse(state);
  if (!parsed.success) return;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(parsed.data, null, 2), 'utf8');
  } catch {
    /* Persist failure must never block closing or resizing the window. */
  }
}
