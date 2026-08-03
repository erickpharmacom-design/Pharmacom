import { CSSProperties, ReactNode, useEffect, useRef } from 'react';

export type Column<T> = {
  key: keyof T | string;
  header: string;
  render?: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  width?: string;
  stickyRight?: boolean;
};

interface DataTableProps<T> {
  data: T[];
  columns: Column<T>[];
  dense?: boolean;
  maxBodyHeight?: string;
  stickyHeader?: boolean;
  onReachEnd?: () => void;
  allowHorizontalScroll?: boolean;
  minTableWidth?: string;
  scrollRegionLabel?: string;
}

function DataTable<T>({
  data,
  columns,
  dense,
  maxBodyHeight,
  stickyHeader = false,
  onReachEnd,
  allowHorizontalScroll = true,
  minTableWidth,
  scrollRegionLabel
}: DataTableProps<T>) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const endSentinelRef = useRef<HTMLDivElement | null>(null);
  const lastReachEndRef = useRef<{ data: T[]; requestedAt: number } | null>(null);
  const bodyWrapperStyle: CSSProperties | undefined = maxBodyHeight
    ? { maxHeight: maxBodyHeight, scrollbarGutter: 'stable' }
    : undefined;
  const tableStyle: CSSProperties | undefined = minTableWidth ? { minWidth: minTableWidth } : undefined;

  useEffect(() => {
    if (!scrollContainerRef.current) return;
    scrollContainerRef.current.scrollLeft = 0;
  }, [scrollRegionLabel]);

  useEffect(() => {
    const target = scrollContainerRef.current;
    const sentinel = endSentinelRef.current;
    if (!target || !sentinel || !onReachEnd || typeof IntersectionObserver === 'undefined') return;

    const overflowY = window.getComputedStyle(target).overflowY;
    const usesInternalScroll = /auto|scroll/.test(overflowY) && target.scrollHeight > target.clientHeight;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        const previous = lastReachEndRef.current;
        if (previous?.data === data && Date.now() - previous.requestedAt < 5000) return;
        lastReachEndRef.current = { data, requestedAt: Date.now() };
        onReachEnd();
      },
      { root: usesInternalScroll ? target : null, rootMargin: '0px 0px 120px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [data, onReachEnd]);

  return (
    <div className="responsive-data-table overflow-hidden rounded-xl border border-white/10 bg-[#101827]/90">
      <div
        ref={scrollContainerRef}
        className={
          maxBodyHeight
            ? `table-scroll-area overscroll-contain ${allowHorizontalScroll ? 'overflow-auto' : 'overflow-y-auto overflow-x-hidden'}`
            : 'table-scroll-area overflow-x-auto'
        }
        style={bodyWrapperStyle}
        tabIndex={0}
        role="region"
        aria-label={scrollRegionLabel || 'Tabela com rolagem'}
        onScroll={
          maxBodyHeight && onReachEnd
            ? (event) => {
                const target = event.currentTarget;
                const remaining = target.scrollHeight - target.scrollTop - target.clientHeight;
                if (remaining <= 96) {
                  const previous = lastReachEndRef.current;
                  if (previous?.data === data && Date.now() - previous.requestedAt < 5000) return;
                  lastReachEndRef.current = { data, requestedAt: Date.now() };
                  onReachEnd();
                }
              }
            : undefined
        }
      >
        <table
          className={`table-grid ${allowHorizontalScroll ? 'min-w-[680px]' : 'min-w-full'} w-full text-sm`}
          style={tableStyle}
        >
          <thead className="bg-[#182334]/95">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key as string}
                  style={col.width ? { width: col.width } : undefined}
                className={[
                  stickyHeader ? 'sticky top-0 z-[2] bg-[#182334]/95 backdrop-blur-sm' : '',
                  col.stickyRight ? 'table-sticky-right sticky right-0 z-[3] bg-[#182334]/95 backdrop-blur-sm' : '',
                  col.align === 'right'
                    ? 'text-right'
                    : col.align === 'center'
                        ? 'text-center'
                        : ''
                  ]
                    .join(' ')
                    .trim()}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={dense ? '' : 'divide-y divide-white/5'}>
            {data.map((row, idx) => (
              <tr key={idx} className="transition-colors">
                {columns.map((col) => (
                  <td
                    key={col.key as string}
                    data-label={col.header}
                    className={[
                      'text-[13px] text-[#edf5ff]',
                      col.stickyRight ? 'table-sticky-right sticky right-0 z-[1] bg-[#101827]/95 backdrop-blur-sm' : '',
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : ''
                    ]
                      .join(' ')
                      .trim()}
                  >
                    {col.render ? col.render(row) : (row as any)[col.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {onReachEnd ? <div ref={endSentinelRef} className="h-px w-full" aria-hidden="true" /> : null}
      </div>
    </div>
  );
}

export default DataTable;
