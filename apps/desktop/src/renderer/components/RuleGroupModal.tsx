import type { Matcher, MatcherField, Relation, RuleGroupNode, RuleKind } from '@tact/contracts';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  Field,
  Label,
  Select,
  Textarea,
  Tooltip,
} from '@tact/design-system';
import { useEffect, useState } from 'react';
import { aiSettingsGet } from '../lib/api';
import { RadioGroup } from './RadioGroup';

const RULE_TYPE_OPTIONS = [
  { value: 'manual' as const, label: '手动配置规则' },
  { value: 'ai' as const, label: 'AI判断' },
];

const RELATION_OPTIONS = [
  { value: 'or', label: '任一满足' },
  { value: 'and', label: '全部满足' },
];

const FIELD_OPTIONS: ReadonlyArray<{ value: MatcherField; label: string }> = [
  { value: 'nickName', label: '作者名称' },
  { value: 'title', label: '视频描述' },
  { value: 'tag', label: '视频标签' },
];

export interface RuleGroupFormValue {
  kind: RuleKind;
  name: string;
  relation: Relation;
  matchers: Matcher[];
  aiPrompt: string;
}

interface RuleGroupModalProps {
  open: boolean;
  title: string;
  initial: RuleGroupNode | null;
  disabled?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (value: RuleGroupFormValue) => void;
}

export function RuleGroupModal({
  open,
  title,
  initial,
  disabled = false,
  onOpenChange,
  onConfirm,
}: RuleGroupModalProps) {
  const [aiConfigured, setAiConfigured] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<RuleKind>('manual');
  const [relation, setRelation] = useState<Relation>('or');
  const [matchers, setMatchers] = useState<Matcher[]>([{ field: 'nickName', keyword: '' }]);
  const [aiPrompt, setAiPrompt] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setKind(initial?.kind ?? 'manual');
    setRelation(initial?.relation ?? 'or');
    setMatchers(
      initial && initial.matchers.length > 0
        ? initial.matchers.map((matcher) => ({ ...matcher }))
        : [{ field: 'nickName', keyword: '' }],
    );
    setAiPrompt(initial?.aiPrompt ?? '');
  }, [open, initial]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void aiSettingsGet()
      .then((settings) => {
        if (!cancelled) setAiConfigured(settings.hasApiKey && settings.model.trim().length > 0);
      })
      .catch(() => {
        if (!cancelled) setAiConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const patchMatcher = (index: number, patch: Partial<Matcher>) => {
    setMatchers((current) => current.map((matcher, i) => (i === index ? { ...matcher, ...patch } : matcher)));
  };

  const addMatcher = () => {
    setMatchers((current) => [...current, { field: 'nickName', keyword: '' }]);
  };

  const removeMatcher = (index: number) => {
    setMatchers((current) => (current.length > 1 ? current.filter((_, i) => i !== index) : current));
  };

  const handleConfirm = () => {
    if (!name.trim()) return;
    onConfirm({ kind, name, relation, matchers, aiPrompt });
  };

  const aiRadio = (
    <label
      className={
        aiConfigured && !disabled
          ? 'inline-flex items-center gap-1.5 text-dense text-[var(--text-primary)]'
          : 'inline-flex items-center gap-1.5 text-dense text-[var(--text-tertiary)]'
      }
    >
      <input
        type="radio"
        name="rule-type"
        value="ai"
        checked={kind === 'ai'}
        disabled={!aiConfigured || disabled}
        onChange={() => setKind('ai')}
        className="size-3.5 shrink-0 accent-[var(--accent-primary)] disabled:opacity-45"
      />
      AI判断
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width="max-w-[600px]" ariaLabel={title}>
        <div className="flex flex-col gap-4 p-5">
          <DialogTitle>{title}</DialogTitle>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rule-group-name">
              <span className="mr-0.5 text-[var(--danger-ink)]">*</span>规则组名称
            </Label>
            <Field
              id="rule-group-name"
              value={name}
              disabled={disabled}
              placeholder="请输入规则组名称"
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>
              <span className="mr-0.5 text-[var(--danger-ink)]">*</span>规则类型
            </Label>
            <div className="flex flex-wrap items-center gap-4">
              <RadioGroup
                name="rule-type"
                value={kind}
                onChange={setKind}
                disabled={disabled}
                options={RULE_TYPE_OPTIONS.filter((option) => option.value !== 'ai')}
              />
              {aiConfigured ? (
                aiRadio
              ) : (
                <Tooltip
                  content={
                    <span>
                      请前往<strong className="px-1">全局设置-模型设置</strong>
                      ，完成AI相关配置后启用
                    </span>
                  }
                >
                  <span
                    className="inline-flex cursor-not-allowed"
                    title="请前往 全局设置-模型设置，完成AI相关配置后启用"
                  >
                    {aiRadio}
                  </span>
                </Tooltip>
              )}
            </div>
          </div>

          {kind === 'ai' ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="rule-ai-prompt">
                <span className="mr-0.5 text-[var(--danger-ink)]">*</span>AI提示词
              </Label>
              <Textarea
                id="rule-ai-prompt"
                rows={5}
                maxLength={1000}
                value={aiPrompt}
                disabled={disabled}
                placeholder="请输入提示词，描述您希望AI以什么规则判断是否观看视频"
                onChange={(event) => setAiPrompt(event.target.value)}
              />
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label>
                  <span className="mr-0.5 text-[var(--danger-ink)]">*</span>规则关系
                </Label>
                <Select
                  ariaLabel="规则关系"
                  className="w-full"
                  placeholder="规则关系"
                  value={relation}
                  options={RELATION_OPTIONS}
                  disabled={disabled}
                  onValueChange={(value) => setRelation(value as Relation)}
                />
              </div>

              <div className="flex flex-col gap-2">
                <Label>
                  <span className="mr-0.5 text-[var(--danger-ink)]">*</span>规则列表
                </Label>
                {matchers.map((matcher, index) => (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <Select
                      ariaLabel={`规则 ${index + 1} 字段`}
                      className="w-[116px] shrink-0"
                      placeholder="选择类型"
                      value={matcher.field}
                      options={FIELD_OPTIONS}
                      disabled={disabled}
                      onValueChange={(value) => patchMatcher(index, { field: value as MatcherField })}
                    />
                    <span className="shrink-0 whitespace-nowrap text-dense text-[var(--text-secondary)]">
                      包含关键字
                    </span>
                    <Field
                      value={matcher.keyword}
                      disabled={disabled}
                      placeholder="输入关键字"
                      className="min-w-[140px] flex-1"
                      onChange={(event) => patchMatcher(index, { keyword: event.target.value })}
                    />
                    {matchers.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        className="text-[var(--danger-ink)] hover:bg-[var(--danger-tint)] hover:text-[var(--danger-ink)]"
                        onClick={() => removeMatcher(index)}
                      >
                        删除
                      </Button>
                    ) : null}
                  </div>
                ))}
                <div>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    className="text-[var(--info-ink)] hover:bg-[var(--info-tint)] hover:text-[var(--info-ink)]"
                    onClick={addMatcher}
                  >
                    添加条件
                  </Button>
                </div>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost" disabled={disabled}>
                取消
              </Button>
            </DialogClose>
            <Button variant="primary" disabled={disabled} onClick={handleConfirm}>
              确定
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
