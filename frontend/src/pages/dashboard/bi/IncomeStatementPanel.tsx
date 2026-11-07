import { useEffect, useState } from 'react';
import { useAccess } from '@/hooks/useAccess';
import clsx from 'clsx';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import Button from '@/components/ui/Button';
import { GLASS_DIVIDER, GLASS_INPUT } from '@/styles/glass';
import { saveTaxRate, type IncomeStatement, type IncomeStatementLines } from '@/services/income-statement.service';
import { dashboardKeys, errorMessage, useIncomeStatement } from '../dashboardQueries';
import { brl, capitalize, monthName, pct, share } from './format';
import { periodLabel, type Period } from './period';
import { ErrorState, InfoTip, Panel, PanelHeader, SkeletonBlock } from './ui';
import { INFO } from './glossary';

/**
 * base: linha de partida · deduction: (−) · group: categoria com itens abaixo ·
 * item: subordinado a um group · subtotal: (=) intermediário · result: (=) em destaque.
 */
type LineKind = 'base' | 'deduction' | 'group' | 'item' | 'subtotal' | 'result';

interface Line {
  key: keyof IncomeStatementLines;
  label: string;
  kind: LineKind;
  info?: string;
}

const NET_REVENUE: Line[] = [
  { key: 'grossRevenue', label: 'Receita bruta (faturamento)', kind: 'base', info: INFO.dreGrossRevenue },
  { key: 'taxes', label: 'Impostos sobre vendas', kind: 'deduction', info: INFO.dreTaxes },
  { key: 'refunds', label: 'Devoluções', kind: 'deduction', info: INFO.dreRefunds },
  { key: 'discounts', label: 'Descontos incondicionais', kind: 'deduction', info: INFO.discounts },
  { key: 'netRevenue', label: 'Receita líquida', kind: 'result', info: INFO.dreNetRevenue },
];

const OPERATING_RESULT: Line[] = [
  { key: 'netRevenue', label: 'Receita líquida', kind: 'base', info: INFO.dreNetRevenue },
  { key: 'cmv', label: 'CMV', kind: 'deduction', info: INFO.cmv },
  { key: 'grossProfit', label: 'Lucro bruto', kind: 'subtotal', info: INFO.dreGrossProfit },
  { key: 'operatingExpenses', label: 'Despesas operacionais', kind: 'group', info: INFO.dreOperatingExpenses },
  { key: 'labelCosts', label: 'Etiquetas do Melhor Envio', kind: 'item' },
  { key: 'partnerPayments', label: 'Pagamentos a parceiros', kind: 'item' },
  { key: 'operatingResult', label: 'Resultado operacional', kind: 'result', info: INFO.dreOperatingResult },
];

const SUBTRACTS: LineKind[] = ['deduction', 'group', 'item'];
const OPERATOR: Partial<Record<LineKind, string>> = { deduction: '−', group: '−', subtotal: '=', result: '=' };

// Colunas fixas: operador · descrição · valor · %. Os números alinham pela direita (tabular-nums).
const ROW = 'grid px-2.5 sm:px-3 grid-cols-[1rem_minmax(0,1fr)_auto_3rem] items-baseline gap-x-2 sm:grid-cols-[1.25rem_minmax(0,1fr)_auto_3.5rem] sm:gap-x-3';

/** Ícone "i" discreto: aparece inteiro ao passar o mouse ou focar. */
const QuietInfo = ({ text }: { text: string }) => (
  <span className="ml-1 inline-flex align-middle opacity-50 transition-opacity hover:opacity-100 focus-within:opacity-100">
    <InfoTip text={text} />
  </span>
);

const StatementRow = ({ line, value, grossRevenue }: { line: Line; value: number; grossRevenue: number }) => {
  const { kind } = line;
  const shown = SUBTRACTS.includes(kind) && value !== 0 ? -value : value;
  const isResult = kind === 'result';
  const isFinal = isResult && line.key === 'operatingResult';
  const tone = isFinal ? (value > 0 ? 'text-ok' : value < 0 ? 'text-danger' : 'text-text-primary') : value < 0 && isResult ? 'text-danger' : null;

  return (
    <div
      className={clsx(
        ROW,
        kind === 'item' ? 'py-1' : 'py-2',
        kind === 'group' && 'mt-1',
        kind === 'subtotal' && clsx('mt-1 border-t pt-3', GLASS_DIVIDER),
        isResult && clsx('rounded-lg py-3', isFinal && value > 0 ? 'bg-ok/[0.07]' : 'bg-white/[0.035]')
      )}
    >
      <span aria-hidden="true" className="text-[12px] text-text-muted/60">
        {OPERATOR[kind] ?? ''}
      </span>
      <span
        className={clsx(
          'min-w-0 leading-snug',
          kind === 'base' && 'text-[13.5px] text-text-secondary',
          kind === 'deduction' && 'text-[13.5px] text-text-secondary',
          kind === 'group' && 'text-[13.5px] font-medium text-text-primary',
          kind === 'item' && 'pl-3 text-[12.5px] text-text-muted sm:pl-4',
          kind === 'subtotal' && 'text-[14px] font-semibold text-text-primary',
          isResult && 'text-[14px] font-semibold text-text-primary'
        )}
      >
        {SUBTRACTS.includes(kind) && <span className="sr-only">Menos </span>}
        {line.label}
        {line.info && <QuietInfo text={line.info} />}
      </span>
      <span
        className={clsx(
          'text-right tabular-nums',
          kind === 'item' ? 'text-[12.5px] text-text-muted' : 'text-[13.5px]',
          (kind === 'base' || kind === 'group') && 'text-text-primary',
          kind === 'deduction' && 'text-text-secondary',
          kind === 'subtotal' && 'text-[15px] font-semibold text-text-primary',
          isResult && 'text-[16px] font-semibold sm:text-[17px]',
          isResult && (tone ?? 'text-text-primary')
        )}
      >
        {brl(shown)}
      </span>
      <span className={clsx('text-right text-[12px] tabular-nums', isResult ? 'text-text-secondary' : 'text-text-muted')}>
        {pct(share(value, grossRevenue))}
      </span>
    </div>
  );
};

// As duas colunas têm a mesma altura e o resultado fica no pé de cada uma: "Receita líquida" e
// "Resultado operacional" alinham na mesma linha mesmo com quantidades de itens diferentes.
const Statement = ({ index, title, lines, totals }: { index: string; title: string; lines: Line[]; totals: IncomeStatementLines }) => (
  <div className="flex min-w-0 flex-1 flex-col">
    <div className="mb-3 flex items-center gap-2.5">
      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-white/[0.05] px-1.5 text-[11px] font-medium tabular-nums text-text-muted">
        {index}
      </span>
      <h4 className="text-[14px] font-semibold text-text-primary">{title}</h4>
    </div>
    <div className={clsx(ROW, 'pb-1 text-[11px] font-medium uppercase tracking-wider text-text-muted/70')} aria-hidden="true">
      <span />
      <span />
      <span className="text-right">Valor</span>
      <span className="text-right">%</span>
    </div>
    <div>
      {lines
        .filter((line) => line.kind !== 'result')
        .map((line) => (
          <StatementRow key={line.key} line={line} value={totals[line.key]} grossRevenue={totals.grossRevenue} />
        ))}
    </div>
    <div className="mt-auto pt-2">
      {lines
        .filter((line) => line.kind === 'result')
        .map((line) => (
          <StatementRow key={line.key} line={line} value={totals[line.key]} grossRevenue={totals.grossRevenue} />
        ))}
    </div>
  </div>
);

const rateLabel = (month: IncomeStatement['months'][number]) =>
  month.taxRateSource === 'month'
    ? pct(month.taxRatePct, 2)
    : month.taxRateSource === 'previous'
      ? `${pct(month.taxRatePct, 2)} (estimada)`
      : 'não informada';

/** Alíquota do mês (a do DAS): o painel aplica no faturamento daquele mês. */
const TaxRateEditor = ({ statement }: { statement: IncomeStatement }) => {
  const queryClient = useQueryClient();
  const months = statement.months;
  const [month, setMonth] = useState(months[months.length - 1]?.month ?? '');
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!months.some((item) => item.month === month)) setMonth(months[months.length - 1]?.month ?? '');
  }, [months, month]);

  const parsed = Number(value.replace(',', '.'));
  const valid = value.trim() !== '' && Number.isFinite(parsed) && parsed >= 0 && parsed <= 100;

  const handleSave = async () => {
    if (!valid || !month || saving) return;
    setSaving(true);
    try {
      const items = await saveTaxRate({ month, ratePct: parsed });
      queryClient.setQueryData(dashboardKeys.taxRates(), items);
      await queryClient.invalidateQueries({ queryKey: dashboardKeys.incomeStatementAll() });
      setValue('');
      toast.success('Alíquota salva', { description: `${capitalize(monthName(month, true))}: ${pct(parsed, 2)}.` });
    } catch (caught) {
      toast.error('Não foi possível salvar', { description: caught instanceof Error ? caught.message : 'Tente novamente.' });
    } finally {
      setSaving(false);
    }
  };

  if (months.length === 0) return null;

  const selected = months.find((item) => item.month === month);
  const monthLong = (yyyyMm: string) => `${capitalize(monthName(yyyyMm, true))} de ${yyyyMm.slice(0, 4)}`;

  return (
    <div className={clsx('-mx-4 -mb-4 mt-5 rounded-b-xl border-t bg-white/[0.015] px-4 py-4 sm:-mx-5 sm:-mb-5 sm:px-5', GLASS_DIVIDER)}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-text-primary">
            Alíquota de impostos
            <QuietInfo text={INFO.dreTaxRate} />
          </p>
          {selected && (
            <p className="mt-0.5 text-[12.5px] text-text-muted">
              {selected.taxRateSource === 'month' ? (
                <>
                  Registrada: <span className="font-medium tabular-nums text-text-primary">{pct(selected.taxRatePct, 2)}</span> · {monthLong(selected.month)}
                </>
              ) : selected.taxRateSource === 'previous' ? (
                <span className="text-warn">
                  Estimada: <span className="font-medium tabular-nums">{pct(selected.taxRatePct, 2)}</span> (último mês informado) · {monthLong(selected.month)}
                </span>
              ) : (
                <span className="text-warn">Não informada · {monthLong(selected.month)}</span>
              )}
            </p>
          )}
          {months.length > 1 && (
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-text-muted">
              {months.map((item) => (
                <span key={item.month} className={clsx('tabular-nums', item.taxRateSource !== 'month' && 'text-warn')}>
                  {capitalize(monthName(item.month))}/{item.month.slice(2, 4)}: {rateLabel(item)}
                </span>
              ))}
            </p>
          )}
        </div>
        <form
          className="flex flex-wrap items-center gap-2 sm:flex-nowrap"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
        >
          <select
            aria-label="Mês"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
            className={clsx('h-10 w-full px-3 text-[13px] text-text-primary sm:h-9 sm:w-48', GLASS_INPUT)}
          >
            {months.map((item) => (
              <option key={item.month} value={item.month}>
                {monthLong(item.month)}
              </option>
            ))}
          </select>
          <label className="relative min-w-0 flex-1 sm:flex-none">
            <span className="sr-only">Alíquota em %</span>
            <input
              inputMode="decimal"
              placeholder="Ex.: 6,5"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              className={clsx('h-10 w-full pl-3 pr-7 text-right text-[13px] tabular-nums text-text-primary placeholder:text-text-muted sm:h-9 sm:w-24', GLASS_INPUT)}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-text-muted">%</span>
          </label>
          <Button type="submit" size="sm" variant="primary" disabled={!valid || saving} className="sm:h-9">
            {saving ? 'Salvando…' : 'Salvar'}
          </Button>
        </form>
      </div>
    </div>
  );
};

/** DRE do período em dois visores: até a receita líquida e até o resultado operacional. */
const IncomeStatementPanel = ({ period }: { period: Period }) => {
  const canEditRate = useAccess().can('dre', 'edit');
  const { data, error, isPending, refetch } = useIncomeStatement(period.startDate, period.endDate);
  const missingRate = data?.months.some((month) => month.taxRateSource === 'missing');
  const estimatedRate = data?.months.some((month) => month.taxRateSource === 'previous');

  return (
    <Panel>
      <PanelHeader
        title="Demonstrativo de resultado"
        subtitle="Valores e percentuais sobre a receita bruta"
        info={INFO.dre}
        action={
          <span className="rounded-lg bg-white/[0.04] px-2.5 py-1 text-[12.5px] tabular-nums text-text-secondary">{periodLabel(period)}</span>
        }
      />
      {isPending ? (
        <SkeletonBlock height={280} />
      ) : error && !data ? (
        <ErrorState message={errorMessage(error, 'Falha ao carregar o demonstrativo de resultado.')} onRetry={() => void refetch()} />
      ) : data ? (
        <>
          {(missingRate || estimatedRate) && (
            <p className="mb-3 rounded-lg bg-warn/10 px-3 py-2 text-[12.5px] text-warn">
              {missingRate
                ? 'Falta informar a alíquota de impostos: sem ela, os impostos ficam zerados e a receita líquida aparece maior do que é.'
                : 'Algum mês ainda não tem alíquota: o painel usou a do último mês informado.'}
            </p>
          )}
          <div className={'grid grid-cols-1 lg:grid-cols-2 lg:divide-x lg:divide-white/[0.06]'}>
            <div className="flex flex-col pb-6 lg:pb-0 lg:pr-8">
              <Statement index="01" title="Formação da receita líquida" lines={NET_REVENUE} totals={data.totals} />
            </div>
            <div className={clsx('flex flex-col border-t pt-6 lg:border-t-0 lg:pl-8 lg:pt-0', GLASS_DIVIDER)}>
              <Statement index="02" title="Resultado operacional" lines={OPERATING_RESULT} totals={data.totals} />
            </div>
          </div>
          {canEditRate && <TaxRateEditor statement={data} />}
        </>
      ) : null}
    </Panel>
  );
};

export default IncomeStatementPanel;
