import type { JobStatus } from '@tact/contracts';
import { Badge, type Tone } from '@tact/design-system';

const LABEL: Record<JobStatus, string> = {
  running: '运行中',
  completed: '已完成',
  stopped: '已停止',
  error: '异常错误',
};

const TONE: Record<JobStatus, Tone> = {
  running: 'accent',
  completed: 'ok',
  stopped: 'neutral',
  error: 'danger',
};

export function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <Badge tone={TONE[status]}>
      {status === 'running' ? (
        <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden="true" />
      ) : null}
      {LABEL[status]}
    </Badge>
  );
}
