import { Collapse, cn } from '@tact/design-system';
import { ChevronDown } from 'lucide-react';
import type React from 'react';

interface CollapseSectionProps {
  title: string;
  subtitle?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  className?: string;
}

/** 参考产品的折叠表单区：标题栏整行可点，内容交给设计系统 Collapse。 */
export function CollapseSection({
  title,
  subtitle,
  open,
  onToggle,
  children,
  className,
}: CollapseSectionProps) {
  return (
    <div className={cn('flex flex-col', className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 rounded-md py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-body font-medium text-[var(--text-primary)]">{title}</span>
          {subtitle ? (
            <span className="text-meta font-bold text-[var(--text-tertiary)]">{subtitle}</span>
          ) : null}
        </span>
        <ChevronDown
          className={cn(
            'size-4 shrink-0 text-[var(--text-tertiary)] transition-transform duration-[var(--dur-base)]',
            open && 'rotate-180',
          )}
          strokeWidth={1.8}
        />
      </button>
      <Collapse open={open} contentClassName="pt-3">
        {children}
      </Collapse>
    </div>
  );
}
