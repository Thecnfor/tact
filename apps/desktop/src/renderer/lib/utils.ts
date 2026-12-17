/** Wire timestamps (from the sidecar and DB) are unix **seconds**. */
export function formatTimestamp(seconds: number | null | undefined): string {
  if (!seconds) return '-';
  const d = new Date(seconds * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatTimeOfDay(seconds: number | null | undefined): string {
  if (!seconds) return '--:--:--';
  // Tolerate millisecond payloads from older sidecar builds / replayed events.
  const ms = seconds > 100_000_000_000 ? seconds : seconds * 1000;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Elapsed wall clock between two unix-second stamps in the laizan wording:
 * `h小时m分钟` / `m分钟s秒` / `s秒`, or `运行中...` while ended is null.
 */
export function formatElapsed(startSeconds: number, endSeconds: number | null): string {
  if (endSeconds === null || endSeconds === undefined) return '运行中...';
  const total = Math.max(0, endSeconds - startSeconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}小时${minutes}分钟`;
  if (minutes > 0) return `${minutes}分钟${seconds}秒`;
  return `${seconds}秒`;
}

/** Backend sends rates as 0..1 floats; `NaN`/`Infinity` mean "no denominator yet". */
export function formatRate(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

/** RFC4122 v4 when the WebView exposes it, otherwise a collision-safe local id. */
export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Numeric inputs hand back `""`/`NaN` on clear; clamp instead of storing garbage. */
export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}
