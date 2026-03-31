import { ReactNode } from 'react';

export type Column<T> = {
  key: keyof T | string;
  header: string;
  render?: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  width?: string;
};

interface DataTableProps<T> {
  data: T[];
  columns: Column<T>[];
  dense?: boolean;
}

function DataTable<T>({ data, columns, dense }: DataTableProps<T>) {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/5">
      <table className="min-w-full table-grid text-sm">
        <thead className="bg-white/5">
          <tr>
            {columns.map((col) => (
              <th key={col.key as string} style={col.width ? { width: col.width } : undefined} className={col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={dense ? '' : 'divide-y divide-white/5'}>
          {data.map((row, idx) => (
            <tr key={idx} className="transition-colors">
              {columns.map((col) => (
                <td key={col.key as string} className={col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : ''}>
                  {col.render ? col.render(row) : (row as any)[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default DataTable;
