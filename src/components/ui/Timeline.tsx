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
  <ol className="relative border-l border-white/10 pl-4 space-y-5">
    {items.map((item, idx) => (
      <li key={idx} className="ml-2">
        <span
          className={clsx('absolute -left-[9px] mt-1 h-3 w-3 rounded-full', dotTone[item.tone || 'default'])}
        />
        <div className="flex items-center justify-between">
          <p className="font-medium text-sm">{item.title}</p>
          <span className="text-xs text-text-secondary">{item.timestamp}</span>
        </div>
        {item.description && <p className="text-sm text-text-secondary mt-1">{item.description}</p>}
      </li>
    ))}
  </ol>
);

export default Timeline;
