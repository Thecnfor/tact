import fs from 'node:fs';
import path from 'node:path';
import { EventHub, locateSidecar, Sidecar, storageRefFor } from '@tact/core';

export interface DebugOpenResult {
  ok: boolean;
  message: string;
}

interface DebugOpenRequest {
  accountId?: unknown;
  chromePath?: unknown;
  url?: unknown;
}

interface SecretsReader {
  get(key: string): Promise<string | null>;
}

/**
 * Owns the short-lived ad-hoc sidecar used by「抖音首页调试」. One debug
 * browser at a time; closing/replacing never leaks an orphan Chrome process.
 */
export class DebugDouyinController {
  private sidecar: Sidecar | null = null;

  constructor(private readonly secrets: () => SecretsReader | null) {}

  async close(): Promise<void> {
    const active = this.sidecar;
    this.sidecar = null;
    if (!active) return;
    await active.closeBrowser().catch(() => undefined);
    await active.shutdown().catch(() => undefined);
  }

  async open(dataHome: string, resourceHome: string, raw: unknown): Promise<DebugOpenResult> {
    const payload = (raw && typeof raw === 'object' ? raw : {}) as DebugOpenRequest;
    const accountId = typeof payload.accountId === 'string' ? payload.accountId.trim() : '';
    const chromePath = typeof payload.chromePath === 'string' ? payload.chromePath.trim() : '';
    const requestedUrl = typeof payload.url === 'string' ? payload.url.trim() : '';
    const url = /^https:\/\//i.test(requestedUrl) ? requestedUrl : 'https://www.douyin.com/?recommend=1';
    if (!accountId) return { ok: false, message: '缺少账号信息' };
    if (!chromePath) return { ok: false, message: '缺少 Chrome 浏览器路径' };
    try {
      const sidecarPath = locateSidecar({ repoRoot: resourceHome, resourceRoot: resourceHome });
      if (!sidecarPath) return { ok: false, message: 'sidecar 可执行文件不存在' };
      await this.close();
      const events = new EventHub();
      const sidecar = await Sidecar.spawn({
        sidecarPath,
        events,
        handler: {
          handle: async () => ({
            ok: false as const,
            error: { code: 'E_INTERNAL', message: '调试浏览器不支持工作流宿主调用', retryable: false },
          }),
        },
      });
      this.sidecar = sidecar;
      const userDataDir = path.join(dataHome, 'profiles', accountId);
      fs.mkdirSync(userDataDir, { recursive: true });
      await sidecar.launchBrowser({
        executablePath: chromePath,
        headless: false,
        userDataDir,
        proxy: null,
        args: ['--disable-blink-features=AutomationControlled'],
        viewport: null,
        timeoutMs: 30_000,
        startUrl: url,
      });
      // The persistent per-account profile already carries login cookies; also
      // re-seed from the keyring snapshot when present so a fresh profile still
      // opens authenticated.
      try {
        const secrets = this.secrets();
        const saved = secrets ? await secrets.get(storageRefFor(accountId)) : null;
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') await sidecar.restoreSession(parsed);
        }
      } catch {
        /* profile cookies remain the source of truth */
      }
      return { ok: true, message: '已成功打开抖音首页' };
    } catch (err) {
      await this.close();
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }
}
