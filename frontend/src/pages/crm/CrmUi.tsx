import type { ReactNode } from 'react';
import clsx from 'clsx';
import type { SegmentOrNone } from '@/services/crm.service';
import { GLASS_INPUT } from '@/styles/glass';
import { SEGMENT_INFO } from './crm';

export const inputCls = clsx('h-9 w-full px-3 text-[13.5px] text-text-primary placeholder:text-text-muted', GLASS_INPUT);

export const SegmentBadge = ({ segment, className }: { segment: SegmentOrNone; className?: string }) => (
  <span className={clsx('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-medium', SEGMENT_INFO[segment].badge, className)}>
    <span className={clsx('h-1.5 w-1.5 rounded-full', SEGMENT_INFO[segment].dot)} aria-hidden="true" />
    {SEGMENT_INFO[segment].label}
  </span>
);

/** Grupo de opções liga/desliga (vários ao mesmo tempo). Nenhuma marcada = sem filtro. */
export function ChipGroup<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T[];
  onChange: (value: T[]) => void;
}) {
  const toggle = (option: T) => onChange(value.includes(option) ? value.filter((item) => item !== option) : [...value, option]);
  return (
    <div className="min-w-0">
      <span className="mb-1 block text-[12px] text-text-muted">{label}</span>
      <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
        {options.map((option) => {
          const active = value.includes(option.value);
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(option.value)}
              className={clsx(
                'h-7 rounded-md px-2.5 text-[12.5px] transition-colors',
                active ? 'bg-primary/15 font-medium text-primary' : 'bg-white/[0.04] text-text-secondary hover:text-text-primary'
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Mínimo e máximo numéricos (vazio = sem limite). */
export const RangeField = ({
  label,
  min,
  max,
  onChange,
  step = 1,
  prefix
}: {
  label: string;
  min: number | null | undefined;
  max: number | null | undefined;
  onChange: (min: number | null, max: number | null) => void;
  step?: number;
  prefix?: string;
}) => {
  const parse = (raw: string) => (raw.trim() === '' ? null : Math.max(0, Number(raw.replace(',', '.')) || 0));
  return (
    <div className="min-w-0">
      <span className="mb-1 block text-[12px] text-text-muted">{label}</span>
      <div className="flex items-center gap-1.5">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step={step}
          value={min ?? ''}
          onChange={(event) => onChange(parse(event.target.value), max ?? null)}
          placeholder={prefix ? `${prefix} mín.` : 'mín.'}
          aria-label={`${label} mínimo`}
          className={inputCls}
        />
        <span className="text-text-muted">–</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step={step}
          value={max ?? ''}
          onChange={(event) => onChange(min ?? null, parse(event.target.value))}
          placeholder={prefix ? `${prefix} máx.` : 'máx.'}
          aria-label={`${label} máximo`}
          className={inputCls}
        />
      </div>
    </div>
  );
};

export const Notice = ({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'ok'; children: ReactNode }) => (
  <div
    className={clsx(
      'rounded-xl px-3.5 py-2.5 text-[13px]',
      tone === 'warn' && 'bg-warn/10 text-warn',
      tone === 'ok' && 'bg-ok/10 text-ok',
      tone === 'info' && 'bg-primary/10 text-text-secondary'
    )}
  >
    {children}
  </div>
);
