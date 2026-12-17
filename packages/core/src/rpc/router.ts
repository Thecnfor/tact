import { os } from '@orpc/server';
import { type AiSettingsUpdate, RPC_METHOD_SCHEMAS, type StartJobRequest } from '@tact/contracts';
import { aiSettingsGet, aiSettingsSave } from '../commands/ai-settings.js';
import {
  ruleGroupDelete,
  ruleGroupMove,
  ruleGroupSave,
  settingsExport,
  settingsGet,
  settingsImport,
  settingsReset,
  settingsSave,
  settingsValidate,
  templateApply,
  templateList,
} from '../commands/config.js';
import {
  jobCurrent,
  jobDelete,
  jobDeleteAll,
  jobEvents,
  jobGet,
  jobPage,
  jobStart,
  jobSteps,
  jobStop,
} from '../commands/jobs.js';
import {
  accountCreate,
  accountList,
  chromeDetect,
  chromeSelect,
  runtimeInfo,
  setupLogin,
  setupLogout,
  setupState,
  setupTestChrome,
} from '../commands/setup.js';
import type { AppRuntime } from '../state.js';

export interface CoreRpcContext {
  runtime: AppRuntime;
}

const base = os.$context<CoreRpcContext>();

/**
 * The desktop invoke surface: exactly the 31 flat snake_case methods frozen in
 * `docs/worker-contract.md`. `tools/verify_contracts.mjs` compares these keys
 * against `RPC_METHOD_NAMES`; never add, rename or remove a key here without
 * updating the contract layer.
 */
export const appRouter = base.router({
  setup_state: base.input(RPC_METHOD_SCHEMAS.setup_state).handler(async ({ context }) => {
    return await setupState(context.runtime);
  }),
  setup_test_chrome: base
    .input(RPC_METHOD_SCHEMAS.setup_test_chrome)
    .handler(async ({ input, context }) => await setupTestChrome(context.runtime, input.path)),
  setup_login: base
    .input(RPC_METHOD_SCHEMAS.setup_login)
    .handler(async ({ input, context }) => await setupLogin(context.runtime, input.accountId)),
  setup_logout: base.input(RPC_METHOD_SCHEMAS.setup_logout).handler(async ({ input, context }) => {
    await setupLogout(context.runtime, input.accountId);
    return null;
  }),
  account_create: base
    .input(RPC_METHOD_SCHEMAS.account_create)
    .handler(({ input, context }) =>
      accountCreate(context.runtime, input.label, input.targetOrigin, input.proxy ?? null),
    ),
  account_list: base
    .input(RPC_METHOD_SCHEMAS.account_list)
    .handler(({ context }) => accountList(context.runtime)),
  settings_get: base
    .input(RPC_METHOD_SCHEMAS.settings_get)
    .handler(({ input, context }) => settingsGet(context.runtime, input.accountId)),
  settings_save: base
    .input(RPC_METHOD_SCHEMAS.settings_save)
    .handler(({ input, context }) => settingsSave(context.runtime, input.accountId, input.settings)),
  settings_validate: base
    .input(RPC_METHOD_SCHEMAS.settings_validate)
    .handler(({ input, context }) => settingsValidate(context.runtime, input.accountId, input.settings)),
  settings_export: base
    .input(RPC_METHOD_SCHEMAS.settings_export)
    .handler(({ input, context }) => settingsExport(context.runtime, input.accountId)),
  settings_import: base
    .input(RPC_METHOD_SCHEMAS.settings_import)
    .handler(({ input, context }) => settingsImport(context.runtime, input.accountId, input.json)),
  settings_reset: base
    .input(RPC_METHOD_SCHEMAS.settings_reset)
    .handler(({ input, context }) => settingsReset(context.runtime, input.accountId)),
  rule_group_save: base
    .input(RPC_METHOD_SCHEMAS.rule_group_save)
    .handler(({ input, context }) => ruleGroupSave(context.runtime, input.accountId, input.group)),
  rule_group_delete: base.input(RPC_METHOD_SCHEMAS.rule_group_delete).handler(({ input, context }) => {
    ruleGroupDelete(context.runtime, input.accountId, input.groupId);
    return null;
  }),
  rule_group_move: base.input(RPC_METHOD_SCHEMAS.rule_group_move).handler(({ input, context }) => {
    ruleGroupMove(context.runtime, input.accountId, input.groupId, input.parentId, input.position);
    return null;
  }),
  template_list: base.input(RPC_METHOD_SCHEMAS.template_list).handler(() => templateList()),
  template_apply: base
    .input(RPC_METHOD_SCHEMAS.template_apply)
    .handler(({ input, context }) => templateApply(context.runtime, input.accountId, input.templateId)),
  job_start: base
    .input(RPC_METHOD_SCHEMAS.job_start)
    .handler(({ input, context }) => jobStart(context.runtime, input.req as StartJobRequest)),
  job_stop: base.input(RPC_METHOD_SCHEMAS.job_stop).handler(async ({ input, context }) => {
    await jobStop(context.runtime, input.jobId);
    return null;
  }),
  job_page: base
    .input(RPC_METHOD_SCHEMAS.job_page)
    .handler(({ input, context }) => jobPage(context.runtime, input.cursor, input.limit)),
  job_get: base
    .input(RPC_METHOD_SCHEMAS.job_get)
    .handler(({ input, context }) => jobGet(context.runtime, input.jobId)),
  job_steps: base
    .input(RPC_METHOD_SCHEMAS.job_steps)
    .handler(({ input, context }) => jobSteps(context.runtime, input.jobId, input.afterSeq, input.limit)),
  job_events: base
    .input(RPC_METHOD_SCHEMAS.job_events)
    .handler(({ input, context }) => jobEvents(context.runtime, input.jobId, input.afterSeq)),
  job_delete: base.input(RPC_METHOD_SCHEMAS.job_delete).handler(({ input, context }) => {
    jobDelete(context.runtime, input.jobId);
    return null;
  }),
  job_delete_all: base.input(RPC_METHOD_SCHEMAS.job_delete_all).handler(({ context }) => {
    jobDeleteAll(context.runtime);
    return null;
  }),
  job_current: base
    .input(RPC_METHOD_SCHEMAS.job_current)
    .handler(({ context }) => jobCurrent(context.runtime)),
  ai_settings_get: base
    .input(RPC_METHOD_SCHEMAS.ai_settings_get)
    .handler(async ({ context }) => await aiSettingsGet(context.runtime)),
  ai_settings_save: base
    .input(RPC_METHOD_SCHEMAS.ai_settings_save)
    .handler(
      async ({ input, context }) => await aiSettingsSave(context.runtime, input.update as AiSettingsUpdate),
    ),
  chrome_detect: base.input(RPC_METHOD_SCHEMAS.chrome_detect).handler(() => chromeDetect()),
  chrome_select: base
    .input(RPC_METHOD_SCHEMAS.chrome_select)
    .handler(async ({ context }) => await chromeSelect(context.runtime)),
  runtime_info: base
    .input(RPC_METHOD_SCHEMAS.runtime_info)
    .handler(({ context }) => runtimeInfo(context.runtime)),
});

export type AppRouter = typeof appRouter;
