import { useVirtualizer } from '@tanstack/react-virtual';
import type React from 'react';
import { useRef } from 'react';

export interface VirtualListProps<TItem> {
  items: TItem[];
  estimateSize?: number;
  overscan?: number;
  className?: string;
  renderItem: (item: TItem, index: number) => React.ReactNode;
}

export function VirtualList<TItem>({
  items,
  estimateSize = 48,
  overscan = 6,
  className,
  renderItem,
}: VirtualListProps<TItem>) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan,
  });

  return (
    <div ref={parentRef} className={`overflow-y-auto ${className ?? ''}`}>
      <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
        {virtualizer.getVirtualItems().map((vItem) => (
          <div
            key={vItem.key}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${vItem.start}px)`,
            }}
          >
            {renderItem(items[vItem.index] as TItem, vItem.index)}
          </div>
        ))}
      </div>
    </div>
  );
}
