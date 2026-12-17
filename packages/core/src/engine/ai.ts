import { AI_MODELS, type AiPlatform, type AiSettings, type Item } from '@tact/contracts';
import pRetry from 'p-retry';

/**
 * Provider client for `ai` rule groups. One single-turn chat-completions call
 * per reached AI group: no system role, no few-shot, no JSON mode. The prompt
 * asks for `{"shouldWatch": boolean}` and the parser is deliberately tolerant.
 *
 * Failure policy: every problem collapses into `{ shouldRun: false, detail }`
 * so a flaky provider degrades to "manual rules only" instead of aborting a job.
 */

const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
const ARK_ENDPOINT = 'https://ark.cn-beijing.volces.com/api/v3/chat/completions';
const REQUEST_TIMEOUT_MS = 10_000;
/** Backoff before attempt 2 and attempt 3 (2 retries): 400ms, 1200ms (factor 3). */
const BACKOFF_MIN_TIMEOUT_MS = 400;
const BACKOFF_FACTOR = 3;
const MAX_RETRIES = 2;

export interface AiVerdict {
  shouldRun: boolean;
  detail: string;
}

export function aiRun(detail: string): AiVerdict {
  return { shouldRun: true, detail };
}

export function aiSkip(detail: string): AiVerdict {
  return { shouldRun: false, detail };
}

export class AiClient {
  readonly settings: AiSettings;
  private readonly apiKey: string | null;

  constructor(settings: AiSettings, apiKey: string | null | undefined) {
    this.settings = settings;
    const trimmed = (apiKey ?? '').trim();
    this.apiKey = trimmed.length > 0 ? trimmed : null;
  }

  /** Never throws; every failure is a `shouldRun: false` verdict. */
  async analyze(item: Item, prompt: string): Promise<AiVerdict> {
    if (!prompt.trim()) return aiSkip('AI 提示词为空');
    const apiKey = this.apiKey;
    if (!apiKey) return aiSkip('未配置 AI API Key');
    const modelError = validateModel(this.settings);
    if (modelError) return aiSkip(modelError);
    let endpoint: string;
    try {
      endpoint = endpointFor(this.settings);
    } catch (err) {
      return aiSkip(err instanceof Error ? err.message : String(err));
    }
    const body = buildRequest(this.settings.model, item, prompt);
    try {
      return await pRetry(
        async () => {
          const content = await postCompletion(endpoint, apiKey, body);
          const flag = extractShouldWatch(content);
          if (flag === null) {
            throw new Error(`AI 响应无法解析: ${truncate(content, 160)}`);
          }
          return flag ? aiRun('AI 判定需要执行') : aiSkip('AI 判定无需执行');
        },
        {
          retries: MAX_RETRIES,
          minTimeout: BACKOFF_MIN_TIMEOUT_MS,
          factor: BACKOFF_FACTOR,
          randomize: false,
          shouldRetry: () => true,
        },
      );
    } catch (err) {
      return aiSkip(err instanceof Error ? err.message : String(err));
    }
  }
}

async function postCompletion(endpoint: string, apiKey: string, body: unknown): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw new Error('AI 请求超时');
    }
    throw new Error(`AI 请求失败: ${errorText(err)}`);
  } finally {
    clearTimeout(timer);
  }
  let text: string;
  try {
    text = await response.text();
  } catch (err) {
    throw new Error(`AI 响应读取失败: ${errorText(err)}`);
  }
  if (!response.ok) {
    const status = response.statusText
      ? `${response.status} ${response.statusText}`
      : String(response.status);
    throw new Error(`AI 接口返回 ${status}: ${truncate(text, 160)}`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new Error(`AI 响应不是合法 JSON: ${errorText(err)}`);
  }
  const content = messageContent(value);
  if (content === null) throw new Error('AI 响应缺少 choices[0].message.content');
  return content;
}

/** Single user turn, no system role. */
export function buildRequest(model: string, item: Item, prompt: string): Record<string, unknown> {
  // serde_json::Map serializes keys alphabetically: author, tags, title.
  const itemJson = { author: item.author, tags: item.tags, title: item.title };
  const content = `目标：根据条目信息，判断是否需要对它执行 QA 操作，最后按 JSON 格式 {"shouldWatch":true|false} 返回，只需要结果不需要多余的东西。\n\n规则：\n${prompt.trim()}\n\n条目信息：\n${JSON.stringify(itemJson)}`;
  return {
    model,
    messages: [{ role: 'user', content }],
    temperature: 0,
    stream: false,
  };
}

export function endpointFor(settings: AiSettings): string {
  const platform: AiPlatform = settings.platform;
  if (platform === 'deepseek') return DEEPSEEK_ENDPOINT;
  if (platform === 'ark') return ARK_ENDPOINT;
  const base = (settings.baseUrl ?? '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('OpenAI 兼容平台缺少 base_url');
  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
}

/** Fixed platforms accept only their published model list; compatible accepts anything. */
export function validateModel(settings: AiSettings): string | null {
  const entry = AI_MODELS.find(([platform]) => platform === settings.platform);
  const allowed = entry ? entry[1] : [];
  if (allowed.length === 0) return null;
  if (allowed.includes(settings.model)) return null;
  return `所选模型与平台不匹配：${settings.model}（可用：${allowed.join(', ')}）`;
}

function messageContent(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const choices = (value as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0] as { message?: { content?: unknown } } | null;
  const content = first?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return null;
      })
      .filter((s): s is string => s !== null)
      .join('');
    return joined.length > 0 ? joined : null;
  }
  return null;
}

/**
 * Pull `shouldWatch` out of whatever the model returned. Tolerates code fences,
 * prose around the object, nested objects, snake_case `should_watch`, string
 * booleans and numeric flags.
 */
export function extractShouldWatch(content: string): boolean | null {
  const text = stripFences(content);
  const candidate = outerObject(text) ?? text;
  let value: unknown;
  try {
    value = JSON.parse(candidate);
  } catch {
    return null;
  }
  return findFlag(value);
}

function findFlag(value: unknown): boolean | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  for (const key of ['shouldWatch', 'should_watch']) {
    const raw = obj[key];
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'string') {
      const normalized = raw.trim().toLowerCase();
      if (normalized === 'true') return true;
      if (normalized === 'false') return false;
    }
    if (typeof raw === 'number') return Number.isInteger(raw) ? raw !== 0 : null;
  }
  return null;
}

function stripFences(content: string): string {
  const trimmed = content.trim();
  if (!trimmed.startsWith('```')) return trimmed;
  const newline = trimmed.indexOf('\n');
  if (newline < 0) return trimmed.replace(/`/g, '');
  const withoutOpen = trimmed.slice(newline + 1);
  const trimmedEnd = withoutOpen.trimEnd();
  const withoutClose = trimmedEnd.endsWith('```') ? trimmedEnd.slice(0, -3) : withoutOpen;
  return withoutClose.trim();
}

/** First balanced `{...}` block; string-literal aware so braces in quotes do not count. */
function outerObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let idx = start; idx < text.length; idx += 1) {
    const ch = text[idx];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, idx + 1);
    }
  }
  return null;
}

function truncate(text: string, maxChars: number): string {
  const chars = [...text];
  let out = chars.slice(0, maxChars).join('');
  if (chars.length > maxChars) out += '…';
  return out.replace(/\n/g, ' ');
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
