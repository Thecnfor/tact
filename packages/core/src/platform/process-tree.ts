import { type ChildProcess, type SpawnOptions, spawn, spawnSync } from 'node:child_process';
import { AppError } from '../errors.js';

/**
 * Child-process containment: one guard per spawned tree.
 *
 * - Unix: the child leads its own process group (`detached: true` on POSIX);
 *   `killTree` signals the group with SIGKILL so grandchildren die with it.
 * - Windows: `taskkill /T /F /PID <pid>` terminates the whole tree (children
 *   spawned by Chromium's browser process); direct `child.kill()` is the fallback.
 */

function spawnProcess(command: string, args: string[], options: SpawnOptions): ChildProcess {
  if (options.detached && process.platform === 'win32') {
    return spawn(command, args, { ...options, detached: false, windowsHide: true });
  }
  return spawn(command, args, options);
}

export class ProcessGuard {
  readonly child: ChildProcess;
  private killed = false;

  private constructor(child: ChildProcess) {
    this.child = child;
  }

  static spawn(command: string, args: string[] = [], options: SpawnOptions = {}): ProcessGuard {
    const child = spawnProcess(command, args, {
      ...options,
      detached: process.platform !== 'win32',
      stdio: options.stdio ?? ['pipe', 'pipe', 'pipe'],
    });
    return new ProcessGuard(child);
  }

  static fromChild(child: ChildProcess): ProcessGuard {
    return new ProcessGuard(child);
  }

  get pid(): number | null {
    return this.child.pid ?? null;
  }

  /** Wait for the child to exit (never rejects on non-zero exit codes). */
  wait(): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
    if (this.child.exitCode !== null || this.child.signalCode !== null) {
      return Promise.resolve({ code: this.child.exitCode, signal: this.child.signalCode });
    }
    return new Promise((resolve) => {
      this.child.once('exit', (code, signal) => resolve({ code, signal }));
      this.child.once('error', () => resolve({ code: null, signal: null }));
    });
  }

  /** Kill the entire process tree. Idempotent; safe to call after exit. */
  killTree(): void {
    if (this.killed) return;
    this.killed = true;
    const pid = this.child.pid;
    if (process.platform === 'win32') {
      if (pid) {
        try {
          spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
        } catch {
          // fall through to direct kill
        }
      }
      try {
        this.child.kill('SIGKILL');
      } catch {
        // already gone
      }
      return;
    }
    if (!pid) return;
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      // ESRCH: already gone
    }
    try {
      this.child.kill('SIGKILL');
    } catch {
      // already gone
    }
  }

  /** Kill the tree, then wait up to 5s for the direct child to be reaped. */
  async shutdown(): Promise<void> {
    this.killTree();
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        console.warn('[tact] child did not exit within 5s');
        finish();
      }, 5_000);
      this.wait().then(finish);
      if (this.child.exitCode !== null || this.child.signalCode !== null) finish();
    });
  }
}

/**
 * Terminate a `utilityProcess`-shaped child tree (Electron main shutdown path).
 * Accepts the minimal `{ pid }` surface so the desktop package can pass Electron
 * UtilityProcess objects without importing Electron types here.
 */
export async function terminateProcessTree(child: {
  pid?: number;
  kill: () => boolean | undefined;
}): Promise<void> {
  const pid = child.pid;
  if (pid) {
    if (process.platform === 'win32') {
      try {
        spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } catch {
        // best effort
      }
    } else {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // not a group leader; direct kill below
      }
    }
  }
  try {
    child.kill();
  } catch {
    // already dead
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
}

/** Spawn helper that wraps spawn errors as `E_IO`. */
export function spawnGuarded(command: string, args: string[] = [], options: SpawnOptions = {}): ProcessGuard {
  if (!command) throw new AppError('E_IO', 'empty executable path');
  return ProcessGuard.spawn(command, args, options);
}
