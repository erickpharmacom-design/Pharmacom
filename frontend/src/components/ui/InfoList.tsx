import { ReactNode } from 'react';

interface InfoItem {
  label: string;
  value: ReactNode;
}

interface InfoListProps {
  items: InfoItem[];
  columns?: number;
}

// Pares rótulo/valor sem caixa, em grade.
const InfoList = ({ items, columns = 2 }: InfoListProps) => (
  <dl
    className="grid gap-x-6 gap-y-4"
    style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
  >
    {items.map((item) => (
      <div key={item.label} className="min-w-0">
        <dt className="text-[13px] text-text-secondary">{item.label}</dt>
        <dd className="mt-0.5 break-words text-sm text-text-primary">{item.value}</dd>
      </div>
    ))}
  </dl>
);

export default InfoList;
