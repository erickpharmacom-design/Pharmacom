import { CSSProperties, ReactNode } from 'react';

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
}

function DataTable<T>({
  data,
  columns,
  dense,
  maxBodyHeight,
  stickyHeader = false,
  onReachEnd,
  allowHorizontalScroll = true
}: DataTableProps<T>) {
  const bodyWrapperStyle: CSSProperties | undefined = maxBodyHeight
    ? { maxHeight: maxBodyHeight, scrollbarGutter: 'stable' }
    : undefined;

  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b1422]/65">
      <div
        className={
          maxBodyHeight
            ? `table-scroll-area overscroll-contain ${allowHorizontalScroll ? 'overflow-auto' : 'overflow-y-auto overflow-x-hidden'}`
            : 'table-scroll-area overflow-x-auto'
        }
        style={bodyWrapperStyle}
        onScroll={
          maxBodyHeight && onReachEnd
            ? (event) => {
                const target = event.currentTarget;
                const remaining = target.scrollHeight - target.scrollTop - target.clientHeight;
                if (remaining <= 96) {
                  onReachEnd();
                }
              }
            : undefined
        }
      >
        <table
          className={`table-grid ${allowHorizontalScroll ? 'min-w-[680px]' : 'min-w-full'} w-full text-sm`}
        >
          <thead className="bg-[#1b2a3e]/65">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key as string}
                  style={col.width ? { width: col.width } : undefined}
                  className={[
                    stickyHeader ? 'sticky top-0 z-[2] bg-[#1f2a38]/95 backdrop-blur-sm' : '',
                    col.stickyRight ? 'sticky right-0 z-[3] bg-[#1f2a38]/95 backdrop-blur-sm' : '',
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
                    className={[
                      'text-[13px] text-[#edf5ff]',
                      col.stickyRight ? 'sticky right-0 z-[1] bg-[#0b1422]/95 backdrop-blur-sm' : '',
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
      </div>
    </div>
  );
}

export default DataTable;
