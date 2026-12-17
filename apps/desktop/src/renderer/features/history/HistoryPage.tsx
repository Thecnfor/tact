import type { JobSummary } from '@tact/contracts';
import { Alert, Button, EmptyState, notify, PageHeader, Skeleton, Surface } from '@tact/design-system';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, History, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { StatusBadge } from '../../components/StatusBadge';
import { errorMessage, formatElapsed, formatRate, formatTimestamp } from '../../lib/utils';
import { useJobsStore } from '../../store/jobs';

/**
 * Same denominators as `db::jobs::job_with_rates`: `attempted` already includes
 * confirmed + failed, so only skips/untracked join the attempt denominator.
 */
function ratesFor(job: JobSummary) {
  const observed = job.counts.attempted + job.counts.skipped + job.counts.untracked;
  return {
    attemptRate: observed === 0 ? Number.NaN : job.counts.attempted / observed,
    confirmedRate: job.counts.attempted === 0 ? Number.NaN : job.counts.confirmed / job.counts.attempted,
  };
}

function processedFor(job: JobSummary): number {
  return job.counts.attempted + job.counts.skipped + job.counts.untracked;
}

type PendingDelete = { kind: 'one'; job: JobSummary } | { kind: 'all' };

export function HistoryPage() {
  const { items, total, nextCursor, loading, error, loadPage, deleteOne, deleteAll, loadCurrent } =
    useJobsStore();

  const [pending, setPending] = useState<PendingDelete | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadPage(true);
    void loadCurrent();
  }, [loadPage, loadCurrent]);

  const hasMore = nextCursor !== null;
  const runningCount = useMemo(() => items.filter((job) => job.status === 'running').length, [items]);

  function requestClearAll() {
    if (runningCount > 0) {
      notify('任务正在运行，请等待完成后操作', { tone: 'warn' });
      return;
    }
    setPending({ kind: 'all' });
  }

  async function confirmDelete() {
    if (!pending) return;
    setBusy(true);
    try {
      if (pending.kind === 'one') {
        await deleteOne(pending.job.id);
        notify('删除成功', { tone: 'ok' });
      } else {
        await deleteAll();
        notify('已清空所有历史任务', { tone: 'ok' });
      }
      setPending(null);
    } catch (err) {
      notify(pending.kind === 'one' ? '删除失败' : '清空失败', {
        description: errorMessage(err),
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="@container flex h-full min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-5 py-3">
        <PageHeader
          title="历史任务"
          description="每次运行的评论结果、耗时与失败原因。运行中的任务不可删除。"
          actions={
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/tools/web-qa/config">
                  <ArrowLeft className="size-3.5" strokeWidth={1.7} />
                  返回配置
                </Link>
              </Button>
              <Button variant="danger" size="sm" disabled={items.length === 0} onClick={requestClearAll}>
                <Trash2 className="size-3.5" strokeWidth={1.7} />
                清空所有
              </Button>
            </>
          }
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {error ? (
          <Alert tone="danger" title="读取历史任务失败" className="mb-3">
            {error}
          </Alert>
        ) : null}

        {loading && items.length === 0 ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Surface key={index} padding="sm" className="flex flex-col gap-2">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </Surface>
            ))}
          </div>
        ) : items.length === 0 ? (
          <Surface>
            <EmptyState
              icon={<History className="size-7" strokeWidth={1.4} />}
              title="暂无任务历史记录"
              description="在任务配置页保存配置并开始第一个任务后，运行结果会出现在这里。"
              action={
                <Button variant="primary" size="sm" asChild>
                  <Link to="/tools/web-qa/config">前往任务配置</Link>
                </Button>
              }
            />
          </Surface>
        ) : (
          <div className="flex flex-col gap-3">
            {items.map((job) => (
              <JobCard key={job.id} job={job} onDelete={() => setPending({ kind: 'one', job })} />
            ))}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between">
          <span className="text-meta text-[var(--text-tertiary)]">
            已加载 {items.length} / {total}
          </span>
          {hasMore ? (
            <Button variant="secondary" size="sm" loading={loading} onClick={() => void loadPage(false)}>
              {loading ? '加载中…' : '加载更多'}
            </Button>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === 'all' ? '清空历史任务' : '删除任务'}
        description={
          pending?.kind === 'all'
            ? '确定要清空所有历史任务吗？此操作不可恢复。'
            : '确定要删除这个任务吗？此操作不可恢复。'
        }
        confirmLabel="确定"
        cancelLabel="取消"
        tone="danger"
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

function JobCard({ job, onDelete }: { job: JobSummary; onDelete: () => void }) {
  const running = job.status === 'running';
  const { attemptRate, confirmedRate } = ratesFor(job);
  return (
    <Surface
      padding="sm"
      interactive
      className="transition-shadow duration-200 hover:shadow-[var(--shadow-e2)]"
    >
      <div className="flex items-start justify-between gap-3">
        <Link
          to="/tools/web-qa/detail/$jobId"
          params={{ jobId: job.id }}
          className="flex min-w-0 flex-1 flex-col gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={job.status} />
            <span className="text-dense text-[var(--text-secondary)]">
              评论成功 {job.counts.confirmed} 次
            </span>
          </div>

          <div className="flex flex-col gap-0.5 text-dense text-[var(--text-secondary)]">
            <div>
              <span className="text-[var(--text-tertiary)]">开始时间：</span>
              {formatTimestamp(job.startedAt)}
            </div>
            {job.endedAt ? (
              <div>
                <span className="text-[var(--text-tertiary)]">结束时间：</span>
                {formatTimestamp(job.endedAt)}
              </div>
            ) : null}
            <div>
              <span className="text-[var(--text-tertiary)]">持续时间：</span>
              {formatElapsed(job.startedAt, job.endedAt)}
            </div>
            <div>
              <span className="text-[var(--text-tertiary)]">处理视频：</span>
              {processedFor(job)} 个
            </div>
            <div className="max-w-full truncate text-meta text-[var(--text-tertiary)]" title={job.url}>
              目标地址：{job.url}
            </div>
          </div>

          {job.status === 'error' && job.errorMessage ? (
            <div className="text-dense text-[var(--danger-ink)]">
              <span className="text-[var(--text-tertiary)]">错误信息：</span>
              {job.errorMessage}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-[var(--text-tertiary)]">
            <span>尝试：{job.counts.attempted}</span>
            <span>尝试成功率：{formatRate(attemptRate)}</span>
            <span>
              确认成功率：
              <span className="text-[var(--ok-ink)]">{formatRate(confirmedRate)}</span>
            </span>
          </div>
        </Link>

        <Button
          variant="ghost"
          size="sm"
          disabled={running}
          title={running ? '任务正在运行，无法删除' : '删除'}
          aria-label={running ? '运行中的任务不可删除' : '删除任务'}
          className="shrink-0 text-[var(--danger-ink)] hover:bg-[var(--danger-tint)] hover:text-[var(--danger-ink)]"
          onClick={() => {
            if (running) {
              notify('任务正在运行，无法删除', { tone: 'warn' });
              return;
            }
            onDelete();
          }}
        >
          <Trash2 className="size-4" strokeWidth={1.7} />
        </Button>
      </div>
    </Surface>
  );
}
