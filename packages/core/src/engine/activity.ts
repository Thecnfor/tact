import type { ActivityPolicy, Item } from '@tact/contracts';

/** Signal count at which the "first 5 only" rule kicks in. */
export const RICH_SIGNAL_THRESHOLD = 5;
const RICH_SAMPLE = 5;

export interface ActivityVerdict {
  active: boolean;
  detail: string;
}

function countRecent(timestamps: number[], now: number, windowSecs: number): number {
  let count = 0;
  for (const t of timestamps) {
    const age = now - t;
    if (age >= 0 && age <= windowSecs) count += 1;
  }
  return count;
}

function windowLabel(hours: number): string {
  if (hours > 0 && hours % 24 === 0) return `${hours / 24}天`;
  return `${hours}小时`;
}

/** `now` is Unix seconds, same unit as `item.signalTimestamps`. */
export function checkActivity(item: Item, policy: ActivityPolicy, now: number): ActivityVerdict {
  if (!policy.enabled) return { active: true, detail: '已关闭活跃度检查' };

  const signals = item.signalTimestamps.filter((t) => t > 0);
  const total = item.totalSignals > 0 ? item.totalSignals : signals.length;
  if (total > 0 && signals.length === 0) {
    return { active: false, detail: '信号数据格式异常' };
  }

  if (total >= RICH_SIGNAL_THRESHOLD) {
    const windowHours = Math.max(0, policy.richWindowHours);
    const windowSecs = windowHours * 3600;
    const sample = signals.slice(0, Math.min(signals.length, RICH_SAMPLE));
    const recent = countRecent(sample, now, windowSecs);
    const label = windowLabel(windowHours);
    const need = policy.richMinRecent;
    if (recent >= need) {
      return { active: true, detail: `前${RICH_SAMPLE}条信号中有${recent}条在${label}内，符合活跃标准` };
    }
    return {
      active: false,
      detail: `前${RICH_SAMPLE}条信号中有${recent}条在${label}内，需≥${need}条，未达活跃标准`,
    };
  }

  const windowHours = Math.max(0, policy.sparseWindowHours);
  const windowSecs = windowHours * 3600;
  const recent = countRecent(signals, now, windowSecs);
  const label = windowLabel(windowHours);
  const need = policy.sparseMinRecent;
  if (recent >= need) {
    return { active: true, detail: `信号数量为${total}，有${recent}条在${label}内，符合活跃标准` };
  }
  return {
    active: false,
    detail: `信号数量为${total}，有${recent}条在${label}内，需≥${need}条，未达活跃标准`,
  };
}
