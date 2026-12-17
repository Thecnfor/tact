import {
  type ColumnDef,
  flexRender,
  rowSortingFeature,
  type SortingState,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import { useState } from 'react';

const features = tableFeatures({ rowSortingFeature });

export interface DataTableProps<TData extends Record<string, unknown>> {
  data: TData[];
  columns: ColumnDef<typeof features, TData, unknown>[];
  emptyText?: string;
  onRowClick?: (row: TData) => void;
  className?: string;
}

export function DataTable<TData extends Record<string, unknown>>({
  data,
  columns,
  emptyText = '暂无数据',
  onRowClick,
  className,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useTable<typeof features, TData>({
    features,
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
  });

  if (data.length === 0) {
    return (
      <div className="rounded-md border border-[var(--border-subtle)] px-3 py-6 text-center text-dense text-[var(--text-tertiary)]">
        {emptyText}
      </div>
    );
  }

  return (
    <div className={`overflow-x-auto rounded-md border border-[var(--border-subtle)] ${className ?? ''}`}>
      <table className="w-full border-collapse text-left text-dense">
        <thead className="border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] text-meta text-[var(--text-tertiary)]">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((header) => (
                <th
                  key={header.id}
                  onClick={header.column.getToggleSortingHandler()}
                  className="cursor-pointer select-none px-3 py-2 font-medium"
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              className={onRowClick ? 'cursor-pointer hover:bg-[var(--surface-elevated)]' : undefined}
            >
              {row.getAllCells().map((cell) => (
                <td key={cell.id} className="px-3 py-2 text-[var(--text-secondary)]">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
