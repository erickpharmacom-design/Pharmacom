import type { ReactNode } from 'react';
import clsx from 'clsx';
import * as Tooltip from '@radix-ui/react-tooltip';
import { ArrowDownRight, ArrowUpRight, Info, RefreshCw } from 'lucide-react';
import { DatePickerButton } from '@/components/ui/DateRangePicker';
import { GLASS_CARD, GLASS_POPOVER } from '@/styles/glass';
import { localIso } from './format';
import { PERIOD_PRESETS, type Period, type PeriodPreset, rangeForPreset } from './period';

// ─── Blocos ───────────────────────────────────────────────────────────────────

export const Panel = ({ children, className }: { children: ReactNode; className?: string }) => (
  <section className={clsx('min-w-0 p-4 sm:p-5', GLASS_CARD, className)}>{children}</section>
);

export const PanelHeader = ({
  title,
  subtitle,
  info,
  action
}: {
  title: string;
  subtitle?: ReactNode;
  info?: string;
  action?: ReactNode;
}) => (
  <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
    <div className="min-w-0">
      <h3 className="flex items-center gap-1.5 text-[15px] font-semibold text-text-primary">
        {title}
        {info && <InfoTip text={info} />}
      </h3>
      {subtitle && <p className="mt-0.5 text-[13px] text-text-secondary">{subtitle}</p>}
    </div>
    {action}
  </div>
);

export const Chip = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span className={clsx('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium tabular-nums', className)}>
    {children}
  </span>
);

// ─── Tooltip de explicação ────────────────────────────────────────────────────

export const InfoTip = ({ text }: { text: string }) => (
  <Tooltip.Root>
    <Tooltip.Trigger asChild>
      <button
        type="button"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:text-text-secondary focus-visible:text-text-primary"
        aria-label={text}
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content
        side="top"
        sideOffset={6}
        collisionPadding={12}
        className={clsx('z-[1200] max-w-80 whitespace-pre-line rounded-lg px-3 py-2.5 text-[12.5px] leading-relaxed text-text-primary', GLASS_POPOVER)}
      >
        {text}
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>
);

// ─── Variação ─────────────────────────────────────────────────────────────────

/**
 * Selo de variação. `unit="pp"` para diferenças de percentual (margem, recompra).
 * `inverse` quando subir é ruim (ex.: chargeback, descontos).
 */
export const DeltaChip = ({
  value,
  unit = '%',
  label,
  inverse = false
}: {
  value: number | null;
  unit?: '%' | 'pp';
  label?: string;
  inverse?: boolean;
}) => {
  if (value === null || !Number.isFinite(value)) {
    return <span className="text-[12.5px] text-text-muted">Sem base de comparação</span>;
  }
  const up = value >= 0;
  const good = inverse ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const formatted = `${up ? '+' : '−'}${Math.abs(value).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}${unit === 'pp' ? ' p.p.' : '%'}`;
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <Chip className={good ? 'bg-ok/10 text-ok' : 'bg-danger/10 text-danger'}>
        <Icon className="h-3 w-3" aria-hidden="true" />
        {formatted}
      </Chip>
      {label && <span className="text-[12px] text-text-muted">{label}</span>}
    </span>
  );
};

// ─── Indicador ────────────────────────────────────────────────────────────────

export const KpiCard = ({
  label,
  value,
  info,
  delta,
  helper,
  tone = 'default',
  action,
  children,
  className
}: {
  label: string;
  value: ReactNode;
  info?: string;
  delta?: ReactNode;
  helper?: ReactNode;
  tone?: 'default' | 'good' | 'bad' | 'projected';
  /** Botão discreto no canto do título (ex.: editar). */
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}) => (
  <div className={clsx('flex min-w-0 flex-col px-4 py-3.5', GLASS_CARD, className)}>
    <div className="flex items-center justify-between gap-2">
      <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-text-secondary">
        <span className="truncate">{label}</span>
        {info && <InfoTip text={info} />}
      </p>
      {action}
    </div>
    <p
      className={clsx(
        'mt-1 truncate text-[22px] font-semibold leading-tight tabular-nums',
        tone === 'good' && 'text-ok',
        tone === 'bad' && 'text-danger',
        tone === 'projected' && 'text-text-secondary',
        tone === 'default' && 'text-text-primary'
      )}
    >
      {value}
    </p>
    {children}
    {(delta || helper) && (
      <div className="mt-1.5 space-y-1">
        {delta}
        {helper && <p className="text-[12.5px] leading-snug text-text-muted">{helper}</p>}
      </div>
    )}
  </div>
);

export const ProgressBar = ({ value, tone = 'primary' }: { value: number; tone?: 'primary' | 'ok' }) => (
  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.06]" role="presentation">
    <div
      className={clsx('h-full rounded-full transition-[width] duration-700', tone === 'ok' ? 'bg-ok' : 'bg-primary')}
      style={{ width: `${Math.max(0, Math.min(value, 100))}%` }}
    />
  </div>
);

// ─── Estados ──────────────────────────────────────────────────────────────────

export const SkeletonGrid = ({ count = 4, className }: { count?: number; className?: string }) => (
  <div className={clsx('grid gap-3', className)} aria-busy="true" aria-label="Carregando">
    {Array.from({ length: count }, (_, index) => (
      <div key={index} className={clsx('h-[104px] animate-pulse', GLASS_CARD)} />
    ))}
  </div>
);

export const SkeletonBlock = ({ height = 260 }: { height?: number }) => (
  <div className={clsx('animate-pulse', GLASS_CARD)} style={{ height }} aria-busy="true" aria-label="Carregando" />
);

export const ErrorState = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <div className="flex flex-col items-start gap-1.5 rounded-xl bg-danger/10 px-4 py-3 text-sm text-danger">
    <span>{message}</span>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1.5 text-[13px] font-medium underline underline-offset-2"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        Tentar novamente
      </button>
    )}
  </div>
);

export const EmptyState = ({ children }: { children: ReactNode }) => (
  <p className="py-8 text-center text-[13px] text-text-secondary">{children}</p>
);

// ─── Filtro de período ────────────────────────────────────────────────────────

export const segmentCls = (active: boolean) =>
  clsx(
    'h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors',
    active ? 'bg-white/[0.08] font-medium text-text-primary' : 'text-text-secondary hover:text-text-primary'
  );

export const PeriodFilter = ({ period, onChange }: { period: Period; onChange: (period: Period) => void }) => {
  const select = (preset: PeriodPreset) => {
    if (preset === 'custom') {
      onChange({ ...period, preset });
      return;
    }
    onChange({ preset, ...rangeForPreset(preset) });
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div
        className="-mx-4 flex min-w-0 items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
        role="radiogroup"
        aria-label="Período"
      >
        {PERIOD_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            role="radio"
            aria-checked={period.preset === preset.id}
            onClick={() => select(preset.id)}
            className={segmentCls(period.preset === preset.id)}
          >
            {preset.label}
          </button>
        ))}
      </div>
      {period.preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2">
          <DatePickerButton
            label="De"
            value={period.startDate}
            max={period.endDate}
            rangeStart={period.startDate}
            rangeEnd={period.endDate}
            onChange={(startDate) => onChange({ ...period, startDate })}
          />
          <span className="text-text-muted" aria-hidden="true">→</span>
          <DatePickerButton
            label="Até"
            value={period.endDate}
            min={period.startDate}
            max={localIso(new Date())}
            rangeStart={period.startDate}
            rangeEnd={period.endDate}
            onChange={(endDate) => onChange({ ...period, endDate })}
          />
        </div>
      )}
    </div>
  );
};
