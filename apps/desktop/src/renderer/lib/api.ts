import type {
  Account,
  AiSettings,
  AiSettingsUpdate,
  ChromeCandidate,
  Job,
  JobDetail,
  JobEvent,
  JobPage,
  JobSummary,
  LaunchTestResult,
  LoginResult,
  RuntimeInfo,
  Settings,
  SettingsValidation,
  SetupState,
  StartJobRequest,
  StepPage,
  TemplateSummary,
} from '@tact/contracts';
import { orpcClient } from './orpc';

export class ApiError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err && typeof err === 'object') {
    const record = err as { code?: unknown; message?: unknown };
    const message = typeof record.message === 'string' ? record.message : undefined;
    const code = typeof record.code === 'string' ? record.code : 'E_INTERNAL';
    if (message !== undefined) return new ApiError(code, message);
  }
  if (err instanceof Error) return new ApiError('E_INTERNAL', err.message);
  return new ApiError('E_INTERNAL', typeof err === 'string' ? err : JSON.stringify(err));
}

async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    throw toApiError(err);
  }
}

// ---------------------------------------------------------------------------
// Setup / account
// ---------------------------------------------------------------------------

export const setupState = () => call<SetupState>(() => orpcClient.setup_state({}));
export const setupTestChrome = (path: string) =>
  call<LaunchTestResult>(() => orpcClient.setup_test_chrome({ path }));
export const setupLogin = (accountId: string) =>
  call<LoginResult>(() => orpcClient.setup_login({ accountId }));
export const setupLogout = (accountId: string) => call<null>(() => orpcClient.setup_logout({ accountId }));

export const accountCreate = (input: { label: string; targetOrigin: string; proxy: string | null }) =>
  call<Account>(() =>
    orpcClient.account_create({
      label: input.label,
      targetOrigin: input.targetOrigin,
      proxy: input.proxy,
    }),
  );

// ---------------------------------------------------------------------------
// Settings / rules / templates
// ---------------------------------------------------------------------------

export const settingsGet = (accountId: string) =>
  call<Settings>(() => orpcClient.settings_get({ accountId }));
export const settingsSave = (accountId: string, settings: Settings) =>
  call<SettingsValidation>(() => orpcClient.settings_save({ accountId, settings }));
export const settingsValidate = (accountId: string, settings: Settings) =>
  call<SettingsValidation>(() => orpcClient.settings_validate({ accountId, settings }));
export const settingsExport = (accountId: string) =>
  call<string>(() => orpcClient.settings_export({ accountId }));
export const settingsImport = (accountId: string, json: string) =>
  call<SettingsValidation>(() => orpcClient.settings_import({ accountId, json }));
export const settingsReset = (accountId: string) =>
  call<Settings>(() => orpcClient.settings_reset({ accountId }));

export const templateList = () => call<TemplateSummary[]>(() => orpcClient.template_list({}));
export const templateApply = (accountId: string, templateId: string) =>
  call<Settings>(() => orpcClient.template_apply({ accountId, templateId }));

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export const jobStart = (req: StartJobRequest) => call<Job>(() => orpcClient.job_start({ req }));
export const jobStop = (jobId: string) => call<null>(() => orpcClient.job_stop({ jobId }));
export const jobPage = (cursor: string | null, limit: number) =>
  call<JobPage>(() => orpcClient.job_page({ cursor, limit }));
export const jobGet = (jobId: string) => call<JobDetail>(() => orpcClient.job_get({ jobId }));
export const jobSteps = (jobId: string, afterSeq: number | null, limit: number) =>
  call<StepPage>(() => orpcClient.job_steps({ jobId, afterSeq, limit }));
export const jobEvents = (jobId: string, afterSeq: number) =>
  call<JobEvent[]>(() => orpcClient.job_events({ jobId, afterSeq }));
export const jobDelete = (jobId: string) => call<null>(() => orpcClient.job_delete({ jobId }));
export const jobDeleteAll = () => call<null>(() => orpcClient.job_delete_all({}));
export const jobCurrent = () => call<JobSummary | null>(() => orpcClient.job_current({}));

// ---------------------------------------------------------------------------
// AI / Chrome / runtime
// ---------------------------------------------------------------------------

export const aiSettingsGet = () => call<AiSettings>(() => orpcClient.ai_settings_get({}));
export const aiSettingsSave = (update: AiSettingsUpdate) =>
  call<AiSettings>(() => orpcClient.ai_settings_save({ update }));
export const chromeDetect = () => call<ChromeCandidate[]>(() => orpcClient.chrome_detect({}));
export const chromeSelect = () => call<string | null>(() => orpcClient.chrome_select({}));
export const runtimeInfo = () => call<RuntimeInfo>(() => orpcClient.runtime_info({}));
