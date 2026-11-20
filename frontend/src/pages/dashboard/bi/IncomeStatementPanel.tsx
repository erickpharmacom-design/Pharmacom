import { useEffect, useMemo, useState } from 'react';
import { useAccess } from '@/hooks/useAccess';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Target } from 'lucide-react';
import Button from '@/components/ui/Button';
import FinanceGoalsDialog from '@/pages/finance/FinanceGoalsDialog';
import { getFinanceGoals, type FinanceGoals } from '@/services/finance-reports.service';
import { GLASS_DIVIDER, GLASS_INPUT } from '@/styles/glass';
import { saveTaxRate, type IncomeStatement, type IncomeStatementLines } from '@/services/income-statement.service';
import { dashboardKeys, errorMessage, useIncomeStatement } from '../dashboardQueries';
import { brl, capitalize, monthName, pct, share } from './format';
import { periodLabel, type Period } from './period';
import { ErrorState, InfoTip, Panel, PanelHeader, SkeletonBlock } from './ui';
import { INFO } from './glossary';
import Select from '@/components/ui/Select';
import { useExportSheets, type ExportSheet } from './excelExport';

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
  { key: 'refunds', label: 'Devoluções', kind: 'deduction', info: INFO.dreRefunds },
  { key: 'discounts', label: 'Descontos incondicionais', kind: 'deduction', info: INFO.discounts },
  { key: 'taxes', label: 'Impostos sobre vendas', kind: 'deduction', info: INFO.dreTaxes },
  { key: 'netRevenue', label: 'Receita líquida', kind: 'result', info: INFO.dreNetRevenue },
];

const RESULT: Line[] = [
  { key: 'netRevenue', label: 'Receita líquida', kind: 'base', info: INFO.dreNetRevenue },
  { key: 'cmv', label: 'CMV', kind: 'deduction', info: INFO.dreCmv },
  { key: 'cmvExtra', label: 'Perdas de estoque', kind: 'deduction', info: INFO.dreCmvExtra },
  { key: 'grossProfit', label: 'Lucro bruto', kind: 'subtotal', info: INFO.dreGrossProfit },
  { key: 'opex', label: 'Despesas operacionais', kind: 'group', info: INFO.dreOperatingExpenses },
  { key: 'marketing', label: 'Marketing (com parceiros)', kind: 'item' },
  { key: 'commercial', label: 'Comercial', kind: 'item' },
  { key: 'operational', label: 'Operacional (com etiquetas)', kind: 'item' },
  { key: 'administrative', label: 'Administrativo', kind: 'item' },
  { key: 'ebitda', label: 'EBITDA', kind: 'subtotal', info: INFO.dreEbitda },
  { key: 'financial', label: 'Despesas financeiras', kind: 'deduction', info: INFO.dreFinancial },
  { key: 'result', label: 'Resultado gerencial', kind: 'result', info: INFO.dreOperatingResult },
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
  const isFinal = isResult && line.key === 'result';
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
// "Resultado gerencial" alinham na mesma linha mesmo com quantidades de itens diferentes.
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
  month.taxSource === 'das'
    ? 'DAS lançado'
    : month.taxRateSource === 'month'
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
          <Select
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
          </Select>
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

const money = (value: number | null) => (value === null ? '—' : brl(value));
const percent = (value: number | null) => (value === null ? '—' : pct(value, 1));

/** Indicadores do período (RN-72), comparados com as metas quando houver (RN-111). */
const Indicators = ({ totals, goals }: { totals: IncomeStatement['totals']; goals: FinanceGoals | undefined }) => {
  const items: Array<{ label: string; value: string; info: string; goal?: string; bad?: boolean }> = [
    {
      label: 'Margem bruta',
      value: percent(totals.grossMarginPct),
      info: INFO.dreGrossProfit,
      goal: goals?.grossMarginMin != null ? `meta ${pct(goals.grossMarginMin, 1)}` : undefined,
      bad: goals?.grossMarginMin != null && totals.grossMarginPct !== null && totals.grossMarginPct < goals.grossMarginMin
    },
    {
      label: 'Margem EBITDA',
      value: percent(totals.ebitdaMarginPct),
      info: INFO.dreEbitda,
      goal: goals?.ebitdaMarginMin != null ? `meta ${pct(goals.ebitdaMarginMin, 1)}` : undefined,
      bad: goals?.ebitdaMarginMin != null && totals.ebitdaMarginPct !== null && totals.ebitdaMarginPct < goals.ebitdaMarginMin
    },
    { label: 'Margem de resultado', value: percent(totals.resultMarginPct), info: INFO.dreOperatingResult },
    { label: 'Margem de contribuição', value: percent(totals.contributionMarginPct), info: INFO.dreContribution },
    { label: 'Ponto de equilíbrio', value: money(totals.breakEven), info: INFO.dreBreakEven },
    {
      label: 'MER',
      value: totals.mer === null ? '—' : totals.mer.toLocaleString('pt-BR', { maximumFractionDigits: 2 }),
      info: INFO.dreMer,
      goal: goals?.merMin != null ? `meta ${goals.merMin.toLocaleString('pt-BR')}` : undefined,
      bad: goals?.merMin != null && totals.mer !== null && totals.mer < goals.merMin
    },
    {
      label: 'CAC',
      value: money(totals.cac),
      info: INFO.dreCac,
      goal: goals?.cacMax != null ? `limite ${brl(goals.cacMax)}` : undefined,
      bad: goals?.cacMax != null && totals.cac !== null && totals.cac > goals.cacMax
    },
    { label: 'Ticket médio', value: money(totals.avgTicket), info: INFO.avgTicket }
  ];
  return (
    <div className={clsx('mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4 sm:grid-cols-4', GLASS_DIVIDER)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <span className="flex items-center text-[12px] text-text-muted">
            {item.label}
            <QuietInfo text={item.info} />
          </span>
          <span className={clsx('block text-[16px] font-semibold tabular-nums', item.bad ? 'text-danger' : 'text-text-primary')}>{item.value}</span>
          {item.goal && <span className={clsx('text-[11.5px]', item.bad ? 'text-danger' : 'text-text-muted')}>{item.goal}</span>}
        </div>
      ))}
    </div>
  );
};

/** DRE gerencial do período em dois visores: até a receita líquida e até o resultado (RN-70 a RN-73). */
const EXPORT_LINES: Array<{ key: keyof IncomeStatementLines; label: string; sign: 1 | -1 }> = [
  { key: 'grossRevenue', label: 'Receita bruta', sign: 1 },
  { key: 'refunds', label: '(-) Devoluções', sign: -1 },
  { key: 'discounts', label: '(-) Descontos incondicionais', sign: -1 },
  { key: 'taxes', label: '(-) Impostos sobre vendas', sign: -1 },
  { key: 'netRevenue', label: 'Receita líquida', sign: 1 },
  { key: 'cmv', label: '(-) CMV', sign: -1 },
  { key: 'cmvExtra', label: '(-) Perdas de estoque', sign: -1 },
  { key: 'grossProfit', label: 'Lucro bruto', sign: 1 },
  { key: 'marketing', label: '   (-) Marketing (com parceiros)', sign: -1 },
  { key: 'commercial', label: '   (-) Comercial', sign: -1 },
  { key: 'operational', label: '   (-) Operacional (com etiquetas)', sign: -1 },
  { key: 'administrative', label: '   (-) Administrativo', sign: -1 },
  { key: 'opex', label: '(-) Despesas operacionais', sign: -1 },
  { key: 'ebitda', label: 'EBITDA', sign: 1 },
  { key: 'financial', label: '(-) Despesas financeiras', sign: -1 },
  { key: 'result', label: 'Resultado gerencial', sign: 1 }
];

/** DRE com uma coluna por mês e o total, mais os indicadores do período. */
const statementSheets = (statement: IncomeStatement): ExportSheet[] => {
  const monthLabel = (yyyyMm: string) => `${capitalize(monthName(yyyyMm))}/${yyyyMm.slice(2, 4)}`;
  const indicators: Array<{ label: string; key: keyof IncomeStatement['totals']; kind: 'pct' | 'money' | 'number' }> = [
    { label: 'Margem bruta', key: 'grossMarginPct', kind: 'pct' },
    { label: 'Margem EBITDA', key: 'ebitdaMarginPct', kind: 'pct' },
    { label: 'Margem de resultado', key: 'resultMarginPct', kind: 'pct' },
    { label: 'Margem de contribuição', key: 'contributionMarginPct', kind: 'pct' },
    { label: 'Ponto de equilíbrio', key: 'breakEven', kind: 'money' },
    { label: 'MER', key: 'mer', kind: 'number' },
    { label: 'CAC', key: 'cac', kind: 'money' },
    { label: 'Ticket médio', key: 'avgTicket', kind: 'money' }
  ];
  return [
    {
      name: 'DRE',
      columns: [{ label: 'Linha', width: 36 }, ...statement.months.map((month) => ({ label: monthLabel(month.month), kind: 'money' as const })), { label: 'Total', kind: 'money' }, { label: '% receita bruta', kind: 'pct', width: 14 }],
      rows: EXPORT_LINES.map((line) => [
        line.label,
        ...statement.months.map((month) => line.sign * month[line.key]),
        line.sign * statement.totals[line.key],
        share(statement.totals[line.key], statement.totals.grossRevenue)
      ])
    },
    {
      name: 'Indicadores DRE',
      columns: [{ label: 'Indicador', width: 26 }, { label: 'Valor (R$)', kind: 'money' }, { label: 'Percentual', kind: 'pct' }, { label: 'Número', kind: 'number' }],
      rows: indicators.map((item) => {
        const value = statement.totals[item.key] as number | null;
        return [item.label, item.kind === 'money' ? value : null, item.kind === 'pct' ? value : null, item.kind === 'number' ? value : null];
      })
    }
  ];
};

const IncomeStatementPanel = ({ period }: { period: Period }) => {
  const { can } = useAccess();
  const canEditRate = can('dre', 'edit');
  const [goalsOpen, setGoalsOpen] = useState(false);
  const { data, error, isPending, refetch } = useIncomeStatement(period.startDate, period.endDate);
  const goals = useQuery({ queryKey: ['finance', 'goals'], queryFn: getFinanceGoals, staleTime: 5 * 60_000 });
  const estimatedMonths = data?.months.filter((month) => month.taxSource !== 'das') ?? [];
  const missingRate = estimatedMonths.some((month) => month.taxRateSource === 'missing');
  const estimatedRate = estimatedMonths.some((month) => month.taxRateSource === 'previous');
  useExportSheets('finance.dre', useMemo(() => (data ? statementSheets(data) : null), [data]));

  return (
    <Panel>
      <PanelHeader
        title="Demonstrativo de resultado"
        subtitle="Gerencial, por competência · percentuais sobre a receita bruta"
        info={INFO.dre}
        action={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setGoalsOpen(true)}>
              <Target className="h-3.5 w-3.5" /> Metas
            </Button>
            <span className="rounded-lg bg-white/[0.04] px-2.5 py-1 text-[12.5px] tabular-nums text-text-secondary">{periodLabel(period)}</span>
          </div>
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
                ? 'Mês sem DAS lançado e sem alíquota: os impostos ficam zerados e a receita líquida aparece maior do que é. Lance o DAS em Despesas ou informe a alíquota.'
                : 'Algum mês ainda não tem DAS lançado nem alíquota própria: o painel usou a alíquota do último mês informado.'}
            </p>
          )}
          <div className={'grid grid-cols-1 lg:grid-cols-2 lg:divide-x lg:divide-white/[0.06]'}>
            <div className="flex flex-col pb-6 lg:pb-0 lg:pr-8">
              <Statement index="01" title="Formação da receita líquida" lines={NET_REVENUE} totals={data.totals} />
            </div>
            <div className={clsx('flex flex-col border-t pt-6 lg:border-t-0 lg:pl-8 lg:pt-0', GLASS_DIVIDER)}>
              <Statement index="02" title="Resultado gerencial" lines={RESULT} totals={data.totals} />
            </div>
          </div>
          <Indicators totals={data.totals} goals={goals.data} />
          {canEditRate && <TaxRateEditor statement={data} />}
        </>
      ) : null}
      <FinanceGoalsDialog open={goalsOpen} canEdit={can('goals', 'edit')} onClose={() => setGoalsOpen(false)} />
    </Panel>
  );
};

export default IncomeStatementPanel;
