import { cn } from '@tact/design-system';
import type React from 'react';

export interface RadioOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
  disabled?: boolean;
}

/** 把原生单选的语义和键盘行为保留下来，只统一外观。 */
export function RadioGroup<T extends string>({
  name,
  value,
  onChange,
  options,
  disabled = false,
  className,
}: {
  name: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<RadioOption<T>>;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="radiogroup" className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', className)}>
      {options.map((option) => {
        const optionDisabled = disabled || option.disabled === true;
        return (
          <label
            key={option.value}
            className={cn(
              'inline-flex items-center gap-1.5 text-dense',
              optionDisabled ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              disabled={optionDisabled}
              onChange={() => onChange(option.value)}
              className="size-3.5 shrink-0 accent-[var(--accent-primary)] disabled:opacity-45"
            />
            {option.label}
          </label>
        );
      })}
    </div>
  );
}
