import type { StepPage, StepRecord } from '@tact/contracts';
import {
  Badge,
  Button,
  EmptyState,
  SegmentedControl,
  Surface,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@tact/design-system';
import { FileSearch } from 'lucide-react';
import { useMemo } from 'react';

export type StepFilter = 'all' | 'commented';

interface StepsTableProps {
  steps: StepPage | null;
  filter: StepFilter;
  commentCount: number;
  onFilterChange: (filter: StepFilter) => void;
  loadingMore: boolean;
  onLoadMore: () => void;
}

function formatWatchDuration(ms: number | null): string {
  if (ms === null) return '-';
  return `${(ms / 1000).toFixed(1)} 秒`;
}

/**
 * 视频观看记录：沿用参考产品的字段与「全部 / 已评论」筛选，
 * 数据来自 tact 的步骤明细，保留游标分页与 status_code === 0 才确认的口径。
 */
export function StepsTable({
  steps,
  filter,
  commentCount,
  onFilterChange,
  loadingMore,
  onLoadMore,
}: StepsTableProps) {
  const items = steps?.items ?? [];
  const visibleSteps = useMemo(
    () => (filter === 'all' ? items : items.filter((step) => step.outcome === 'confirmed')),
    [items, filter],
  );

  return (
    <Surface padding="none" className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h2 className="text-body font-medium text-[var(--text-primary)]">视频观看记录</h2>
        <SegmentedControl
          ariaLabel="视频记录筛选"
          value={filter}
          onChange={onFilterChange}
          options={[
            { value: 'all', label: `全部 (${steps?.total ?? 0})` },
            { value: 'commented', label: `已评论 (${commentCount})` },
          ]}
        />
      </div>

      {visibleSteps.length === 0 ? (
        <EmptyState
          icon={<FileSearch className="size-7" strokeWidth={1.4} />}
          title="暂无视频记录"
          description="任务开始处理后，每条视频的观看与评论记录会出现在这里。"
        />
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>作者</TableHead>
                <TableHead>视频描述</TableHead>
                <TableHead>视频标签</TableHead>
                <TableHead>观看时长</TableHead>
                <TableHead>评论状态</TableHead>
                <TableHead>评论内容/跳过原因</TableHead>
                <TableHead>视频链接</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleSteps.map((step) => (
                <RecordRow key={step.id} step={step} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {steps && steps.nextSeq !== null ? (
        <div className="flex justify-center border-t border-[var(--border-subtle)] px-4 py-3">
          <Button variant="secondary" size="sm" loading={loadingMore} onClick={onLoadMore}>
            {loadingMore ? '加载中…' : '加载更多'}
          </Button>
        </div>
      ) : null}
    </Surface>
  );
}

function RecordRow({ step }: { step: StepRecord }) {
  const commented = step.outcome === 'confirmed';
  const content = commented ? (step.fixture ?? '—') : (step.skipReason ?? step.detail ?? '—');
  return (
    <TableRow>
      <TableCell className="max-w-[120px]">
        <span className="block truncate" title={step.author || undefined}>
          {step.author || '-'}
        </span>
      </TableCell>
      <TableCell className="max-w-[200px]">
        <span className="block truncate" title={step.title || step.itemKey}>
          {step.title || step.itemKey}
        </span>
      </TableCell>
      <TableCell className="max-w-[150px]">
        <span className="block truncate" title={step.tags.join(', ') || undefined}>
          {step.tags.join(', ') || '-'}
        </span>
      </TableCell>
      <TableCell className="whitespace-nowrap text-meta" muted>
        {formatWatchDuration(step.attemptMs)}
      </TableCell>
      <TableCell>
        <Badge tone={commented ? 'ok' : 'neutral'}>{commented ? '已评论' : '未评论'}</Badge>
      </TableCell>
      <TableCell className="max-w-[220px]">
        <span className="block truncate" title={content}>
          {content}
        </span>
      </TableCell>
      <TableCell className="whitespace-nowrap">
        {step.url ? (
          <a
            href={step.url}
            target="_blank"
            rel="noreferrer"
            className="text-dense text-[var(--info-ink)] hover:underline"
          >
            查看视频
          </a>
        ) : (
          <span className="text-[var(--text-tertiary)]">-</span>
        )}
      </TableCell>
    </TableRow>
  );
}
