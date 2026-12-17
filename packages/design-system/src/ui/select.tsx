import { Select as RSelect } from 'radix-ui';
import type React from 'react';
import { cn } from '../index.js';

/**
 * shadcn 结构的 Radix Select。
 *
 * 与原生 <select> 的差别只在展开后的外观与动效：类型选择、键盘、读屏、
 * 表单语义全部交给 Radix。业务页统一用这个组件，不再直接写 <select>。
 */

export interface SelectOption {
  value: string;
  label: string;
  /** 选项右侧的补充说明，例如日期或口径。 */
  hint?: string;
  /** 选项文字后的静态预览节点，例如涨跌配色的红绿样例。 */
  preview?: React.ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: ReadonlyArray<SelectOption>;
  ariaLabel: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  className?: string;
  disabled?: boolean;
  /** 触发器前置图标，用于「时点」「模式」这类带语义的选择。 */
  icon?: React.ReactNode;
  /** 触发器内紧跟在选中值后面的静态预览节点，例如涨跌配色的小折线。 */
  preview?: React.ReactNode;
}

export const Select: React.FC<SelectProps> = ({
  value,
  onValueChange,
  options,
  ariaLabel,
  placeholder = '请选择',
  size = 'md',
  className,
  disabled,
  icon,
  preview,
}) => (
  <RSelect.Root value={value} onValueChange={onValueChange} disabled={disabled}>
    <RSelect.Trigger
      data-slot="select-trigger"
      aria-label={ariaLabel}
      className={cn(
        'field inline-flex w-auto items-center justify-between gap-2 whitespace-nowrap',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]',
        'data-[placeholder]:text-[var(--text-tertiary)]',
        size === 'sm' ? 'h-7 px-2 text-dense' : 'h-8 px-2.5 text-body',
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {icon ? <span className="shrink-0 text-[var(--text-tertiary)]">{icon}</span> : null}
        <RSelect.Value placeholder={placeholder} />
        {preview ? <span className="flex shrink-0 items-center">{preview}</span> : null}
      </span>
      <RSelect.Icon className="shrink-0 text-[var(--text-tertiary)]">
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="m4.5 6.5 3.5 3.5 3.5-3.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </RSelect.Icon>
    </RSelect.Trigger>

    <RSelect.Portal>
      <RSelect.Content
        position="popper"
        sideOffset={6}
        className={cn(
          'z-[var(--z-modal)] max-h-[min(22rem,60vh)] min-w-[var(--radix-select-trigger-width)] overflow-hidden',
          'rounded-lg border border-[var(--border-strong)] bg-[var(--surface-overlay)] shadow-[var(--shadow-e3)]',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          'data-[state=closed]:animate-out data-[state=closed]:fade-out-0',
        )}
      >
        <RSelect.Viewport className="p-1">
          {options.map((option) => (
            <RSelect.Item
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              className={cn(
                'relative flex cursor-default select-none items-center gap-2 rounded-md py-1.5 pl-2.5 pr-7 text-body outline-none',
                'text-[var(--text-secondary)]',
                'data-[highlighted]:bg-[var(--surface-elevated)] data-[highlighted]:text-[var(--text-primary)]',
                'data-[state=checked]:font-medium data-[state=checked]:text-[var(--text-primary)]',
                'data-[disabled]:pointer-events-none data-[disabled]:opacity-45',
              )}
            >
              <RSelect.ItemText>{option.label}</RSelect.ItemText>
              {option.hint && option.preview ? (
                <span className="ml-2 shrink-0 text-meta font-normal text-[var(--text-tertiary)]">
                  {option.hint}
                </span>
              ) : null}
              {option.preview ? (
                <span className="ml-auto flex shrink-0 items-center">{option.preview}</span>
              ) : null}
              {option.hint && !option.preview ? (
                <span className="ml-auto shrink-0 text-meta font-normal text-[var(--text-tertiary)]">
                  {option.hint}
                </span>
              ) : null}
              <RSelect.ItemIndicator className="absolute right-2 inline-flex items-center">
                <svg
                  viewBox="0 0 16 16"
                  className="size-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="m3.5 8.5 3 3 6-6.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </RSelect.ItemIndicator>
            </RSelect.Item>
          ))}
        </RSelect.Viewport>
      </RSelect.Content>
    </RSelect.Portal>
  </RSelect.Root>
);
