import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import clsx from 'clsx';
import { GLASS_POPOVER } from '@/styles/glass';

// Gráficos em SVG desenhados na largura real do contêiner (texto e traço em 1:1, sem viewBox esticado).

const useWidth = <T extends HTMLElement>() => {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    setWidth(Math.floor(element.getBoundingClientRect().width));
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
};

/** Escala "bonita" para o eixo Y (0, 25 mil, 50 mil…). */
const niceMax = (value: number) => {
  if (value <= 0) return 1;
  const exponent = Math.pow(10, Math.floor(Math.log10(value)));
  const fraction = value / exponent;
  // Passos que dividem bem em 4 marcas (1,2; 1,6; 2…) sem deixar muito vazio no topo.
  const steps = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10];
  const nice = steps.find((step) => fraction <= step) ?? 10;
  return nice * exponent;
};

const ticks = (max: number, count = 4) => Array.from({ length: count + 1 }, (_, index) => (max / count) * index);

export type SeriesTone = 'primary' | 'muted' | 'ok' | 'warn' | 'danger';

const STROKE: Record<SeriesTone, string> = {
  primary: 'stroke-primary',
  muted: 'stroke-text-secondary',
  ok: 'stroke-ok',
  warn: 'stroke-warn',
  danger: 'stroke-danger'
};
const FILL: Record<SeriesTone, string> = {
  primary: 'fill-primary',
  muted: 'fill-text-secondary',
  ok: 'fill-ok',
  warn: 'fill-warn',
  danger: 'fill-danger'
};
const BG: Record<SeriesTone, string> = {
  primary: 'bg-primary',
  muted: 'bg-text-secondary',
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger'
};

export interface LegendItem {
  label: string;
  tone: SeriesTone;
  style?: 'solid' | 'dashed' | 'dotted' | 'box';
}

export const Legend = ({ items }: { items: LegendItem[] }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-text-secondary">
    {items.map((item) => (
      <span key={item.label} className="inline-flex items-center gap-1.5">
        {item.style === 'box' ? (
          <span className={clsx('h-2.5 w-2.5 rounded-sm', BG[item.tone])} aria-hidden="true" />
        ) : (
          <span
            className={clsx(
              'w-4 border-t-2',
              item.style === 'dashed' && 'border-dashed',
              item.style === 'dotted' && 'border-dotted',
              {
                primary: 'border-primary',
                muted: 'border-text-secondary',
                ok: 'border-ok',
                warn: 'border-warn',
                danger: 'border-danger'
              }[item.tone]
            )}
            aria-hidden="true"
          />
        )}
        {item.label}
      </span>
    ))}
  </div>
);

const TooltipBox = ({ left, top, children }: { left: number; top: number; children: ReactNode }) => (
  <div
    className={clsx('pointer-events-none absolute z-20 min-w-[11rem] rounded-lg px-3 py-2 text-[12.5px]', GLASS_POPOVER)}
    style={{ left, top }}
  >
    {children}
  </div>
);

export const TooltipRow = ({ tone, label, value, dashed }: { tone?: SeriesTone; label: string; value: string; dashed?: boolean }) => (
  <div className="flex items-center justify-between gap-4 py-0.5">
    <span className="inline-flex items-center gap-1.5 text-text-secondary">
      {tone && (
        <span
          className={clsx('h-2 w-2 rounded-full', BG[tone], dashed && 'opacity-50')}
          aria-hidden="true"
        />
      )}
      {label}
    </span>
    <span className="font-medium tabular-nums text-text-primary">{value}</span>
  </div>
);

// ─── Linhas ───────────────────────────────────────────────────────────────────

export interface LineSeries {
  key: string;
  label: string;
  tone: SeriesTone;
  /** Um valor por posição do eixo X; null = sem ponto ali. */
  values: (number | null)[];
  style?: 'solid' | 'dashed' | 'dotted';
  area?: boolean;
  /** Mostra os pontos (útil em séries mensais curtas). */
  dots?: boolean;
}

export interface ReferenceLine {
  value: number;
  label: string;
  tone: SeriesTone;
}

export const LineChart = ({
  xLabels,
  series,
  references = [],
  height = 260,
  yFormat,
  renderTooltip,
  xTickEvery = 1,
  ariaLabel,
  yMin
}: {
  xLabels: string[];
  series: LineSeries[];
  references?: ReferenceLine[];
  height?: number;
  yFormat: (value: number) => string;
  renderTooltip: (index: number) => ReactNode;
  xTickEvery?: number;
  ariaLabel: string;
  /** Piso do eixo Y (padrão 0). */
  yMin?: number;
}) => {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hoverState, setHover] = useState<number | null>(null);
  // Se os dados mudarem com o mouse em cima (ex.: menos meses), ignora a posição antiga.
  const hover = hoverState !== null && hoverState < xLabels.length ? hoverState : null;

  const PAD = { top: 12, right: 12, bottom: 26, left: 64 };
  const allValues = series.flatMap((item) => item.values.filter((value): value is number => value !== null));
  const maxValue = niceMax(Math.max(...allValues, ...references.map((line) => line.value), 0) * 1.05);
  const minValue = yMin ?? 0;
  const innerW = Math.max(width - PAD.left - PAD.right, 1);
  const innerH = height - PAD.top - PAD.bottom;
  const count = Math.max(xLabels.length, 1);

  const x = (index: number) => PAD.left + (count === 1 ? innerW / 2 : (index / (count - 1)) * innerW);
  const y = (value: number) => PAD.top + innerH - ((value - minValue) / Math.max(maxValue - minValue, 1e-9)) * innerH;

  const pathFor = (values: (number | null)[]) => {
    let path = '';
    let pen = false;
    values.forEach((value, index) => {
      if (value === null) {
        pen = false;
        return;
      }
      path += `${pen ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)} `;
      pen = true;
    });
    return path.trim();
  };

  const areaFor = (values: (number | null)[]) => {
    const points = values.map((value, index) => (value === null ? null : [x(index), y(value)] as const)).filter(Boolean) as [number, number][];
    if (points.length < 2) return '';
    const base = y(minValue);
    return `M${points[0][0]},${base} ${points.map(([px, py]) => `L${px.toFixed(1)},${py.toFixed(1)}`).join(' ')} L${points[points.length - 1][0]},${base} Z`;
  };

  const handleMove = (event: ReactMouseEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const relative = event.clientX - rect.left;
    const index = count === 1 ? 0 : Math.round((relative / rect.width) * (count - 1));
    setHover(Math.max(0, Math.min(count - 1, index)));
  };

  const tooltipLeft = hover === null ? 0 : Math.min(Math.max(x(hover) + 12, 0), Math.max(width - 200, 0));

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel} className="overflow-visible">
          {ticks(maxValue).map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="stroke-white/[0.06]" strokeDasharray="3 4" />
              <text x={PAD.left - 10} y={y(tick)} dy="0.32em" textAnchor="end" fontSize="11" className="fill-text-muted">
                {yFormat(tick)}
              </text>
            </g>
          ))}

          {references.map((line) => (
            <g key={line.label}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={y(line.value)}
                y2={y(line.value)}
                className={STROKE[line.tone]}
                strokeOpacity="0.7"
                strokeDasharray="2 5"
                strokeWidth="1.5"
              />
              <text x={width - PAD.right} y={y(line.value) - 6} textAnchor="end" fontSize="11" className={FILL[line.tone]}>
                {line.label}
              </text>
            </g>
          ))}

          {series.map((item) =>
            item.area ? <path key={`${item.key}-area`} d={areaFor(item.values)} className={FILL[item.tone]} fillOpacity="0.08" /> : null
          )}
          {series.map((item) => (
            <path
              key={item.key}
              d={pathFor(item.values)}
              fill="none"
              className={STROKE[item.tone]}
              strokeOpacity={item.tone === 'muted' ? 0.6 : 1}
              strokeWidth={item.style === 'solid' || !item.style ? 2 : 1.75}
              strokeDasharray={item.style === 'dashed' ? '5 5' : item.style === 'dotted' ? '1.5 5' : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {series.map((item) =>
            item.dots
              ? item.values.map((value, index) =>
                  value === null ? null : (
                    <circle
                      key={`${item.key}-${index}`}
                      cx={x(index)}
                      cy={y(value)}
                      r={hover === index ? 4.5 : 3.5}
                      className={clsx(item.style === 'solid' || !item.style ? FILL[item.tone] : 'fill-background', STROKE[item.tone])}
                      strokeWidth="1.5"
                    />
                  )
                )
              : null
          )}

          {xLabels.map((label, index) =>
            index % xTickEvery === 0 || index === count - 1 ? (
              <text key={`${label}-${index}`} x={x(index)} y={height - 6} textAnchor="middle" fontSize="11" className="fill-text-muted">
                {label}
              </text>
            ) : null
          )}

          {hover !== null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} className="stroke-white/[0.14]" />
              {series.map((item) => {
                const value = item.values[hover];
                return value === null || value === undefined ? null : (
                  <circle key={`${item.key}-hover`} cx={x(hover)} cy={y(value)} r="4" className={clsx(FILL[item.tone], 'stroke-background')} strokeWidth="1.5" />
                );
              })}
            </>
          )}

          <rect
            x={PAD.left}
            y={PAD.top}
            width={innerW}
            height={innerH}
            fill="transparent"
            onMouseMove={handleMove}
            onMouseLeave={() => setHover(null)}
          />
        </svg>
      )}
      {hover !== null && <TooltipBox left={tooltipLeft} top={8}>{renderTooltip(hover)}</TooltipBox>}
    </div>
  );
};

// ─── Barras verticais (agrupadas ou empilhadas) ───────────────────────────────

export interface BarSeries {
  key: string;
  label: string;
  tone: SeriesTone;
  values: number[];
  /** Barras com contorno tracejado (ex.: mês ainda em andamento). */
  partialIndex?: number;
}

export const BarChart = ({
  categories,
  series,
  mode = 'grouped',
  height = 240,
  yFormat,
  renderTooltip,
  ariaLabel,
  onSelect,
  selectedIndex
}: {
  categories: string[];
  series: BarSeries[];
  mode?: 'grouped' | 'stacked';
  height?: number;
  yFormat: (value: number) => string;
  renderTooltip: (index: number) => ReactNode;
  ariaLabel: string;
  onSelect?: (index: number) => void;
  selectedIndex?: number | null;
}) => {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hoverState, setHover] = useState<number | null>(null);
  const hover = hoverState !== null && hoverState < categories.length ? hoverState : null;
  const PAD = { top: 12, right: 8, bottom: 26, left: 64 };
  const innerW = Math.max(width - PAD.left - PAD.right, 1);
  const innerH = height - PAD.top - PAD.bottom;

  const maxValue = useMemo(() => {
    const totals = categories.map((_, index) =>
      mode === 'stacked'
        ? series.reduce((sum, item) => sum + Math.max(item.values[index] ?? 0, 0), 0)
        : Math.max(...series.map((item) => item.values[index] ?? 0))
    );
    return niceMax(Math.max(...totals, 0) * 1.05);
  }, [categories, series, mode]);

  const band = innerW / Math.max(categories.length, 1);
  const groupW = Math.min(band * 0.7, mode === 'stacked' ? 44 : 22 * series.length + 6);
  const barW = mode === 'stacked' ? groupW : Math.max((groupW - (series.length - 1) * 3) / series.length, 3);
  const y = (value: number) => PAD.top + innerH - (value / maxValue) * innerH;
  // Muitas colunas (ex.: 30 dias): mostra um rótulo a cada N para não sobrepor (o hover mostra todos).
  const labelWidth = Math.max(...categories.map((category) => category.length), 1) * 6.2 + 10;
  const labelStep = Math.max(1, Math.ceil(labelWidth / Math.max(band, 1)));

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={ariaLabel}>
          {ticks(maxValue).map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="stroke-white/[0.06]" strokeDasharray="3 4" />
              <text x={PAD.left - 10} y={y(tick)} dy="0.32em" textAnchor="end" fontSize="11" className="fill-text-muted">
                {yFormat(tick)}
              </text>
            </g>
          ))}
          {categories.map((category, index) => {
            const center = PAD.left + band * index + band / 2;
            const start = center - groupW / 2;
            let stackTop = 0;
            const dimmed = (hover !== null && hover !== index) || (selectedIndex != null && selectedIndex !== index && hover === null);
            return (
              <g
                key={category}
                opacity={dimmed ? 0.45 : 1}
                className={clsx('transition-opacity', onSelect && 'cursor-pointer')}
                onMouseEnter={() => setHover(index)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onSelect?.(index)}
              >
                <rect x={PAD.left + band * index} y={PAD.top} width={band} height={innerH} fill="transparent" />
                {series.map((item, seriesIndex) => {
                  const value = Math.max(item.values[index] ?? 0, 0);
                  const partial = item.partialIndex === index;
                  if (mode === 'stacked') {
                    const top = y(stackTop + value);
                    const bottom = y(stackTop);
                    stackTop += value;
                    return (
                      <rect
                        key={item.key}
                        x={start}
                        y={top}
                        width={barW}
                        height={Math.max(bottom - top, 0)}
                        className={FILL[item.tone]}
                        fillOpacity={partial ? 0.45 : 0.9}
                      />
                    );
                  }
                  const barX = start + seriesIndex * (barW + 3);
                  return (
                    <rect
                      key={item.key}
                      x={barX}
                      y={y(value)}
                      width={barW}
                      height={Math.max(y(0) - y(value), 0)}
                      rx="2"
                      className={clsx(FILL[item.tone], partial && STROKE[item.tone])}
                      fillOpacity={partial ? 0.35 : 0.9}
                      strokeDasharray={partial ? '3 3' : undefined}
                    />
                  );
                })}
                {(index % labelStep === 0 || hover === index) && (
                  <text x={center} y={height - 6} textAnchor="middle" fontSize="11" className={hover === index ? 'fill-text-primary' : 'fill-text-muted'}>
                    {category}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && (
        <TooltipBox
          left={Math.min(Math.max(PAD.left + band * hover + band / 2 + 12, 0), Math.max(width - 210, 0))}
          top={8}
        >
          {renderTooltip(hover)}
        </TooltipBox>
      )}
    </div>
  );
};

// ─── Barras horizontais (rankings) ────────────────────────────────────────────

export interface HBarItem {
  key: string;
  label: string;
  value: number;
  valueLabel: string;
  detail?: string;
  tone?: SeriesTone;
}

export const HBarList = ({
  items,
  onSelect,
  selectedKey,
  emptyLabel = 'Sem dados no período.'
}: {
  items: HBarItem[];
  onSelect?: (key: string) => void;
  selectedKey?: string | null;
  emptyLabel?: string;
}) => {
  const max = Math.max(...items.map((item) => item.value), 1);
  if (!items.length) return <p className="py-6 text-center text-[13px] text-text-secondary">{emptyLabel}</p>;
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const active = selectedKey === item.key;
        const content = (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className={clsx('min-w-0 truncate text-[13.5px]', active ? 'font-medium text-text-primary' : 'text-text-primary')}>
                {item.label}
              </span>
              <span className="shrink-0 text-[13.5px] font-medium tabular-nums text-text-primary">{item.valueLabel}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.05]">
              <div
                className={clsx('h-full rounded-full transition-[width] duration-700', BG[item.tone ?? 'primary'], !active && selectedKey && 'opacity-50')}
                style={{ width: `${(Math.max(item.value, 0) / max) * 100}%` }}
              />
            </div>
            {item.detail && <p className="mt-1 truncate text-[12px] tabular-nums text-text-muted">{item.detail}</p>}
          </>
        );
        return (
          <li key={item.key}>
            {onSelect ? (
              <button
                type="button"
                onClick={() => onSelect(item.key)}
                aria-pressed={active}
                className={clsx(
                  'block w-full rounded-lg px-2.5 py-2 text-left transition-colors',
                  active ? 'bg-primary/[0.08]' : 'hover:bg-white/[0.04]'
                )}
              >
                {content}
              </button>
            ) : (
              <div className="px-2.5 py-2">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

/**
 * Divide uma série mensal em "meses fechados" (linha cheia) e "mês em andamento" (trecho tracejado
 * do último mês fechado até o atual), para o mês incompleto não parecer queda.
 */
export const splitPartial = (
  key: string,
  label: string,
  tone: SeriesTone,
  values: (number | null)[],
  options: { area?: boolean } = {}
): LineSeries[] => {
  const last = values.length - 1;
  if (last < 1) return [{ key, label, tone, values, dots: true, area: options.area }];
  return [
    { key, label, tone, values: values.map((value, index) => (index === last ? null : value)), dots: true, area: options.area },
    {
      key: `${key}-partial`,
      label: `${label} (parcial)`,
      tone,
      style: 'dashed',
      dots: true,
      values: values.map((value, index) => (index >= last - 1 ? value : null))
    }
  ];
};
