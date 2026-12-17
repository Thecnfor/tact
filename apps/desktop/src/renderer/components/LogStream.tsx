import type { JobEvent } from '@tact/contracts';
import { Alert, Button, cn, Select } from '@tact/design-system';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTimeOfDay } from '../lib/utils';

/**
 * Kinds that need the operator's attention: `challenge` is the human handoff,
 * rendered as a full-width banner while the run waits for a person.
 */
const ALERT_KINDS = new Set(['challenge', 'challenge-timeout', 'challenge-error']);

const KIND_LABEL: Record<string, string> = {
  ready: '就绪',
  loaded: '已加载',
  processing: '处理中',
  attempt: '提交中',
  confirmed: '评论成功',
  failed: '失败',
  'fast-skip': '跳过',
  'skip-blocked': '屏蔽词',
  'skip-nonstandard': '非常规',
  'item-miss': '元信息缺失',
  activity: '活跃度',
  inactive: '活跃度不足',
  dwell: '观看',
  browse: '浏览',
  'open-panel': '评论区',
  challenge: '需人工验证',
  'challenge-cleared': '验证已通过',
  'challenge-timeout': '验证超时',
  'challenge-error': '验证异常',
  'sidecar:state': '进程状态',
  completed: '结束',
  log: '记录',
};

const KIND_COLOR: Record<string, string> = {
  ready: 'text-[var(--ok-ink)]',
  loaded: 'text-[var(--ok-ink)]',
  processing: 'text-[var(--text-primary)]',
  attempt: 'text-[var(--accent-primary)]',
  confirmed: 'text-[var(--ok-ink)]',
  failed: 'text-[var(--danger-ink)]',
  'fast-skip': 'text-[var(--text-tertiary)]',
  'skip-blocked': 'text-[var(--warn-ink)]',
  'skip-nonstandard': 'text-[var(--text-tertiary)]',
  'item-miss': 'text-[var(--warn-ink)]',
  activity: 'text-[var(--text-tertiary)]',
  inactive: 'text-[var(--warn-ink)]',
  dwell: 'text-[var(--text-tertiary)]',
  browse: 'text-[var(--text-tertiary)]',
  'open-panel': 'text-[var(--text-tertiary)]',
  challenge: 'text-[var(--warn-ink)]',
  'challenge-cleared': 'text-[var(--ok-ink)]',
  'challenge-timeout': 'text-[var(--danger-ink)]',
  'challenge-error': 'text-[var(--danger-ink)]',
  'sidecar:state': 'text-[var(--warn-ink)]',
  completed: 'text-[var(--accent-primary)]',
  log: 'text-[var(--text-tertiary)]',
};

interface LogStreamProps {
  events: JobEvent[];
  className?: string;
  autoScroll?: boolean;
}

export function LogStream({ events, className, autoScroll = true }: LogStreamProps) {
  const [kindFilter, setKindFilter] = useState('all');
  const [follow, setFollow] = useState(autoScroll);
  const scroller = useRef<HTMLDivElement>(null);

  const kinds = useMemo(() => {
    const unique = new Set<string>();
    for (const event of events) unique.add(event.kind);
    return [...unique].sort();
  }, [events]);

  const filterOptions = useMemo(
    () => [
      { value: 'all', label: '全部类型' },
      ...kinds.map((kind) => ({ value: kind, label: KIND_LABEL[kind] ?? kind, hint: kind })),
    ],
    [kinds],
  );

  const visible = useMemo(
    () => (kindFilter === 'all' ? events : events.filter((event) => event.kind === kindFilter)),
    [events, kindFilter],
  );

  // A replayed job may not contain the previously selected kind.
  useEffect(() => {
    if (kindFilter !== 'all' && !kinds.includes(kindFilter)) setKindFilter('all');
  }, [kinds, kindFilter]);

  useEffect(() => {
    if (!follow) return;
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [follow]);

  return (
    <div
      className={cn(
        'flex min-h-0 flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)]',
        className,
      )}
    >
      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
        <span className="text-dense font-medium">运行日志</span>
        <span className="text-meta text-[var(--text-tertiary)]">{visible.length} 条</span>
        <div className="ml-auto flex items-center gap-1.5">
          <Select
            ariaLabel="日志类型过滤"
            size="sm"
            className="w-36"
            value={kindFilter}
            options={filterOptions}
            onValueChange={setKindFilter}
          />
          <Button
            variant={follow ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setFollow((value) => !value)}
          >
            {follow ? '跟随中' : '已暂停'}
          </Button>
        </div>
      </div>

      <div
        ref={scroller}
        onScroll={() => {
          const node = scroller.current;
          if (!node) return;
          const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
          if (!atBottom && follow) setFollow(false);
        }}
        className="font-mono-code min-h-0 flex-1 overflow-y-auto px-3 py-2 text-dense leading-relaxed"
      >
        {visible.length === 0 ? (
          <p className="py-6 text-center text-dense text-[var(--text-tertiary)]">暂无日志</p>
        ) : (
          visible.map((event) =>
            ALERT_KINDS.has(event.kind) ? (
              <Alert
                key={`${event.jobId}-${event.seq}`}
                tone={event.kind === 'challenge' ? 'warn' : 'danger'}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-code text-meta opacity-75">{formatTimeOfDay(event.at)}</span>
                    <span>{KIND_LABEL[event.kind] ?? event.kind}</span>
                  </span>
                }
                className="my-1.5"
              >
                <span className="break-words">{event.message}</span>
                {event.kind === 'challenge' ? (
                  <span className="mt-1 block text-meta opacity-85">
                    请在弹出的浏览器窗口中完成验证，任务正在等待…
                  </span>
                ) : null}
              </Alert>
            ) : (
              <div key={`${event.jobId}-${event.seq}`} className="flex gap-2 py-px">
                <span className="shrink-0 text-[var(--text-tertiary)]">{formatTimeOfDay(event.at)}</span>
                <span
                  className={cn(
                    'w-24 shrink-0 truncate',
                    KIND_COLOR[event.kind] ?? 'text-[var(--text-tertiary)]',
                  )}
                >
                  {KIND_LABEL[event.kind] ?? event.kind}
                </span>
                <span className="min-w-0 break-words text-[var(--text-primary)]">{event.message}</span>
              </div>
            ),
          )
        )}
      </div>
    </div>
  );
}
