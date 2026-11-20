import { useMemo } from 'react';
import clsx from 'clsx';
import { GLASS_DIVIDER } from '@/styles/glass';
import { PARTNER_TYPE_LABELS, type PartnerProfileType } from '@/services/athletes.service';
import type { PartnerResult } from '@/services/analytics.service';
import { errorMessage, usePartnerResults } from '../dashboardQueries';
import { brl, brlCompact, num, pct } from './format';
import { periodLabel, type Period } from './period';
import { EmptyState, ErrorState, Panel, PanelHeader, SkeletonBlock } from './ui';
import { INFO } from './glossary';
import { hasActivity, summarizePartnerResults } from './partnerResults';
import { useExportSheets } from './excelExport';

const signedTone = (value: number) => (value < 0 ? 'text-danger' : value > 0 ? 'text-ok' : 'text-text-secondary');
const returnLabel = (value: number | null) => (value === null ? '—' : `${value > 0 ? '+' : ''}${pct(value, 0)}`);

const Metric = ({ label, value, tone }: { label: string; value: string; tone?: string }) => (
  <div className="rounded-xl bg-background/60 px-3 py-2.5">
    <dt className="text-[12.5px] text-text-secondary">{label}</dt>
    <dd className={clsx('mt-0.5 text-[16px] font-semibold tabular-nums', tone ?? 'text-text-primary')}>{value}</dd>
  </div>
);

const costDetail = (row: PartnerResult) =>
  [row.costCash > 0 ? `${brl(row.costCash)} em dinheiro` : null, row.costProducts > 0 ? `${brl(row.costProducts)} em produtos` : null]
    .filter(Boolean)
    .join(' + ');

/** Receita atribuída − CMV − custo do parceiro (pagamentos em dinheiro e produtos), retorno e CAC (RN-102). */
const PartnerResultsPanel = ({
  period,
  type,
  selected,
  onSelect
}: {
  period: Period;
  type: 'all' | PartnerProfileType;
  selected: string | null;
  onSelect: (id: string) => void;
}) => {
  const { data, error, isPending, refetch } = usePartnerResults(period.startDate, period.endDate);

  const rows = useMemo(
    () => (data?.partners ?? []).filter((row) => (type === 'all' || row.profileType === type) && hasActivity(row)),
    [data, type]
  );
  const totals = useMemo(() => summarizePartnerResults(rows), [rows]);
  useExportSheets(
    'partners.results',
    useMemo(
      () =>
        data
          ? [
              {
                name: 'Resultado por parceiro',
                columns: [
                  { label: 'Parceiro', width: 28 },
                  { label: 'Tipo', width: 16 },
                  { label: 'Vendas', kind: 'int' as const, width: 10 },
                  { label: 'Receita', kind: 'money' as const },
                  { label: 'CMV', kind: 'money' as const },
                  { label: 'Custo em dinheiro', kind: 'money' as const, width: 17 },
                  { label: 'Custo em produtos', kind: 'money' as const, width: 17 },
                  { label: 'Custo total', kind: 'money' as const },
                  { label: 'Resultado', kind: 'money' as const },
                  { label: 'Retorno', kind: 'pct' as const, width: 12 },
                  { label: 'Clientes novos', kind: 'int' as const, width: 14 },
                  { label: 'CAC', kind: 'money' as const }
                ],
                rows: [
                  ...rows.map((row) => [
                    row.name,
                    PARTNER_TYPE_LABELS[row.profileType].label,
                    row.sales,
                    row.revenue,
                    row.cmv,
                    row.costCash,
                    row.costProducts,
                    row.cost,
                    row.result,
                    row.returnPct,
                    row.newClients,
                    row.cac
                  ]),
                  ['Total', '', rows.reduce((sum, row) => sum + row.sales, 0), totals.revenue, totals.cmv, null, null, totals.cost, totals.result, totals.returnPct, totals.newClients, totals.cac]
                ]
              }
            ]
          : null,
      [data, rows, totals]
    )
  );

  return (
    <Panel>
      <PanelHeader
        title="Resultado por parceiro"
        subtitle={`${periodLabel(period)} · receita − CMV − custo do parceiro`}
        info={INFO.partnerResult}
      />
      {isPending ? (
        <SkeletonBlock height={240} />
      ) : error && !data ? (
        <ErrorState message={errorMessage(error, 'Falha ao carregar o resultado dos parceiros.')} onRetry={() => void refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState>Nenhum parceiro com venda ou custo no período.</EmptyState>
      ) : (
        <>
          <dl className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Metric label="Resultado" value={brlCompact(totals.result)} tone={signedTone(totals.result)} />
            <Metric label="Custo dos parceiros" value={brlCompact(totals.cost)} />
            <Metric label="Retorno" value={returnLabel(totals.returnPct)} tone={totals.returnPct === null ? undefined : signedTone(totals.returnPct)} />
            <Metric label="CAC" value={totals.cac === null ? '—' : brl(totals.cac)} />
          </dl>

          {/* Celular: um cartão por parceiro. */}
          <ul className="space-y-2 md:hidden">
            {rows.map((row) => (
              <li key={row.partnerId}>
                <button
                  type="button"
                  onClick={() => onSelect(row.partnerId)}
                  aria-pressed={selected === row.partnerId}
                  className={clsx(
                    'w-full rounded-xl border px-3.5 py-3 text-left',
                    selected === row.partnerId ? 'border-primary/50 bg-primary/[0.06]' : 'border-white/[0.06]'
                  )}
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-[14px] font-medium text-text-primary">{row.name}</span>
                    <span className={clsx('shrink-0 text-[14px] font-semibold tabular-nums', signedTone(row.result))}>{brl(row.result)}</span>
                  </span>
                  <span className="mt-1 block text-[12.5px] tabular-nums text-text-secondary">
                    {PARTNER_TYPE_LABELS[row.profileType].label} · receita {brlCompact(row.revenue)} · CMV {brlCompact(row.cmv)} · custo {brlCompact(row.cost)}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] tabular-nums text-text-secondary">
                    Retorno {returnLabel(row.returnPct)} · {num(row.newClients)} {row.newClients === 1 ? 'cliente novo' : 'clientes novos'} · CAC {row.cac === null ? '—' : brl(row.cac)}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {/* Computador: tabela. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className={clsx('whitespace-nowrap border-b text-[12px] text-text-muted', GLASS_DIVIDER)}>
                  <th className="px-3 py-2.5 font-medium">Parceiro</th>
                  <th className="px-3 py-2.5 text-right font-medium">Receita</th>
                  <th className="px-3 py-2.5 text-right font-medium">CMV</th>
                  <th className="px-3 py-2.5 text-right font-medium">Custo</th>
                  <th className="px-3 py-2.5 text-right font-medium">Resultado</th>
                  <th className="px-3 py-2.5 text-right font-medium">Retorno</th>
                  <th className="px-3 py-2.5 text-right font-medium">Clientes novos</th>
                  <th className="px-3 py-2.5 text-right font-medium">CAC</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {rows.map((row) => (
                  <tr
                    key={row.partnerId}
                    onClick={() => onSelect(row.partnerId)}
                    className={clsx(
                      'cursor-pointer border-b last:border-b-0 hover:bg-white/[0.03]',
                      GLASS_DIVIDER,
                      selected === row.partnerId && 'bg-primary/[0.06]'
                    )}
                  >
                    <td className="px-3 py-2.5">
                      <span className="block font-medium text-text-primary">{row.name}</span>
                      <span className="block text-[12px] text-text-muted">
                        {PARTNER_TYPE_LABELS[row.profileType].label} · {num(row.sales)} {row.sales === 1 ? 'venda' : 'vendas'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right text-text-primary">{brl(row.revenue)}</td>
                    <td className="px-3 py-2.5 text-right text-text-secondary">{brl(row.cmv)}</td>
                    <td className="px-3 py-2.5 text-right text-text-secondary" title={costDetail(row) || undefined}>
                      {brl(row.cost)}
                    </td>
                    <td className={clsx('px-3 py-2.5 text-right font-semibold', signedTone(row.result))}>{brl(row.result)}</td>
                    <td className={clsx('px-3 py-2.5 text-right', row.returnPct === null ? 'text-text-muted' : signedTone(row.returnPct))}>
                      {returnLabel(row.returnPct)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-text-secondary">{num(row.newClients)}</td>
                    <td className="px-3 py-2.5 text-right text-text-secondary">{row.cac === null ? '—' : brl(row.cac)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="tabular-nums">
                <tr className="text-[13px] font-semibold">
                  <td className="px-3 py-2.5 text-text-primary">Total</td>
                  <td className="px-3 py-2.5 text-right text-text-primary">{brl(totals.revenue)}</td>
                  <td className="px-3 py-2.5 text-right text-text-secondary">{brl(totals.cmv)}</td>
                  <td className="px-3 py-2.5 text-right text-text-secondary">{brl(totals.cost)}</td>
                  <td className={clsx('px-3 py-2.5 text-right', signedTone(totals.result))}>{brl(totals.result)}</td>
                  <td className="px-3 py-2.5 text-right text-text-secondary">{returnLabel(totals.returnPct)}</td>
                  <td className="px-3 py-2.5 text-right text-text-secondary">{num(totals.newClients)}</td>
                  <td className="px-3 py-2.5 text-right text-text-secondary">{totals.cac === null ? '—' : brl(totals.cac)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-3 text-[12px] text-text-muted">
            Atribuição mostra quem vendeu, não prova que a venda não aconteceria sem o parceiro.
          </p>
        </>
      )}
    </Panel>
  );
};

export default PartnerResultsPanel;
