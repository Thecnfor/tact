import type { JobDetail, StepPage } from '@tact/contracts';
import { Alert, Badge, Button, notify, PageHeader, Skeleton } from '@tact/design-system';
import { Link, useParams } from '@tanstack/react-router';
import { ArrowLeft, ShieldAlert, Square } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { LogStream } from '../../components/LogStream';
import { StatsBar } from '../../components/StatsBar';
import { jobEvents, jobGet, jobSteps, jobStop } from '../../lib/api';
import { onJobEnded, onJobEvent } from '../../lib/events';
import { errorMessage } from '../../lib/utils';
import { useJobsStore } from '../../store/jobs';
import { type StepFilter, StepsTable } from './StepsTable';

const STEP_PAGE_SIZE = 50;

export function JobDetailPage() {
  const { jobId } = useParams({ from: '/tools/web-qa/detail/$jobId' });
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [steps, setSteps] = useState<StepPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [stopOpen, setStopOpen] = useState(false);
  const [filter, setFilter] = useState<StepFilter>('all');
  const [loadingMore, setLoadingMore] = useState(false);

  const events = useJobsStore((s) => s.events);
  const eventJobId = useJobsStore((s) => s.eventJobId);
  const beginEvents = useJobsStore((s) => s.beginEvents);
  const appendEvent = useJobsStore((s) => s.appendEvent);
  const setEvents = useJobsStore((s) => s.setEvents);

  const running = detail?.job.status === 'running';

  /**
   * The most recent challenge event decides whether the operator has to act
   * right now: `challenge` opens the handoff, and any terminal counterpart
   * (`cleared` / `timeout` / `error`) closes it.
   */
  const pendingVerify = useMemo(() => {
    let pending = false;
    for (const event of events) {
      if (event.jobId !== jobId) continue;
      if (event.kind === 'challenge') pending = true;
      else if (
        event.kind === 'challenge-cleared' ||
        event.kind === 'challenge-timeout' ||
        event.kind === 'challenge-error'
      ) {
        pending = false;
      }
    }
    return pending;
  }, [events, jobId]);

  // Replay persisted events first, then stream new ones.
  useEffect(() => {
    let cancelled = false;
    beginEvents(jobId);
    void (async () => {
      try {
        const [loaded, replay] = await Promise.all([jobGet(jobId), jobEvents(jobId, 0)]);
        if (cancelled) return;
        setDetail(loaded);
        setSteps(loaded.steps);
        setEvents(replay);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setError(errorMessage(err));
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jobId, beginEvents, setEvents]);

  useEffect(() => {
    const offEvent = onJobEvent((event) => appendEvent(event));
    const offEnded = onJobEnded((summary) => {
      if (summary.id !== jobId) return;
      setDetail((current) => (current ? { ...current, job: { ...current.job, ...summary } } : current));
      // The step table is only fetched on mount, so a run watched live would
      // otherwise end with an empty table. Pull the final rows once.
      void jobGet(jobId)
        .then((fresh) => {
          setDetail(fresh);
          setSteps(fresh.steps);
        })
        .catch(() => undefined);
      notify(summary.status === 'completed' ? '任务已完成' : '任务已结束', {
        description: `确认成功 ${summary.counts.confirmed} / 尝试 ${summary.counts.attempted}（确认率 ${
          summary.counts.attempted === 0
            ? '—'
            : `${((summary.counts.confirmed / summary.counts.attempted) * 100).toFixed(1)}%`
        }）`,
        tone: summary.status === 'error' ? 'danger' : 'ok',
      });
    });
    return () => {
      offEvent();
      offEnded();
    };
  }, [jobId, appendEvent]);

  // Counters live on the job row, not on events: poll while running.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      void jobGet(jobId)
        .then((fresh) => setDetail(fresh))
        .catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [jobId, running]);

  const job = detail?.job ?? null;
  const counts = job?.counts;

  // `attempted` already covers confirmed + failed (see `db::jobs::bump_counts`).
  const processed = useMemo(
    () => (counts ? counts.attempted + counts.skipped + counts.untracked : 0),
    [counts],
  );

  async function loadMore() {
    if (!steps || steps.nextSeq === null) return;
    setLoadingMore(true);
    try {
      const page = await jobSteps(jobId, steps.nextSeq, STEP_PAGE_SIZE);
      setSteps({ items: [...steps.items, ...page.items], total: page.total, nextSeq: page.nextSeq });
    } catch (err) {
      notify('加载明细失败', { description: errorMessage(err), tone: 'danger' });
    } finally {
      setLoadingMore(false);
    }
  }

  async function confirmStop() {
    setStopping(true);
    try {
      await jobStop(jobId);
      const fresh = await jobGet(jobId);
      setDetail(fresh);
      setStopOpen(false);
      notify('任务已停止', { tone: 'ok' });
    } catch (err) {
      notify(`停止任务失败：${errorMessage(err)}`, { tone: 'danger' });
    } finally {
      setStopping(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-3 p-5">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (error || !job) {
    return (
      <div className="grid h-full place-items-center">
        <div className="flex flex-col items-center gap-2">
          <p className="text-dense text-[var(--danger-ink)]">{error ?? '任务不存在'}</p>
          <Link to="/tools/web-qa/history" className="text-dense text-[var(--info-ink)] hover:underline">
            返回历史任务
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="@container flex h-full min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-5 py-3">
        <PageHeader
          title="任务详情"
          description={
            <span className="font-mono-code text-meta text-[var(--text-tertiary)]" title={job.url}>
              {job.url}
            </span>
          }
          badges={
            <>
              {job.stopReason && job.stopReason !== 'completed' ? (
                <Badge tone="neutral">收尾：{job.stopReason}</Badge>
              ) : null}
              {job.errorMessage ? (
                <Badge tone="danger" className="max-w-[240px] truncate" title={job.errorMessage}>
                  {job.errorMessage}
                </Badge>
              ) : null}
            </>
          }
          actions={
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/tools/web-qa/history">
                  <ArrowLeft className="size-3.5" strokeWidth={1.7} />
                  返回历史任务
                </Link>
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={!running || stopping}
                loading={stopping}
                onClick={() => setStopOpen(true)}
              >
                {!stopping ? <Square className="size-3.5" strokeWidth={1.9} /> : null}
                {stopping ? '停止中…' : running ? '停止任务' : '已结束'}
              </Button>
            </>
          }
        />
        <div className="mt-3">
          <StatsBar job={job} processed={processed} />
        </div>
        {job.status === 'error' && job.errorMessage ? (
          <div className="mt-3 rounded-md bg-[var(--danger-tint)] p-3">
            <div className="text-meta text-[var(--text-tertiary)]">错误信息</div>
            <div className="mt-0.5 text-dense text-[var(--danger-ink)]">{job.errorMessage}</div>
          </div>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5">
        {pendingVerify ? (
          <Alert tone="warn" icon={<ShieldAlert className="size-4" strokeWidth={1.8} />} title="需要人工验证">
            检测到验证码，任务已暂停并等待人工处理（最长 60 秒）。请在已打开的 Chrome
            窗口中完成滑块/验证码；超时后任务会以「验证超时」结束。
          </Alert>
        ) : null}

        <LogStream events={eventJobId === jobId ? events : []} className="h-[280px] shrink-0" />

        <StepsTable
          steps={steps}
          filter={filter}
          commentCount={job.counts.confirmed}
          onFilterChange={setFilter}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
        />
      </div>

      <ConfirmDialog
        open={stopOpen}
        title="停止任务"
        description="停止当前任务？已处理的结果会保留。"
        confirmLabel="停止任务"
        tone="danger"
        busy={stopping}
        onOpenChange={setStopOpen}
        onConfirm={confirmStop}
      />
    </div>
  );
}
