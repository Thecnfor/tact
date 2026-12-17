import type { AiPlatform, AiSettings, AiSettingsUpdate } from '@tact/contracts';
import { AppError } from '../errors.js';
import { AI_KEYRING_KEY, type AppRuntime, loadAiSettings } from '../state.js';
import { hasAiApiKey, storeAiSettings } from './helpers.js';

/** Providers whose model catalogue is fixed. Custom-compatible providers accept any model id. */
export const PLATFORM_MODELS: Readonly<Record<AiPlatform, readonly string[]>> = {
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  ark: ['doubao-seed-1.6-250615', 'doubao-1.5-pro-32k-250115'],
  openai_compatible: [],
};

export function assertModelForPlatform(platform: AiPlatform, model: string): void {
  const allowed = PLATFORM_MODELS[platform];
  if (allowed.length > 0 && !allowed.includes(model)) {
    throw AppError.invalid('所选模型与平台不匹配');
  }
}

export async function aiSettingsGet(runtime: AppRuntime): Promise<AiSettings> {
  return await loadAiSettings(runtime);
}

/**
 * `apiKey: null` (omitted) keeps the stored secret, `""` clears it.
 * Fixed-catalogue platforms reject models outside their provider list.
 */
export async function aiSettingsSave(runtime: AppRuntime, update: AiSettingsUpdate): Promise<AiSettings> {
  const model = update.model.trim();
  if (model.length === 0) {
    throw AppError.invalid('模型名称不能为空');
  }
  assertModelForPlatform(update.platform, model);
  const rawBase = update.baseUrl?.trim() ?? '';
  const baseUrl = rawBase.length > 0 ? rawBase : null;

  if (update.platform === 'openai_compatible') {
    const base = baseUrl ?? '';
    if (base.length === 0) {
      throw AppError.invalid('自定义平台需要填写 Base URL');
    }
    if (!base.startsWith('http://') && !base.startsWith('https://')) {
      throw AppError.invalid('Base URL 必须以 http:// 或 https:// 开头');
    }
  }

  if (update.apiKey === '') {
    await runtime.secrets.delete(AI_KEYRING_KEY);
  } else if (typeof update.apiKey === 'string') {
    await runtime.secrets.set(AI_KEYRING_KEY, update.apiKey.trim());
  }

  const settings: AiSettings = {
    platform: update.platform,
    model,
    baseUrl,
    hasApiKey: await hasAiApiKey(runtime),
  };
  storeAiSettings(runtime, settings);
  runtime.setAiSettings(settings);
  return settings;
}
