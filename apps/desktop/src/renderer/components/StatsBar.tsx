import type { Job } from '@tact/contracts';
import type { ReactNode } from 'react';
import { formatElapsed, formatRate, formatTimestamp } from '../lib/utils';
import { StatusBadge } from './StatusBadge';

/**
 * 任务统计条，沿用参考产品的字段与排版：
 * 任务状态 / 评论成功 N 次 / 处理视频 N 个 / 评论成功率 / 开始时间 / 结束时间。
 * 评论成功率按参考产品口径 = 评论成功数 ÷ 处理视频数；tact 额外保留下方双口径成功率。
 */
export function StatsBar({ job, processed }: { job: Job; processed: number }) {
  const { counts } = job;
  const successRate = processed > 0 ? `${((counts.confirmed / processed) * 100).toFixed(1)}%` : '0%';
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 @md:grid-cols-4">
        <Stat label="任务状态">
          <StatusBadge status={job.status} />
        </Stat>
        <Stat label="评论成功">
          <span className="text-subtitle font-semibold text-[var(--text-primary)]">
            {counts.confirmed} 次
          </span>
        </Stat>
        <Stat label="处理视频">
          <span className="text-subtitle font-semibold text-[var(--text-primary)]">{processed} 个</span>
        </Stat>
        <Stat label="评论成功率">
          <span className="text-subtitle font-semibold text-[var(--text-primary)]">{successRate}</span>
        </Stat>
      </div>

      <div className="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <Stat label="开始时间">
          <span className="text-dense text-[var(--text-secondary)]">{formatTimestamp(job.startedAt)}</span>
        </Stat>
        <Stat label="结束时间">
          <span className="text-dense text-[var(--text-secondary)]">{formatTimestamp(job.endedAt)}</span>
        </Stat>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-subtle)] pt-2 text-meta text-[var(--text-tertiary)]">
        <span>耗时：{formatElapsed(job.startedAt, job.endedAt)}</span>
        <span>尝试：{counts.attempted}</span>
        <span
          title={`尝试 ${counts.attempted} ÷ 已处理 ${counts.attempted + counts.skipped + counts.untracked}（含跳过与未追踪）`}
        >
          尝试成功率：{formatRate(job.attemptRate)}
        </span>
        <span
          title={`确认 ${counts.confirmed} ÷ 尝试 ${counts.attempted}；仅统计发布响应 status_code === 0 的评论`}
        >
          确认成功率：<span className="text-[var(--ok-ink)]">{formatRate(job.confirmedRate)}</span>
        </span>
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-dense text-[var(--text-tertiary)]">{label}</span>
      {children}
    </div>
  );
}
