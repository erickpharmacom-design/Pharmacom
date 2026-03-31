import SectionCard from './SectionCard';

interface ChartCardProps {
  title: string;
  subtitle?: string;
  series?: number[];
  labels?: string[];
}

const defaultSeries = [62, 48, 72, 68, 80, 76, 90, 84, 92, 96, 88, 93];

const ChartCard = ({ title, subtitle, series = defaultSeries, labels }: ChartCardProps) => (
  <SectionCard title={title} subtitle={subtitle}>
    <div className="h-56 grid grid-cols-12 items-end gap-2">
      {series.map((value, idx) => (
        <div key={idx} className="flex flex-col gap-2">
          <div className="h-40 relative flex items-end">
            <div
              className="w-full rounded-full bg-primary/15 border border-primary/20"
              style={{ height: `${Math.min(100, Math.max(20, value))}%` }}
            />
          </div>
          <div className="text-[11px] text-text-secondary text-center">
            {labels?.[idx] || `M${idx + 1}`}
          </div>
        </div>
      ))}
    </div>
  </SectionCard>
);

export default ChartCard;
