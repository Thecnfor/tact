import { z } from 'zod';
import {
  AiSettingsUpdateSchema,
  RuleGroupNodeSchema,
  SettingsSchema,
  StartJobRequestSchema,
} from './models.js';

/**
 * Desktop invoke surface — the exact 31 flat snake_case methods from the frozen
 * `docs/worker-contract.md`. The oRPC router in `@tact/core/rpc` uses these keys verbatim.
 */
export const RPC_METHOD_SCHEMAS = {
  setup_state: z.object({}),
  setup_test_chrome: z.object({ path: z.string() }),
  setup_login: z.object({ accountId: z.string() }),
  setup_logout: z.object({ accountId: z.string() }),
  account_create: z.object({
    label: z.string(),
    targetOrigin: z.string(),
    proxy: z.string().nullable().default(null),
  }),
  account_list: z.object({}),
  settings_get: z.object({ accountId: z.string() }),
  settings_save: z.object({ accountId: z.string(), settings: SettingsSchema }),
  settings_validate: z.object({ accountId: z.string(), settings: SettingsSchema }),
  settings_export: z.object({ accountId: z.string() }),
  settings_import: z.object({ accountId: z.string(), json: z.string() }),
  settings_reset: z.object({ accountId: z.string() }),
  rule_group_save: z.object({ accountId: z.string(), group: RuleGroupNodeSchema }),
  rule_group_delete: z.object({ accountId: z.string(), groupId: z.string() }),
  rule_group_move: z.object({
    accountId: z.string(),
    groupId: z.string(),
    parentId: z.string().nullable(),
    position: z.number().int(),
  }),
  template_list: z.object({}),
  template_apply: z.object({ accountId: z.string(), templateId: z.string() }),
  job_start: z.object({ req: StartJobRequestSchema }),
  job_stop: z.object({ jobId: z.string() }),
  job_page: z.object({ cursor: z.string().nullable(), limit: z.number().int() }),
  job_get: z.object({ jobId: z.string() }),
  job_steps: z.object({
    jobId: z.string(),
    afterSeq: z.number().int().nullable(),
    limit: z.number().int(),
  }),
  job_events: z.object({ jobId: z.string(), afterSeq: z.number().int() }),
  job_delete: z.object({ jobId: z.string() }),
  job_delete_all: z.object({}),
  job_current: z.object({}),
  ai_settings_get: z.object({}),
  ai_settings_save: z.object({ update: AiSettingsUpdateSchema }),
  chrome_detect: z.object({}),
  chrome_select: z.object({}),
  runtime_info: z.object({}),
} as const;

export type RpcMethodName = keyof typeof RPC_METHOD_SCHEMAS;

export const RPC_METHOD_NAMES = Object.keys(RPC_METHOD_SCHEMAS) as RpcMethodName[];

export const RPC_EVENT_NAMES = ['job:event', 'job:ended', 'sidecar:state'] as const;
export type RpcEventName = (typeof RPC_EVENT_NAMES)[number];

/**
 * oRPC's MessagePort JSON codec does not recognise Uint8Array by default and
 * degrades bytes into numeric-key objects. Register on both client and server.
 * Type 20 stays clear of the built-in 0–7 codecs; base64 is chunked so large
 * payloads never expand into giant argument lists.
 */
const RPC_UINT8_ARRAY_TYPE = 20;
const CHUNK_SIZE = 0x8000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK_SIZE));
  }
  return btoa(binary);
}

function base64ToBytes(serialized: unknown): Uint8Array {
  if (typeof serialized !== 'string') {
    throw new TypeError('Invalid RPC Uint8Array data: expected a base64 string.');
  }
  const binary = atob(serialized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export const uint8ArrayRpcSerializer = {
  type: RPC_UINT8_ARRAY_TYPE,
  condition(data: unknown): data is Uint8Array {
    return data instanceof Uint8Array;
  },
  serialize(data: Uint8Array): string {
    return bytesToBase64(data);
  },
  deserialize(serialized: unknown): Uint8Array {
    return base64ToBytes(serialized);
  },
};

export const RPC_CHANNELS = {
  connect: 'tact:orpc:connect',
  bridgeConnect: 'tact:bridge:connect',
  bridgeStatus: 'tact:bridge:status',
  desktopUiFlags: 'tact:desktop:uiFlags',
  windowMinimize: 'tact:window:minimize',
  windowMaximize: 'tact:window:maximize',
  windowClose: 'tact:window:close',
  windowChrome: 'tact:window:chrome',
  secretsHasKey: 'tact:secrets:hasKey',
  clipboardWriteText: 'tact:clipboard:writeText',
  dialogPick: 'tact:dialog:pick',
  menu: 'tact:menu',
  events: 'tact:events',
} as const;

/** Sanitized, non-secret runtime flags handed to the preload bridge. */
export const UiRuntimeFlagsSchema = z.object({
  profile: z.string(),
  debug: z.boolean(),
  smoke: z.boolean(),
});
export type UiRuntimeFlags = z.infer<typeof UiRuntimeFlagsSchema>;
