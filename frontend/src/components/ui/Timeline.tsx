import clsx from 'clsx';

export interface TimelineItem {
  title: string;
  description?: string;
  timestamp: string;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info';
}

const dotTone: Record<NonNullable<TimelineItem['tone']>, string> = {
  default: 'bg-accent-metal',
  success: 'bg-emerald-400',
  warning: 'bg-amber-300',
  danger: 'bg-rose-400',
  info: 'bg-primary'
};

const Timeline = ({ items }: { items: TimelineItem[] }) => (
  <ol className="relative space-y-5 border-l border-white/10 pl-4">
    {items.map((item, idx) => (
      <li key={idx} className="ml-2">
        <span
          className={clsx('absolute -left-[9px] mt-1 h-3 w-3 rounded-full', dotTone[item.tone || 'default'])}
        />
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <p className="text-sm font-medium">{item.title}</p>
          <span className="text-xs text-text-secondary">{item.timestamp}</span>
        </div>
        {item.description && <p className="mt-1 text-sm text-text-secondary">{item.description}</p>}
      </li>
    ))}
  </ol>
);

export default Timeline;
