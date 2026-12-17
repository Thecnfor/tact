import type { JobStatus, JobSummary, WorkflowSummary } from '@tact/contracts';
import { METHOD_STORAGE_STATE, RunParamsSchema, WorkflowSummarySchema } from '@tact/contracts';
import { ensureDirIo } from './commands/helpers.js';
import { isFile } from './config/paths.js';
import { getJobSummary, setJobStatus } from './db/jobs.js';
import { AppError } from './errors.js';
import { createRunner, type RunPlan } from './runner.js';
import { Sidecar } from './sidecar/manager.js';
import type { AppRuntime, CancelToken } from './state.js';

/** Deadline for each teardown RPC. */
const TEARDOWN_GRACE_MS = 5_000;

function raceCancel<T>(promise: Promise<T>, cancel: CancelToken): Promise<T> {
  if (cancel.cancelled) {
    void promise.catch(() => undefined);
    return Promise.reject(AppError.cancelled());
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const off = cancel.onCancel(() => {
      if (settled) return;
      settled = true;
      reject(AppError.cancelled());
    });
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        off();
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        off();
        reject(err);
      },
    );
  });
}

function saveTerminalState(
  runtime: AppRuntime,
  jobId: string,
  status: JobStatus,
  stopReason: string | null,
  errorMessage: string | null,
): void {
  try {
    setJobStatus(runtime.db, jobId, status, stopReason, errorMessage);
  } catch (err) {
    console.warn('[tact] failed to persist job status:', err instanceof Error ? err.message : String(err));
  }
  let summary: JobSummary | null = null;
  try {
    summary = getJobSummary(runtime.db, jobId);
  } catch {
    summary = null;
  }
  if (runtime.currentJob()?.jobId === jobId) {
    runtime.endJob();
  }
  if (summary) runtime.events.jobEnded(summary);
}

function finish(
  runtime: AppRuntime,
  jobId: string,
  status: JobStatus,
  stopReason: string | null,
  errorMessage: string | null,
): void {
  saveTerminalState(runtime, jobId, status, stopReason, errorMessage);
}

/** Drive one job end-to-end. Never throws for terminal persistence failures. */
export async function runJob(runtime: AppRuntime, plan: RunPlan, cancel: CancelToken): Promise<void> {
  const jobId = plan.jobId;
  const runner = await createRunner(runtime, plan, cancel);

  const sidecarPath = runtime.paths.sidecarPath;
  if (!sidecarPath || !isFile(sidecarPath)) {
    const message = 'sidecar 可执行文件缺失，请先构建 sidecar';
    finish(runtime, jobId, 'error', 'fatal', message);
    throw new AppError('E_SIDECAR', message);
  }

  let sidecar: Sidecar;
  try {
    sidecar = await Sidecar.spawn({
      sidecarPath,
      env: { TACT_JOB_ID: jobId },
      handler: runner,
      events: runtime.events,
    });
  } catch (err) {
    const app = AppError.from(err);
    finish(runtime, jobId, 'error', 'fatal', app.display());
    throw app;
  }
  runtime.setSidecar(sidecar);

  let outcome: { ok: true; summary: WorkflowSummary } | { ok: false; error: AppError };
  try {
    outcome = { ok: true, summary: await drive(runtime, sidecar, plan, cancel) };
  } catch (err) {
    outcome = { ok: false, error: AppError.from(err) };
  }

  try {
    // Teardown is unconditional and bounded: never leave a browser open.
    if (!cancel.cancelled && plan.account.storageRef) {
      try {
        const payload = await sidecar.callTimeout(METHOD_STORAGE_STATE, {}, TEARDOWN_GRACE_MS);
        const state =
          payload && typeof payload === 'object' && 'storageState' in payload
            ? ((payload as { storageState?: unknown }).storageState ?? null)
            : null;
        if (state !== null) {
          try {
            await runtime.secrets.set(plan.account.storageRef, JSON.stringify(state));
          } catch (err) {
            console.warn(
              '[tact] failed to refresh storage state:',
              err instanceof Error ? err.message : String(err),
            );
          }
        }
      } catch (err) {
        console.warn(
          '[tact] storage state capture failed:',
          err instanceof Error ? err.message : String(err),
        );
      }
    }
  } finally {
    try {
      await sidecar.shutdown();
    } finally {
      runtime.setSidecar(null);
    }
  }

  if (outcome.ok) {
    const stopReason = outcome.summary.stopReason;
    const status: JobStatus =
      stopReason === 'completed' ||
      stopReason === 'max_duration' ||
      stopReason === 'max_actions' ||
      stopReason === 'circuit_open'
        ? 'completed'
        : stopReason === 'cancelled'
          ? 'stopped'
          : 'error';
    const message = status === 'error' ? 'workflow 异常结束' : null;
    finish(runtime, jobId, status, stopReason, message);
    return;
  }

  const status: JobStatus = cancel.cancelled ? 'stopped' : 'error';
  const reason = status === 'stopped' ? 'cancelled' : 'fatal';
  finish(runtime, jobId, status, reason, outcome.error.display());
  throw outcome.error;
}

async function drive(
  runtime: AppRuntime,
  sidecar: Sidecar,
  plan: RunPlan,
  cancel: CancelToken,
): Promise<WorkflowSummary> {
  const settings = plan.settings;
  const executable = runtime.chromePathValue();
  if (!executable) {
    throw AppError.invalid('未找到 Chrome，请先在初始化向导中选择浏览器可执行文件');
  }

  const profileDir = runtime.paths.profileDir(plan.account.id);
  ensureDirIo(profileDir);

  const launch = {
    executablePath: executable,
    headless: false,
    userDataDir: profileDir,
    proxy: plan.account.proxy ?? null,
    args: ['--disable-blink-features=AutomationControlled'],
    viewport: null,
    timeoutMs: 30_000,
    startUrl: null,
  };
  await raceCancel(sidecar.launchBrowser(launch), cancel);

  if (plan.account.storageRef) {
    try {
      const raw = await runtime.secrets.get(plan.account.storageRef);
      if (raw !== null) {
        let payload: unknown;
        try {
          payload = JSON.parse(raw);
        } catch (err) {
          console.warn(
            '[tact] stored session is not JSON:',
            err instanceof Error ? err.message : String(err),
          );
          payload = undefined;
        }
        if (payload !== undefined) {
          try {
            await raceCancel(sidecar.restoreSession(payload), cancel);
          } catch (err) {
            console.warn('[tact] session restore failed:', err instanceof Error ? err.message : String(err));
          }
        }
      }
    } catch (err) {
      console.warn('[tact] session secret unavailable:', err instanceof Error ? err.message : String(err));
    }
  }

  const params = RunParamsSchema.parse({
    jobId: plan.jobId,
    url: plan.url,
    plan: null,
    limits: {
      maxDurationMs: Math.max(1, settings.limits.maxDurationSeconds) * 1000,
      maxItems: Math.max(1, settings.limits.maxActions),
    },
    context: {
      dwell: {
        enabled: settings.dwell.enabled,
        minSeconds: settings.dwell.minSeconds,
        maxSeconds: settings.dwell.maxSeconds,
      },
      activity: {
        enabled: settings.activity.enabled,
        richMinRecent: settings.activity.richMinRecent,
        richWindowHours: settings.activity.richWindowHours,
        sparseMinRecent: settings.activity.sparseMinRecent,
        sparseWindowHours: settings.activity.sparseWindowHours,
      },
    },
  });

  let value: unknown;
  try {
    value = await raceCancel(sidecar.runWorkflow(params), cancel);
  } catch (err) {
    const app = AppError.from(err);
    if (app.code === 'E_CANCELLED') {
      try {
        await sidecar.cancelWorkflow(plan.jobId);
      } catch {
        // best effort
      }
      throw AppError.cancelled();
    }
    throw app;
  }
  return WorkflowSummarySchema.parse(value);
}
