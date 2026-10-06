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

const Tabs = ({ items, value, onChange, dense, rightSlot }: TabsProps) => {
  return (
    <div className={clsx('flex items-center justify-between', dense ? 'gap-2' : 'gap-4')}>
      <div className="inline-flex items-center gap-2 bg-white/5 border border-white/10 rounded-full p-1">
        {items.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => onChange(item.value)}
            className={clsx(
              'shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-sm transition-colors',
              value === item.value
                ? 'bg-primary text-background font-semibold shadow-card'
                : 'text-text-secondary hover:text-white'
            )}
          >
            {item.label}
            {item.count !== undefined && (
              <span className={clsx('ml-2 text-xs', value === item.value ? 'text-background/80' : 'text-text-secondary/70')}>
                {item.count}
              </span>
            )}
          </button>
        ))}
      </div>
      {rightSlot}
    </div>
  );
};

export default Tabs;
