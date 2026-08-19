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
  fixedLayout?: boolean;
  loading?: boolean;
  loadingRows?: number;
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
  fixedLayout = false,
  loading = false,
  loadingRows,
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
  const resolvedLoadingRows = loadingRows ?? Math.min(Math.max(data.length, 4), 8);
  const skeletonWidths = ['w-4/5', 'w-3/5', 'w-2/3', 'w-1/2'];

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
        aria-busy={loading}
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
          className={`table-grid ${fixedLayout ? 'table-grid--fixed' : ''} ${dense ? 'table-grid--dense' : ''} ${allowHorizontalScroll ? 'min-w-[680px]' : 'min-w-full'} w-full text-sm`}
          style={tableStyle}
        >
          {fixedLayout ? (
            <colgroup>
              {columns.map((col) => (
                <col key={col.key as string} style={col.width ? { width: col.width } : undefined} />
              ))}
            </colgroup>
          ) : null}
          <thead className="bg-[#182334]/95">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key as string}
                  scope="col"
                  style={col.width ? { width: col.width } : undefined}
                  className={[
                    stickyHeader ? 'sticky top-0 z-[2] bg-[#182334]/95 backdrop-blur-sm' : '',
                    col.stickyRight ? 'table-sticky-right sticky right-0 z-[3] bg-[#182334]/95 backdrop-blur-sm' : '',
                    col.align === 'right'
                      ? 'text-right tabular-nums'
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
            {loading
              ? Array.from({ length: resolvedLoadingRows }, (_, rowIndex) => (
                <tr key={`loading-${rowIndex}`} className="table-loading-row" aria-hidden="true">
                  {columns.map((col, colIndex) => (
                    <td
                      key={col.key as string}
                      data-label={col.header}
                      className={[
                        col.stickyRight ? 'table-sticky-right sticky right-0 z-[1] bg-[#101827]/95' : '',
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : ''
                      ]
                        .join(' ')
                        .trim()}
                    >
                      <span
                        className={`inline-block h-3.5 rounded-full bg-white/[0.08] ${skeletonWidths[(rowIndex + colIndex) % skeletonWidths.length]} ${
                          col.align === 'right' ? 'ml-auto' : col.align === 'center' ? 'mx-auto' : ''
                        }`}
                      />
                    </td>
                  ))}
                </tr>
              ))
              : data.map((row, idx) => (
              <tr key={idx} className="transition-colors">
                {columns.map((col) => (
                  <td
                    key={col.key as string}
                    data-label={col.header}
                    className={[
                      'text-[13px] text-[#edf5ff]',
                      col.stickyRight ? 'table-sticky-right sticky right-0 z-[1] bg-[#101827]/95 backdrop-blur-sm' : '',
                      col.align === 'right'
                        ? 'text-right tabular-nums'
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
        {onReachEnd && !loading ? <div ref={endSentinelRef} className="h-px w-full" aria-hidden="true" /> : null}
      </div>
    </div>
  );
}

export default DataTable;
