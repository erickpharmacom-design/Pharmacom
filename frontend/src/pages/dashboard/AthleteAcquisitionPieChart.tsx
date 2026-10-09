import { useMemo } from 'react';
import { motion } from 'motion/react';
import Tooltip from '@/components/ui/Tooltip';
import type { AthleteAcquisitionSale } from '@/services/athletes.service';
import { formatCurrency } from '@/utils/format';
import { ATHLETE_CHART_COLORS, ATHLETE_CHART_OTHERS_COLOR } from './athleteChartColors';

interface AthleteAcquisitionPieChartProps {
  sales: AthleteAcquisitionSale[];
}

const MAX_SLICES = 6;
const RADIUS = 46;

const polarToCartesian = (cx: number, cy: number, r: number, angleDeg: number) => {
  const angleRad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(angleRad), y: cy + r * Math.sin(angleRad) };
};

const describeWedge = (cx: number, cy: number, r: number, startDeg: number, endDeg: number) => {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
};

const formatPct = (value: number) =>
  `${value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 })}%`;

const AthleteAcquisitionPieChart = ({ sales }: AthleteAcquisitionPieChartProps) => {
  const slices = useMemo(() => {
    const totalsByBrand = new Map<string, number>();
    sales.forEach((sale) => {
      sale.products.forEach((product) => {
        const key = product.brandName || 'Sem marca';
        totalsByBrand.set(key, (totalsByBrand.get(key) ?? 0) + product.lineTotal);
      });
    });

    const sorted = Array.from(totalsByBrand.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((left, right) => right.value - left.value);

    const total = sorted.reduce((sum, item) => sum + item.value, 0);
    if (total <= 0) return [];

    const overflow = sorted.length > MAX_SLICES + 1;
    const individual = overflow ? sorted.slice(0, MAX_SLICES) : sorted;
    const rest = overflow ? sorted.slice(MAX_SLICES) : [];

    const result = individual.map((item, index) => ({
      id: item.label,
      label: item.label,
      value: item.value,
      pct: (item.value / total) * 100,
      color: ATHLETE_CHART_COLORS[index % ATHLETE_CHART_COLORS.length],
    }));

    if (rest.length) {
      const restValue = rest.reduce((sum, item) => sum + item.value, 0);
      result.push({
        id: 'others',
        label: `Outras marcas (${rest.length})`,
        value: restValue,
        pct: (restValue / total) * 100,
        color: ATHLETE_CHART_OTHERS_COLOR,
      });
    }

    return result;
  }, [sales]);

  if (slices.length === 0) {
    return (
      <div className="flex h-[152px] items-center justify-center text-center text-[13px] text-text-secondary">
        Sem produtos para exibir.
      </div>
    );
  }

  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  let cursor = 0;

  return (
    <div className="flex flex-col items-center gap-3">
      <svg viewBox="0 0 100 100" className="h-[152px] w-[152px] shrink-0 sm:h-[160px] sm:w-[160px]">
        {slices.length === 1 ? (
          <Tooltip
            content={
              <div className="flex flex-col gap-0.5">
                <span className="font-semibold text-text-primary">{slices[0].label}</span>
                <span className="tabular-nums">{formatCurrency(slices[0].value)}</span>
              </div>
            }
          >
            <motion.circle
              cx={50}
              cy={50}
              r={RADIUS}
              fill={slices[0].color}
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              style={{ transformOrigin: '50px 50px', cursor: 'pointer' }}
            />
          </Tooltip>
        ) : (
          slices.map((slice, index) => {
            const startDeg = (cursor / total) * 360;
            cursor += slice.value;
            const endDeg = (cursor / total) * 360;

            return (
              <Tooltip
                key={slice.id}
                content={
                  <div className="flex flex-col gap-0.5">
                    <span className="font-semibold text-text-primary">{slice.label}</span>
                    <span className="tabular-nums">{formatCurrency(slice.value)}</span>
                    <span className="tabular-nums text-text-secondary">{formatPct(slice.pct)} do total</span>
                  </div>
                }
              >
                <motion.path
                  d={describeWedge(50, 50, RADIUS, startDeg, endDeg)}
                  fill={slice.color}
                  className="stroke-surface"
                  strokeWidth={1}
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.3, delay: index * 0.04, ease: 'easeOut' }}
                  whileHover={{ scale: 1.04 }}
                  style={{ transformOrigin: '50px 50px', cursor: 'pointer' }}
                />
              </Tooltip>
            );
          })
        )}
      </svg>

      <ul className="flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[12.5px]">
        {slices.map((slice) => (
          <li key={slice.id} className="flex min-w-0 items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: slice.color }} />
            <span className="max-w-[120px] truncate text-text-secondary">{slice.label}</span>
            <span className="shrink-0 tabular-nums text-text-muted">{formatPct(slice.pct)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default AthleteAcquisitionPieChart;
