import { useEffect, useState } from 'react';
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

type LineKind = 'start' | 'minus' | 'total' | 'detail';

interface Line {
  key: keyof IncomeStatementLines;
  label: string;
  kind: LineKind;
  info?: string;
}

const NET_REVENUE: Line[] = [
  { key: 'grossRevenue', label: 'Receita bruta (faturamento)', kind: 'start', info: INFO.dreGrossRevenue },
  { key: 'taxes', label: 'Impostos sobre vendas', kind: 'minus', info: INFO.dreTaxes },
  { key: 'refunds', label: 'Devoluções', kind: 'minus', info: INFO.dreRefunds },
  { key: 'discounts', label: 'Descontos incondicionais', kind: 'minus', info: INFO.discounts },
  { key: 'netRevenue', label: 'Receita líquida', kind: 'total', info: INFO.dreNetRevenue },
];

const OPERATING_RESULT: Line[] = [
  { key: 'netRevenue', label: 'Receita líquida', kind: 'start', info: INFO.dreNetRevenue },
  { key: 'cmv', label: 'CMV', kind: 'minus', info: INFO.cmv },
  { key: 'grossProfit', label: 'Lucro bruto', kind: 'total', info: INFO.dreGrossProfit },
  { key: 'operatingExpenses', label: 'Despesas operacionais', kind: 'minus', info: INFO.dreOperatingExpenses },
  { key: 'labelCosts', label: 'Etiquetas do Melhor Envio', kind: 'detail' },
  { key: 'partnerPayments', label: 'Pagamentos a parceiros', kind: 'detail' },
  { key: 'operatingResult', label: 'Resultado operacional', kind: 'total', info: INFO.dreOperatingResult },
];

const SIGN: Record<LineKind, string> = { start: '', minus: '(−)', total: '(=)', detail: '' };

const Statement = ({ title, lines, totals }: { title: string; lines: Line[]; totals: IncomeStatementLines }) => (
  <div className="min-w-0">
    <p className="mb-2 text-[12px] font-medium uppercase tracking-wide text-text-muted">{title}</p>
    <dl>
      {lines.map((line) => {
        const value = totals[line.key];
        const negative = line.kind === 'total' && value < 0;
        return (
          <div
            key={line.key}
            className={clsx(
              'flex items-baseline justify-between gap-3 py-2',
              line.kind === 'total' && clsx('border-t', GLASS_DIVIDER),
              line.kind === 'detail' && 'py-1 pl-7 sm:pl-8'
            )}
          >
            <dt
              className={clsx(
                'flex min-w-0 items-center gap-1.5',
                line.kind === 'total' ? 'text-[14px] font-semibold text-text-primary' : 'text-[13.5px] text-text-secondary',
                line.kind === 'detail' && 'text-[12.5px] text-text-muted'
              )}
            >
              <span className="w-6 shrink-0 text-text-muted">{SIGN[line.kind]}</span>
              <span className="min-w-0 leading-snug">{line.label}</span>
              {line.info && <InfoTip text={line.info} />}
            </dt>
            <dd className="flex shrink-0 items-baseline gap-3 tabular-nums">
              <span
                className={clsx(
                  line.kind === 'total' ? 'text-[15px] font-semibold' : 'text-[13.5px]',
                  line.kind === 'detail' ? 'text-[12.5px] text-text-muted' : negative ? 'text-danger' : 'text-text-primary'
                )}
              >
                {brl((line.kind === 'minus' || line.kind === 'detail') && value !== 0 ? -value : value)}
              </span>
              <span className="hidden w-12 text-right text-[12px] text-text-muted sm:inline">{pct(share(value, totals.grossRevenue))}</span>
            </dd>
          </div>
        );
      })}
    </dl>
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

  return (
    <div className={clsx('mt-4 border-t pt-4', GLASS_DIVIDER)}>
      <p className="mb-2 flex items-center gap-1.5 text-[13px] text-text-secondary">
        Alíquota de impostos
        <InfoTip text={INFO.dreTaxRate} />
      </p>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-text-muted">
        {months.map((item) => (
          <span key={item.month} className={clsx(item.taxRateSource !== 'month' && 'text-warn')}>
            {capitalize(monthName(item.month))}/{item.month.slice(0, 4)}: {rateLabel(item)}
          </span>
        ))}
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void handleSave();
        }}
      >
        <select
          aria-label="Mês"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
          className={clsx('h-10 px-3 text-[13px] text-text-primary sm:h-8', GLASS_INPUT)}
        >
          {months.map((item) => (
            <option key={item.month} value={item.month}>
              {capitalize(monthName(item.month, true))} de {item.month.slice(0, 4)}
            </option>
          ))}
        </select>
        <label className="relative">
          <span className="sr-only">Alíquota em %</span>
          <input
            inputMode="decimal"
            placeholder="Ex.: 6"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            className={clsx('h-10 w-24 pl-3 pr-7 text-[13px] tabular-nums text-text-primary placeholder:text-text-muted sm:h-8', GLASS_INPUT)}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-text-muted">%</span>
        </label>
        <Button type="submit" size="sm" variant="primary" disabled={!valid || saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      </form>
    </div>
  );
};

/** DRE do período em dois visores: até a receita líquida e até o resultado operacional. */
const IncomeStatementPanel = ({ period }: { period: Period }) => {
  const { data, error, isPending, refetch } = useIncomeStatement(period.startDate, period.endDate);
  const missingRate = data?.months.some((month) => month.taxRateSource === 'missing');
  const estimatedRate = data?.months.some((month) => month.taxRateSource === 'previous');

  return (
    <Panel>
      <PanelHeader
        title="Demonstrativo de resultado"
        subtitle={`${periodLabel(period)} · % sobre a receita bruta`}
        info={INFO.dre}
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
          <div className="grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-2">
            <Statement title="Receita líquida" lines={NET_REVENUE} totals={data.totals} />
            <Statement title="Resultado operacional" lines={OPERATING_RESULT} totals={data.totals} />
          </div>
          <TaxRateEditor statement={data} />
        </>
      ) : null}
    </Panel>
  );
};

export default IncomeStatementPanel;
