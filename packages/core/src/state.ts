import fs from 'node:fs';
import {
  type Account,
  type AiSettings,
  AiSettingsSchema,
  SETTINGS_VERSION,
  type Settings,
} from '@tact/contracts';
import { type AppPaths, isFile } from './config/paths.js';
import { getAccount } from './db/accounts.js';
import { type Db, metaGet } from './db/index.js';
import { AppError } from './errors.js';
import { EventHub } from './events.js';
import type { SecretStore } from './secrets/secret-store.js';
import type { Sidecar } from './sidecar/manager.js';

export const AI_KEYRING_KEY = 'ai.api_key';
export const AI_SETTINGS_META = 'ai_settings';
export const CHROME_PATH_META = 'chrome_path';

export interface CancelToken {
  readonly cancelled: boolean;
  cancel(): void;
  onCancel(listener: () => void): () => void;
}

class CancelTokenImpl implements CancelToken {
  private readonly controller = new AbortController();

  get cancelled(): boolean {
    return this.controller.signal.aborted;
  }

  cancel(): void {
    if (!this.controller.signal.aborted) this.controller.abort();
  }

  onCancel(listener: () => void): () => void {
    if (this.controller.signal.aborted) {
      listener();
      return () => undefined;
    }
    const wrapped = () => listener();
    this.controller.signal.addEventListener('abort', wrapped, { once: true });
    return () => this.controller.signal.removeEventListener('abort', wrapped);
  }
}

export function createCancelToken(): CancelToken {
  return new CancelTokenImpl();
}

export interface RunningJob {
  jobId: string;
  accountId: string;
  startedAt: number;
}

export interface RuntimeOptions {
  db: Db;
  paths: AppPaths;
  secrets: SecretStore;
  events?: EventHub;
  version?: string;
  debug?: boolean;
  /** Native file picker used by `chrome_select`; desktop supplies a dialog hook. */
  chromeSelect?: () => Promise<string | null>;
  /** Initial runtime Chrome path (tests); defaults to persisted meta when present. */
  chromePath?: string | null;
  /** Initial AI settings (tests); defaults to persisted meta when present. */
  ai?: AiSettings;
}

/**
 * Shared application state for every command. Runtime slots (sidecar, running
 * job, cancel token) are synchronous getters/setters so commands never hold a
 * lock across an `await`.
 */
export class AppRuntime {
  readonly db: Db;
  readonly secrets: SecretStore;
  readonly paths: AppPaths;
  readonly events: EventHub;
  readonly version: string;
  readonly debug: boolean;
  readonly chromeSelect: () => Promise<string | null>;
  private sidecar: Sidecar | null = null;
  private running: RunningJob | null = null;
  private cancel: CancelToken | null = null;
  private chromePath: string | null;
  private ai: AiSettings;

  constructor(options: RuntimeOptions) {
    this.db = options.db;
    this.paths = options.paths;
    this.secrets = options.secrets;
    this.events = options.events ?? new EventHub();
    this.version = options.version ?? '0.2.0';
    this.debug = options.debug ?? false;
    this.chromeSelect = options.chromeSelect ?? (async () => null);
    this.ai = options.ai ?? loadStoredAiSettings(this.db);
    this.chromePath = options.chromePath === undefined ? loadChromePathFrom(this.db) : options.chromePath;
  }

  currentJob(): RunningJob | null {
    return this.running;
  }

  isRunning(): boolean {
    return this.running !== null;
  }

  sidecarHandle(): Sidecar | null {
    return this.sidecar;
  }

  setSidecar(sidecar: Sidecar | null): void {
    this.sidecar = sidecar;
  }

  takeSidecar(): Sidecar | null {
    const current = this.sidecar;
    this.sidecar = null;
    return current;
  }

  beginJob(job: RunningJob): CancelToken {
    const token = createCancelToken();
    this.running = job;
    this.cancel = token;
    return token;
  }

  endJob(): RunningJob | null {
    this.cancel = null;
    const ended = this.running;
    this.running = null;
    return ended;
  }

  cancelToken(): CancelToken | null {
    return this.cancel;
  }

  chromePathValue(): string | null {
    return this.chromePath;
  }

  setChromePath(path: string | null): void {
    this.chromePath = path;
  }

  aiSettings(): AiSettings {
    return this.ai;
  }

  setAiSettings(settings: AiSettings): void {
    this.ai = settings;
  }
}

export function defaultAiSettings(): AiSettings {
  return { platform: 'deepseek', model: 'deepseek-chat', baseUrl: null, hasApiKey: false };
}

export function loadChromePathFrom(db: Db): string | null {
  try {
    const path = metaGet(db, CHROME_PATH_META);
    if (!path) return null;
    return isFile(path) ? path : null;
  } catch {
    return null;
  }
}

/** Stored AI settings document with `hasApiKey` resolved false until hydrated. */
export function loadStoredAiSettings(db: Db): AiSettings {
  try {
    const raw = metaGet(db, AI_SETTINGS_META);
    if (!raw) return defaultAiSettings();
    const parsed = AiSettingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : defaultAiSettings();
  } catch {
    return defaultAiSettings();
  }
}

/**
 * Resolve `hasApiKey` from the async secret store
 * `load_ai_settings` (secret errors collapse to `false`).
 */
export async function loadAiSettings(runtime: AppRuntime): Promise<AiSettings> {
  let hasApiKey = false;
  try {
    const key = await runtime.secrets.get(AI_KEYRING_KEY);
    hasApiKey = (key ?? '').trim().length > 0;
  } catch {
    hasApiKey = false;
  }
  const settings: AiSettings = { ...runtime.aiSettings(), hasApiKey };
  runtime.setAiSettings(settings);
  return settings;
}

/** Refresh deep runtime slots from persisted state during startup. */
export async function hydrateRuntime(runtime: AppRuntime): Promise<void> {
  const chromePath = loadChromePathFrom(runtime.db);
  if (chromePath) runtime.setChromePath(chromePath);
  await loadAiSettings(runtime);
}

export function requireAccount(runtime: Pick<AppRuntime, 'db'>, accountId: string): Account {
  return getAccount(runtime.db, accountId);
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function settledSettingsDefaults(): Settings {
  return {
    version: SETTINGS_VERSION,
    ruleGroups: [],
    blockKeywords: [],
    authorBlockKeywords: [],
    dwell: { enabled: false, minSeconds: 5, maxSeconds: 15 },
    activity: {
      enabled: false,
      richMinRecent: 2,
      richWindowHours: 48,
      sparseMinRecent: 1,
      sparseWindowHours: 24,
    },
    limits: { maxActions: 10, maxDurationSeconds: 1800, consecutiveFailureLimit: 5 },
    fixtureCooldownMs: 30 * 60 * 1000,
    plan: null,
  };
}

export function toAppError(err: unknown): AppError {
  return AppError.from(err);
}
