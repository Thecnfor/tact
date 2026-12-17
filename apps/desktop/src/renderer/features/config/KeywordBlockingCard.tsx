import type { Settings } from '@tact/contracts';
import { Button, Field, Label, Surface } from '@tact/design-system';
import { useState } from 'react';
import { CollapseSection } from '../../components/CollapseSection';

interface KeywordBlockingCardProps {
  draft: Settings;
  disabled: boolean;
  update: (updater: (draft: Settings) => Settings) => void;
}

function KeywordList({
  label,
  values,
  disabled,
  onChange,
}: {
  label: string;
  values: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      {values.map((value, index) => (
        <div key={index} className="flex items-center gap-2">
          <Field
            value={value}
            disabled={disabled}
            placeholder="输入关键词"
            onChange={(event) =>
              onChange(values.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)))
            }
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="shrink-0 text-[var(--danger-ink)] hover:bg-[var(--danger-tint)] hover:text-[var(--danger-ink)]"
            onClick={() => onChange(values.filter((_, itemIndex) => itemIndex !== index))}
          >
            删除
          </Button>
        </div>
      ))}
      <div>
        <Button variant="secondary" size="sm" disabled={disabled} onClick={() => onChange([...values, ''])}>
          添加
        </Button>
      </div>
    </div>
  );
}

/** 关键词屏蔽：作者昵称与视频描述两组词表，命中任意一条即跳过。 */
export function KeywordBlockingCard({ draft, disabled, update }: KeywordBlockingCardProps) {
  const [open, setOpen] = useState(false);

  return (
    <Surface className="flex flex-col gap-3">
      <CollapseSection
        title="关键词屏蔽设置"
        subtitle="若视频命中设置的关键词，则跳过视频"
        open={open}
        onToggle={() => setOpen((value) => !value)}
      >
        <div className="flex flex-col gap-4">
          <KeywordList
            label="作者昵称"
            values={draft.authorBlockKeywords}
            disabled={disabled}
            onChange={(authorBlockKeywords) => update((current) => ({ ...current, authorBlockKeywords }))}
          />
          <KeywordList
            label="视频描述"
            values={draft.blockKeywords}
            disabled={disabled}
            onChange={(blockKeywords) => update((current) => ({ ...current, blockKeywords }))}
          />
        </div>
      </CollapseSection>
    </Surface>
  );
}
