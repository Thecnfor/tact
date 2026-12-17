import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Single source of truth for every environment variable the host reads.
 * Business modules must go through `getTactEnv()`; `pnpm arch:check` enforces it.
 */

const BinaryToggleSchema = z.enum(['0', '1']);

export const TactEnvSchema = z.object({
  // Runtime paths
  TACT_DATA_HOME: z.string().optional(),
  TACT_REPO_ROOT: z.string().optional(),
  TACT_RESOURCE_ROOT: z.string().optional(),
  TACT_APP_VERSION: z.string().optional(),
  ELECTRON_RENDERER_URL: z.string().optional(),

  // Dev / debug switches
  TACT_DEBUG: BinaryToggleSchema.default('0'),
  TACT_DEVTOOLS: BinaryToggleSchema.default('0'),

  // Smoke / CI
  TACT_SMOKE: BinaryToggleSchema.default('0'),
  TACT_SMOKE_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
});

export type TactEnv = z.infer<typeof TactEnvSchema>;

let cachedEnv: TactEnv | null = null;

/** Empty strings count as unset so a blank `.env` line cannot fail enum checks. */
function normalizeRawEnv(
  raw: NodeJS.ProcessEnv | Record<string, string | undefined>,
): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim().length > 0) {
      clean[key] = value.trim();
    }
  }
  return clean;
}

export function parseTactEnv(
  raw: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): TactEnv {
  return TactEnvSchema.parse(normalizeRawEnv(raw));
}

export function getTactEnv(): TactEnv {
  if (!cachedEnv) {
    cachedEnv = parseTactEnv(process.env);
  }
  return cachedEnv;
}

export function resetTactEnvCache(): void {
  cachedEnv = null;
}

/** Load `<dir>/.env` without overriding variables already set by the launcher. */
export function loadDotEnv(dir: string): void {
  const envFile = path.join(dir, '.env');
  if (!fs.existsSync(envFile)) return;
  for (const raw of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].trim();
    }
  }
  resetTactEnvCache();
}

/** Sensitive environment variable names (for diagnostics redaction). */
export const SECRET_ENV_KEYS = ['TACT_SMOKE_TOKEN'] as const;

/** Child-process environment: inherit the launcher env plus explicit overrides. */
export function childProcessEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { ...process.env, ...extra };
}

/** Non-secret UI runtime flags (never includes tokens or keys). */
export function extractUiFlags(env: TactEnv = getTactEnv()): {
  profile: string;
  debug: boolean;
  smoke: boolean;
} {
  return {
    profile: env.ELECTRON_RENDERER_URL ? 'dev' : 'prod',
    debug: env.TACT_DEBUG === '1',
    smoke: env.TACT_SMOKE === '1',
  };
}
