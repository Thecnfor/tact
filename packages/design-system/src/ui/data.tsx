import type React from 'react';
import { cn } from '../index.js';

/**
 * 数据表。故意不加 shadcn 的 overflow-x-auto 外壳：外层页面已有滚动容器，
 * 多一层会让 sticky 表头失去参照，表头会随页面滚走。
 */

export const Table: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => (
  <table
    data-slot="table"
    className={cn('w-full border-collapse text-left text-dense tabular-nums', className)}
  >
    {children}
  </table>
);

export const TableHeader: React.FC<{ children: React.ReactNode; sticky?: boolean; className?: string }> = ({
  children,
  sticky = false,
  className,
}) => (
  <thead
    className={cn(
      'bg-[var(--surface-inset)] text-meta font-medium text-[var(--text-tertiary)]',
      sticky && 'sticky top-0 z-[var(--z-sticky)]',
      className,
    )}
  >
    {children}
  </thead>
);

export const TableBody: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => <tbody className={cn('divide-y divide-[var(--border-subtle)]', className)}>{children}</tbody>;

export const TableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement> & { interactive?: boolean }> = ({
  children,
  className,
  interactive = false,
  ...rest
}) => (
  <tr
    data-slot="table-row"
    className={cn(
      interactive &&
        'cursor-default transition-colors duration-[var(--dur-fast)] hover:bg-[var(--surface-elevated)] focus-visible:bg-[var(--surface-elevated)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]',
      className,
    )}
    {...rest}
  >
    {children}
  </tr>
);

export const TableHead: React.FC<{
  children?: React.ReactNode;
  align?: 'left' | 'right';
  className?: string;
}> = ({ children, align = 'left', className }) => (
  <th
    scope="col"
    className={cn(
      'whitespace-nowrap px-3 py-2.5 font-medium',
      align === 'right' ? 'text-right' : 'text-left',
      className,
    )}
  >
    {children}
  </th>
);

export const TableCell: React.FC<{
  children?: React.ReactNode;
  align?: 'left' | 'right';
  mono?: boolean;
  muted?: boolean;
  className?: string;
}> = ({ children, align = 'left', mono = false, muted = false, className }) => (
  <td
    className={cn(
      'px-3 py-2.5 align-top',
      align === 'right' ? 'text-right' : 'text-left',
      mono && 'font-mono-code tabular-nums',
      muted ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-secondary)]',
      className,
    )}
  >
    {children}
  </td>
);
