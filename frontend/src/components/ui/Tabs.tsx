import clsx from 'clsx';
import { ReactNode } from 'react';

export interface TabItem {
  value: string;
  label: string;
  count?: number;
}

interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (value: string) => void;
  dense?: boolean;
  rightSlot?: ReactNode;
}

// Segmentado discreto: o item ativo ganha só um fundo leve.
const Tabs = ({ items, value, onChange, dense, rightSlot }: TabsProps) => {
  return (
    <div className={clsx('flex min-w-0 flex-wrap items-center justify-between', dense ? 'gap-2' : 'gap-3')}>
      <div
        className="-mx-1 flex min-w-0 max-w-full items-center gap-1 overflow-x-auto px-1 [scrollbar-width:none]"
        role="tablist"
      >
        {items.map((item) => {
          const active = value === item.value;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.value)}
              className={clsx(
                'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors',
                active
                  ? 'bg-white/[0.08] font-medium text-text-primary'
                  : 'text-text-secondary hover:text-text-primary'
              )}
            >
              {item.label}
              {item.count !== undefined && (
                <span className={clsx('tabular-nums', active ? 'text-text-secondary' : 'text-text-muted')}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {rightSlot}
    </div>
  );
};

export default Tabs;
