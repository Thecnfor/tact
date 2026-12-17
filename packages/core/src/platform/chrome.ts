import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ChromeCandidate } from '@tact/contracts';

/**
 * Chrome / Chromium detection for the three desktop platforms.
 * Every candidate is returned with an `exists` flag; duplicates collapse to the
 * first label that found them (case-insensitive path comparison).
 */

export function detect(): ChromeCandidate[] {
  const raw: Array<[string, string]> = [];
  if (process.platform === 'win32') windowsCandidates(raw);
  else if (process.platform === 'darwin') macosCandidates(raw);
  else linuxCandidates(raw);

  const out: ChromeCandidate[] = [];
  const seen: string[] = [];
  for (const [file, label] of raw) {
    if (seen.some((s) => s.toLowerCase() === file.toLowerCase())) continue;
    seen.push(file);
    out.push({ path: file, label, exists: isFile(file) });
  }
  return out;
}

export function detectFirstExisting(): string | null {
  return detect().find((c) => c.exists)?.path ?? null;
}

/** `true` when the path points at an executable file. */
export function isExecutable(filePath: string): boolean {
  return isFile(filePath);
}

function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

// Windows: registry App Paths\chrome.exe, then Program Files layouts.
function windowsCandidates(out: Array<[string, string]>): void {
  const hives = ['HKEY_CURRENT_USER', 'HKEY_LOCAL_MACHINE'];
  const subkey = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe';
  for (const hive of hives) {
    const value = regQueryDefault(`${hive}\\${subkey}`);
    if (value) out.push([value, `Google Chrome (${hive})`]);
  }
  for (const envName of ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA']) {
    const base = process.env[envName];
    if (!base) continue;
    out.push([
      path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      `Google Chrome (${envName})`,
    ]);
    out.push([path.join(base, 'Chromium', 'Application', 'chrome.exe'), `Chromium (${envName})`]);
    out.push([
      path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      `Microsoft Edge (${envName})`,
    ]);
  }
}

function regQueryDefault(key: string): string | null {
  try {
    const result = spawnSyncSafe('reg', ['query', key, '/ve']);
    if (result === null) return null;
    for (const rawLine of result.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line.startsWith('(Default)')) continue;
      const idx = line.indexOf('REG_SZ');
      if (idx < 0) return null;
      const value = line.slice(idx + 'REG_SZ'.length).trim();
      if (value) return value.replace(/^"|"$/g, '');
    }
  } catch {
    // registry unavailable (non-Windows host)
  }
  return null;
}

function spawnSyncSafe(file: string, args: string[]): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const res = spawnSync(file, args, {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (res.status !== 0) return null;
    return res.stdout;
  } catch {
    return null;
  }
}

function macosCandidates(out: Array<[string, string]>): void {
  const apps: Array<[string, string]> = [
    ['Google Chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    ['Chromium', '/Applications/Chromium.app/Contents/MacOS/Chromium'],
    ['Microsoft Edge', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    ['Google Chrome Canary', '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary'],
  ];
  for (const [label, file] of apps) out.push([file, label]);
  const home = process.env.HOME;
  if (home) {
    out.push([
      path.join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
      'Google Chrome (user)',
    ]);
    out.push([path.join(home, 'Applications/Chromium.app/Contents/MacOS/Chromium'), 'Chromium (user)']);
  }
}

function linuxCandidates(out: Array<[string, string]>): void {
  const binaries: Array<[string, string]> = [
    ['google-chrome-stable', 'Google Chrome (stable)'],
    ['google-chrome', 'Google Chrome'],
    ['chromium', 'Chromium'],
    ['chromium-browser', 'Chromium (snap/deb)'],
    ['microsoft-edge', 'Microsoft Edge'],
  ];
  for (const [binary, label] of binaries) {
    const found = which(binary);
    if (found) out.push([found, label]);
  }
  out.push(['/snap/bin/chromium', 'Chromium (snap)']);
}

function which(binary: string): string | null {
  const pathEnv = process.env.PATH;
  if (!pathEnv) return null;
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, binary);
    if (isFile(candidate)) return candidate;
  }
  return null;
}
