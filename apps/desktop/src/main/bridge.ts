import path from 'node:path';
import { RPCHandler } from '@orpc/server/message-port';
import { RPC_CHANNELS, RPC_EVENT_NAMES } from '@tact/contracts';
import { type SecretStore, terminateProcessTree } from '@tact/core';
import type { MessagePortMain, UtilityProcess, WebContents } from 'electron';
import { MessageChannelMain, utilityProcess } from 'electron';
import { mainHostRouter } from './host-router.js';

export interface DesktopBridge {
  connectRendererPort(contents: WebContents, port: MessagePortMain): void;
  shutdown(): Promise<void>;
}

export interface DesktopBridgeOptions {
  repoRoot: string;
  dataHome: string;
  secrets: SecretStore;
  chromeSelect?: () => Promise<string | null>;
}

const SHUTDOWN_GRACE_MS = 70_000;
const RESTART_BASE_MS = 250;
const RESTART_MAX_MS = 5_000;

export function startDesktopBridge(opts: DesktopBridgeOptions): DesktopBridge {
  const utilityEntry = path.join(import.meta.dirname, 'utility.mjs');

  let utility: UtilityProcess | null = null;
  let utilityReady = false;
  let hostPort: MessagePortMain | null = null;
  let lastRenderer: WebContents | null = null;
  let pendingRendererPort: MessagePortMain | null = null;
  let restartTimer: NodeJS.Timeout | null = null;
  let restartAttempt = 0;
  let shuttingDown = false;

  const hostHandler = new RPCHandler(mainHostRouter);

  const notifyRenderer = (status: 'ready' | 'restarting'): void => {
    const contents = lastRenderer;
    if (!contents || contents.isDestroyed()) return;
    try {
      contents.send(RPC_CHANNELS.bridgeStatus, { status });
    } catch {
      /* window destroyed */
    }
  };

  const forwardEvent = (name: string, payload: unknown): void => {
    if (!(RPC_EVENT_NAMES as readonly string[]).includes(name)) return;
    const contents = lastRenderer;
    if (!contents || contents.isDestroyed()) return;
    try {
      contents.send(RPC_CHANNELS.events, { name, payload });
    } catch {
      /* window destroyed */
    }
  };

  const forwardPortToUtility = (port: MessagePortMain): void => {
    if (!utility || !utilityReady) {
      pendingRendererPort?.close();
      pendingRendererPort = port;
      return;
    }
    utility.postMessage({ kind: 'renderer-port' }, [port]);
  };

  const connectRendererPort = (contents: WebContents, port: MessagePortMain): void => {
    lastRenderer = contents;
    forwardPortToUtility(port);
  };

  const spawn = (): void => {
    const hostChannel = new MessageChannelMain();
    const child = utilityProcess.fork(utilityEntry, [], {
      env: {
        ...process.env,
        TACT_REPO_ROOT: opts.repoRoot,
        TACT_DATA_HOME: opts.dataHome,
      },
      stdio: 'ignore',
    });
    utility = child;

    hostPort = hostChannel.port2;
    hostHandler.upgrade(hostPort as unknown as Parameters<typeof hostHandler.upgrade>[0], {
      context: {
        secrets: opts.secrets,
        chromeSelect: opts.chromeSelect ?? (async () => null),
      },
    });
    hostPort.start();

    child.on('message', (message: unknown) => {
      const msg = message as { kind?: string; name?: unknown; payload?: unknown } | null;
      if (msg?.kind === 'ready') {
        utilityReady = true;
        restartAttempt = 0;
        if (pendingRendererPort) {
          const p = pendingRendererPort;
          pendingRendererPort = null;
          forwardPortToUtility(p);
        }
        notifyRenderer('ready');
        return;
      }
      if (msg?.kind === 'event' && typeof msg.name === 'string') {
        forwardEvent(msg.name, msg.payload);
      }
    });

    child.on('error', (type, location, report) => {
      console.error(`[tact] utilityProcess fatal error (${type} @ ${location}):\n${report}`);
    });

    child.on('exit', () => {
      utilityReady = false;
      hostPort?.close();
      hostPort = null;
      if (utility === child) utility = null;
      if (shuttingDown) return;
      scheduleRestart();
    });

    child.postMessage({ kind: 'hello' }, [hostChannel.port1]);
  };

  const scheduleRestart = (): void => {
    if (shuttingDown || restartTimer) return;
    notifyRenderer('restarting');
    const delay = Math.min(RESTART_MAX_MS, RESTART_BASE_MS * 2 ** restartAttempt);
    restartAttempt += 1;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (shuttingDown) return;
      try {
        spawn();
      } catch (err) {
        console.error('[tact] utilityProcess restart failed:', err);
        scheduleRestart();
      }
    }, delay);
  };

  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    pendingRendererPort?.close();
    pendingRendererPort = null;
    const child = utility;
    if (child) {
      child.postMessage({ kind: 'shutdown' });
      let exited = false;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          void terminateProcessTree(child).finally(resolve);
        }, SHUTDOWN_GRACE_MS);
        child.once('exit', () => {
          exited = true;
          clearTimeout(timer);
          resolve();
        });
      });
      if (!exited) await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    hostPort?.close();
    hostPort = null;
    utility = null;
  };

  spawn();

  return { connectRendererPort, shutdown };
}
