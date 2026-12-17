import { randomUUID } from 'node:crypto';
import type {
  Job,
  JobDetail,
  JobEvent,
  JobPage,
  JobSummary,
  StartJobRequest,
  StepPage,
} from '@tact/contracts';
import { DOUYIN_HOME } from '../constants.js';
import { touchAccount } from '../db/accounts.js';
import { listJobEvents } from '../db/events.js';
import {
  deleteAllJobs,
  deleteJob,
  getConfigSnapshot,
  getJob,
  getJobSummary,
  insertJob,
  pageJobs,
  setJobStatus,
} from '../db/jobs.js';
import { pageSteps } from '../db/steps.js';
import { AppError } from '../errors.js';
import type { RunPlan } from '../runner.js';
import { runJob } from '../session.js';
import { type AppRuntime, requireAccount } from '../state.js';
import { defaultSettings, loadSettings, validateSettings } from './helpers.js';

const DEFAULT_STEP_LIMIT = 200;

export function jobStart(runtime: AppRuntime, req: StartJobRequest): Job {
  if (runtime.isRunning()) {
    throw AppError.conflict('已有任务在运行，请先停止');
  }
  const account = requireAccount(runtime, req.accountId);

  const settings = req.settings ?? loadSettings(runtime, req.accountId);
  const validation = validateSettings(settings);
  if (!validation.ok) {
    throw AppError.invalid(validation.errors.join('；'));
  }

  // The engine always drives the Douyin feed; an empty URL means "the feed
  // home", never an error.
  const trimmedUrl = req.url.trim();
  const url = trimmedUrl === '' ? DOUYIN_HOME : trimmedUrl;

  const jobId = randomUUID();
  const job = insertJob(runtime.db, {
    id: jobId,
    accountId: account.id,
    planId: 'douyin-feed',
    url,
    maxActions: settings.limits.maxActions,
    settings,
  });
  touchAccount(runtime.db, account.id);

  const cancel = runtime.beginJob({
    jobId,
    accountId: account.id,
    startedAt: job.startedAt,
  });

  const plan: RunPlan = {
    jobId,
    account,
    url,
    settings,
    startedAt: job.startedAt,
  };
  void runJob(runtime, plan, cancel).catch((err: unknown) => {
    console.warn(`[tact] job ${jobId} ended with error: ${AppError.from(err).display()}`);
  });

  return job;
}

/** Request cancellation; the runner's terminal write persists the stopped status. */
export async function jobStop(runtime: AppRuntime, jobId: string): Promise<void> {
  const running = runtime.currentJob();
  if (!running) throw AppError.notFound(`任务 ${jobId}`);
  if (running.jobId !== jobId) {
    throw AppError.conflict(`任务 ${jobId} 当前未在运行`);
  }
  runtime.cancelToken()?.cancel();
  const sidecar = runtime.sidecarHandle();
  if (sidecar) {
    try {
      await sidecar.cancelWorkflow(jobId);
    } catch {
      // best effort; the cancel token already stops the host side
    }
  }
}

export function jobPage(runtime: AppRuntime, cursor: string | null, limit: number): JobPage {
  return pageJobs(runtime.db, cursor, limit);
}

export function jobGet(runtime: AppRuntime, jobId: string): JobDetail {
  const job = getJob(runtime.db, jobId);
  const steps = pageSteps(runtime.db, jobId, null, DEFAULT_STEP_LIMIT);
  let settings: JobDetail['settings'];
  try {
    settings = getConfigSnapshot(runtime.db, jobId);
  } catch {
    settings = defaultSettings();
  }
  return { job, steps, settings };
}

export function jobSteps(
  runtime: AppRuntime,
  jobId: string,
  afterSeq: number | null,
  limit: number,
): StepPage {
  return pageSteps(runtime.db, jobId, afterSeq, limit);
}

export function jobEvents(runtime: AppRuntime, jobId: string, afterSeq: number): JobEvent[] {
  return listJobEvents(runtime.db, jobId, afterSeq);
}

/** Running jobs are never deletable: the runner still writes step rows. */
export function jobDelete(runtime: AppRuntime, jobId: string): void {
  const job = getJob(runtime.db, jobId);
  if (job.status === 'running') {
    throw AppError.conflict('任务运行中，无法删除');
  }
  deleteJob(runtime.db, jobId);
}

export function jobDeleteAll(runtime: AppRuntime): void {
  deleteAllJobs(runtime.db);
}

export function jobCurrent(runtime: AppRuntime): JobSummary | null {
  const running = runtime.currentJob();
  if (!running) return null;
  try {
    return getJobSummary(runtime.db, running.jobId);
  } catch (err) {
    if (err instanceof AppError && err.code === 'E_NOT_FOUND') return null;
    throw err;
  }
}

export { setJobStatus };
