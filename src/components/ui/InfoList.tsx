import { ReactNode } from 'react';

interface InfoItem {
  label: string;
  value: ReactNode;
}

interface InfoListProps {
  items: InfoItem[];
  columns?: number;
}

const InfoList = ({ items, columns = 2 }: InfoListProps) => (
  <div
    className="grid gap-3"
    style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
  >
    {items.map((item) => (
      <div key={item.label} className="rounded-xl bg-white/5 border border-white/10 p-3">
        <p className="text-xs uppercase tracking-wide text-text-secondary">{item.label}</p>
        <p className="mt-1 text-sm">{item.value}</p>
      </div>
    ))}
  </div>
);

export default InfoList;
