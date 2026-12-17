import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getTactEnv } from './env.js';

/** Data directory name under the platform app-data root. */
export const DATA_DIR_NAME = 'tact';

export interface AppPathsInit {
  dataDir: string;
  sidecarPath: string | null;
  repoRoot: string;
  resourceRoot?: string;
}

export class AppPaths {
  readonly dataDir: string;
  readonly dbPath: string;
  readonly profilesDir: string;
  readonly secretsDir: string;
  readonly sidecarPath: string | null;
  readonly repoRoot: string;

  constructor(init: AppPathsInit) {
    this.dataDir = init.dataDir;
    this.dbPath = path.join(init.dataDir, 'tact.db');
    this.profilesDir = path.join(init.dataDir, 'profiles');
    this.secretsDir = path.join(init.dataDir, 'secrets');
    this.sidecarPath = init.sidecarPath;
    this.repoRoot = init.repoRoot;
  }

  /** Per-account Chrome profile directory (isolated cookies/storage). */
  profileDir(accountId: string): string {
    return path.join(this.profilesDir, accountId);
  }

  ensureDirs(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.profilesDir, { recursive: true });
    fs.mkdirSync(this.secretsDir, { recursive: true });
  }

  sidecarPresent(): boolean {
    return Boolean(this.sidecarPath && isFile(this.sidecarPath));
  }
}

export function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** Host target triple used for `tact-sidecar-{triple}[.exe]` artifacts. */
export function hostTargetTriple(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string {
  const cpu = arch === 'x64' ? 'x86_64' : arch === 'arm64' ? 'aarch64' : arch;
  if (platform === 'win32') return `${cpu}-pc-windows-msvc`;
  if (platform === 'darwin') return `${cpu}-apple-darwin`;
  return `${cpu}-unknown-linux-gnu`;
}

export function sidecarFileName(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string {
  const ext = platform === 'win32' ? '.exe' : '';
  return `tact-sidecar-${hostTargetTriple(platform, arch)}${ext}`;
}

export interface LocateSidecarOptions {
  repoRoot: string;
  resourceRoot?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  exists?: (candidate: string) => boolean;
}

/**
 * Locate the bundled sidecar binary: packaged resources first, then dev outputs.
 * Returns `null` when nothing exists so RuntimeInfo can surface the absence.
 */
export function locateSidecar(opts: LocateSidecarOptions): string | null {
  const exists = opts.exists ?? isFile;
  const file = sidecarFileName(opts.platform, opts.arch);
  const candidates: string[] = [];
  if (opts.resourceRoot) {
    candidates.push(
      path.join(opts.resourceRoot, 'build', 'bin', file),
      path.join(opts.resourceRoot, 'binaries', file),
      path.join(opts.resourceRoot, file),
    );
  }
  if (opts.repoRoot) {
    candidates.push(path.join(opts.repoRoot, 'build', 'bin', file));
  }
  return candidates.find(exists) ?? null;
}

/** Resolve the data directory: explicit arg > TACT_DATA_HOME > `~/.tact`. */
export function resolveDataHome(explicit?: string): string {
  if (explicit?.trim()) return path.resolve(explicit.trim());
  const env = getTactEnv();
  if (env.TACT_DATA_HOME) return path.resolve(env.TACT_DATA_HOME);
  return path.join(os.homedir(), `.${DATA_DIR_NAME}`);
}

export type DataSubdir = 'profiles' | 'secrets' | 'chrome-test';

/** Ensure flat layout directories exist (idempotent). */
export function ensureDataLayout(dataDir: string): string {
  fs.mkdirSync(dataDir, { recursive: true });
  for (const sub of ['profiles', 'secrets'] as const) {
    fs.mkdirSync(path.join(dataDir, sub), { recursive: true });
  }
  return dataDir;
}

/** Read JSON state file; returns fallback when missing/corrupt instead of throwing. */
export function readJsonState<T>(file: string, fallback: T): T {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Atomic JSON write: temp file + rename so crashes never leave a half file. */
export function writeJsonState(file: string, value: unknown): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}
