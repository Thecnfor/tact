import fs from 'node:fs';
import path from 'node:path';
import { getTactEnv } from './config/env.js';
import { AppPaths, locateSidecar, resolveDataHome } from './config/paths.js';
import { closeDb, openDb } from './db/index.js';
import { failOrphans } from './db/jobs.js';
import { EventHub } from './events.js';
import { FileSecretStore, type SecretStore } from './secrets/secret-store.js';
import { AppRuntime, hydrateRuntime } from './state.js';

export interface CreateRuntimeOptions {
  repoRoot: string;
  dataHome?: string;
  resourceRoot?: string;
  secretStore?: SecretStore;
  events?: EventHub;
  version?: string;
  debug?: boolean;
  chromeSelect?: () => Promise<string | null>;
}

export interface ShutdownableRuntime {
  runtime: AppRuntime;
  shutdown(): Promise<void>;
}

/**
 * Build the shared runtime: directories, database schema + orphan recovery,
 * secrets, sidecar discovery and persisted preference hydration.
 */
export async function createTactRuntime(options: CreateRuntimeOptions): Promise<ShutdownableRuntime> {
  const env = getTactEnv();
  const dataHome = resolveDataHome(options.dataHome);
  const paths = new AppPaths({
    dataDir: dataHome,
    sidecarPath: locateSidecar({
      repoRoot: options.repoRoot,
      resourceRoot: options.resourceRoot,
    }),
    repoRoot: options.repoRoot,
    resourceRoot: options.resourceRoot,
  });
  paths.ensureDirs();

  const db = openDb(paths.dbPath);
  // Any job still marked running died with the previous process.
  try {
    const recovered = failOrphans(db);
    if (recovered > 0) {
      console.warn(`[tact] recovered ${recovered} orphaned job(s)`);
    }
  } catch (err) {
    console.error('[tact] orphan recovery failed:', err instanceof Error ? err.message : String(err));
  }

  const secrets = options.secretStore ?? new FileSecretStore(dataHome);
  const runtime = new AppRuntime({
    db,
    paths,
    secrets,
    events: options.events ?? new EventHub(),
    version: options.version ?? env.TACT_APP_VERSION ?? readPackageVersion(options.repoRoot),
    debug: options.debug ?? env.TACT_DEBUG === '1',
    chromeSelect: options.chromeSelect,
  });
  await hydrateRuntime(runtime);

  return {
    runtime,
    async shutdown() {
      const sidecar = runtime.takeSidecar();
      if (sidecar) {
        try {
          await sidecar.shutdown();
        } catch (err) {
          console.warn('[tact] sidecar shutdown failed:', err instanceof Error ? err.message : String(err));
        }
      }
      closeDb(db);
    },
  };
}

function readPackageVersion(repoRoot: string): string {
  try {
    const raw = fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' ? parsed.version : '0.2.0';
  } catch {
    return '0.2.0';
  }
}
