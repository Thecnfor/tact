import type { DwellConfig, Settings } from '@tact/contracts';
import { Checkbox, Field, Label, Surface, Tooltip } from '@tact/design-system';
import { CircleHelp } from 'lucide-react';
import { useState } from 'react';
import { CollapseSection } from '../../components/CollapseSection';
import { clampInt } from '../../lib/utils';
import { KeywordBlockingCard } from './KeywordBlockingCard';

interface RunSettingsCardProps {
  draft: Settings;
  disabled: boolean;
  update: (updater: (draft: Settings) => Settings) => void;
}

/**
 * 运行设置：评论次数、模拟观看/活跃度判定、运行保护上限与关键词屏蔽。
 * 所有输入在变更时就 clamp 到合法区间，保证本地校验与后端校验口径一致。
 */
export function RunSettingsCard({ draft, disabled, update }: RunSettingsCardProps) {
  const [runtimeOpen, setRuntimeOpen] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <Surface className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="max-actions">评论次数：</Label>
          <Field
            id="max-actions"
            type="number"
            inputMode="numeric"
            min={1}
            max={999}
            value={draft.limits.maxActions}
            disabled={disabled}
            placeholder="输入评论次数"
            onChange={(event) =>
              update((current) => ({
                ...current,
                limits: {
                  ...current.limits,
                  maxActions: clampInt(Number(event.target.value), 1, 999),
                },
              }))
            }
          />
        </div>
      </Surface>

      <Surface className="@container flex flex-col gap-3">
        <CollapseSection
          title="运行设置"
          open={runtimeOpen}
          onToggle={() => setRuntimeOpen((value) => !value)}
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-dense text-[var(--text-primary)]">
              <Checkbox
                id="simulate-watch-before-comment"
                checked={draft.dwell.enabled}
                disabled={disabled}
                onChange={(event) =>
                  update((current) => ({
                    ...current,
                    dwell: { ...current.dwell, enabled: event.target.checked },
                  }))
                }
              />
              <Label htmlFor="simulate-watch-before-comment" className="font-normal">
                是否模拟真人先观看视频再评论
              </Label>
            </div>

            {draft.dwell.enabled ? (
              <div className="flex flex-col gap-2 py-1">
                <div className="text-dense text-[var(--text-secondary)]">
                  视频将随机播放
                  <span className="px-1 font-medium text-[var(--ok-ink)]">{draft.dwell.minSeconds}秒</span>至
                  <span className="px-1 font-medium text-[var(--ok-ink)]">{draft.dwell.maxSeconds}秒</span>
                  后评论
                </div>
                <DualRange
                  value={draft.dwell}
                  disabled={disabled}
                  onChange={(minSeconds, maxSeconds) =>
                    update((current) => ({
                      ...current,
                      dwell: { ...current.dwell, minSeconds, maxSeconds },
                    }))
                  }
                />
              </div>
            ) : null}

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 text-dense text-[var(--text-primary)]">
                <Checkbox
                  id="only-comment-active-video"
                  checked={draft.activity.enabled}
                  disabled={disabled}
                  onChange={(event) =>
                    update((current) => ({
                      ...current,
                      activity: { ...current.activity, enabled: event.target.checked },
                    }))
                  }
                />
                <Label htmlFor="only-comment-active-video" className="font-normal">
                  只评论活跃视频
                </Label>
              </div>
              <Tooltip content="开启此选项将会只评论2天人有人评论的视频">
                <button
                  type="button"
                  aria-label="只评论活跃视频说明"
                  className="inline-flex rounded-sm text-[var(--text-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  <CircleHelp className="size-4" strokeWidth={1.6} />
                </button>
              </Tooltip>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-meta text-[var(--text-tertiary)]">活跃度判定阈值</span>
              <div className="grid grid-cols-2 gap-3 @md:grid-cols-4">
                <NumberField
                  id="rich-min"
                  label="丰富信号最少条数"
                  value={draft.activity.richMinRecent}
                  min={1}
                  max={99}
                  disabled={disabled || !draft.activity.enabled}
                  onChange={(richMinRecent) =>
                    update((current) => ({
                      ...current,
                      activity: { ...current.activity, richMinRecent },
                    }))
                  }
                />
                <NumberField
                  id="rich-window"
                  label="丰富信号窗口（小时）"
                  value={draft.activity.richWindowHours}
                  min={1}
                  max={720}
                  disabled={disabled || !draft.activity.enabled}
                  onChange={(richWindowHours) =>
                    update((current) => ({
                      ...current,
                      activity: { ...current.activity, richWindowHours },
                    }))
                  }
                />
                <NumberField
                  id="sparse-min"
                  label="稀疏信号最少条数"
                  value={draft.activity.sparseMinRecent}
                  min={1}
                  max={99}
                  disabled={disabled || !draft.activity.enabled}
                  onChange={(sparseMinRecent) =>
                    update((current) => ({
                      ...current,
                      activity: { ...current.activity, sparseMinRecent },
                    }))
                  }
                />
                <NumberField
                  id="sparse-window"
                  label="稀疏信号窗口（小时）"
                  value={draft.activity.sparseWindowHours}
                  min={1}
                  max={720}
                  disabled={disabled || !draft.activity.enabled}
                  onChange={(sparseWindowHours) =>
                    update((current) => ({
                      ...current,
                      activity: { ...current.activity, sparseWindowHours },
                    }))
                  }
                />
              </div>
            </div>

            <div className="h-px w-full bg-[var(--border-subtle)]" />
            <span className="text-meta text-[var(--text-tertiary)]">运行保护</span>
            <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
              <NumberField
                id="max-duration"
                label="最长运行时长（秒）"
                value={draft.limits.maxDurationSeconds}
                min={60}
                max={86400}
                disabled={disabled}
                onChange={(maxDurationSeconds) =>
                  update((current) => ({
                    ...current,
                    limits: { ...current.limits, maxDurationSeconds },
                  }))
                }
              />
              <NumberField
                id="failure-limit"
                label="连续失败熔断（次）"
                value={draft.limits.consecutiveFailureLimit}
                min={1}
                max={99}
                disabled={disabled}
                onChange={(consecutiveFailureLimit) =>
                  update((current) => ({
                    ...current,
                    limits: { ...current.limits, consecutiveFailureLimit },
                  }))
                }
              />
            </div>
          </div>
        </CollapseSection>
      </Surface>

      <KeywordBlockingCard draft={draft} disabled={disabled} update={update} />
    </div>
  );
}

function DualRange({
  value,
  disabled,
  onChange,
}: {
  value: DwellConfig;
  disabled: boolean;
  onChange: (minSeconds: number, maxSeconds: number) => void;
}) {
  const leftPct = (value.minSeconds / 60) * 100;
  const rightPct = (value.maxSeconds / 60) * 100;
  const inputClass =
    'pointer-events-none absolute inset-0 h-6 w-full appearance-none bg-transparent ' +
    '[&::-webkit-slider-runnable-track]:h-6 [&::-webkit-slider-runnable-track]:bg-transparent ' +
    '[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none ' +
    '[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 ' +
    '[&::-webkit-slider-thumb]:border-[var(--accent-primary)] [&::-webkit-slider-thumb]:bg-[var(--surface-base)] ' +
    '[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full ' +
    '[&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-[var(--accent-primary)] ' +
    '[&::-moz-range-thumb]:bg-[var(--surface-base)] disabled:opacity-45';

  return (
    <div className="relative h-6 select-none">
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-[var(--border-default)]" />
      <div
        className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-[var(--ok-solid)]"
        style={{ left: `${leftPct}%`, right: `${100 - rightPct}%` }}
      />
      <input
        type="range"
        min={0}
        max={60}
        step={1}
        value={value.minSeconds}
        disabled={disabled}
        aria-label="最短观看时长（秒）"
        onChange={(event) =>
          onChange(clampInt(Number(event.target.value), 0, value.maxSeconds), value.maxSeconds)
        }
        className={inputClass}
      />
      <input
        type="range"
        min={0}
        max={60}
        step={1}
        value={value.maxSeconds}
        disabled={disabled}
        aria-label="最长观看时长（秒）"
        onChange={(event) =>
          onChange(value.minSeconds, clampInt(Number(event.target.value), value.minSeconds, 60))
        }
        className={inputClass}
      />
    </div>
  );
}

function NumberField({
  id,
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Field
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(clampInt(Number(event.target.value), min, max))}
      />
    </div>
  );
}
