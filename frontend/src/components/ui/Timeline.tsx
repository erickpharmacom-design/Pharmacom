import clsx from 'clsx';

export interface TimelineItem {
  title: string;
  description?: string;
  timestamp: string;
  tone?: 'default' | 'success' | 'warning' | 'danger' | 'info';
}

const dotTone: Record<NonNullable<TimelineItem['tone']>, string> = {
  default: 'bg-text-muted',
  success: 'bg-ok',
  warning: 'bg-warn',
  danger: 'bg-danger',
  info: 'bg-primary'
};

const Timeline = ({ items }: { items: TimelineItem[] }) => (
  <ol className="relative space-y-5 border-l border-line pl-5">
    {items.map((item, idx) => (
      <li key={idx} className="relative">
        <span
          className={clsx(
            'absolute -left-[24.5px] top-1.5 h-2 w-2 rounded-full ring-4 ring-background',
            dotTone[item.tone || 'default']
          )}
          aria-hidden="true"
        />
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
          <p className="text-sm font-medium text-text-primary">{item.title}</p>
          <span className="shrink-0 text-[12.5px] tabular-nums text-text-muted">{item.timestamp}</span>
        </div>
        {item.description && <p className="mt-1 text-[13px] text-text-secondary">{item.description}</p>}
      </li>
    ))}
  </ol>
);

export default Timeline;
