import { useMemo, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, ChevronDown } from 'lucide-react';
import { formatCurrency } from '@/utils/format';
import type { CrmIndicatorsData } from '@/services/orders.service';
import { errorMessage, useCrmIndicators } from './dashboardQueries';
import { DatePickerButton, toIsoDate, formatDateRange } from '@/components/ui/DateRangePicker';

const MONTH_PT = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

const monthLabel = (yyyyMm: string) => {
  const m = /^(\d{4})-(\d{2})$/.exec(yyyyMm);
  if (!m) return yyyyMm;
  return `${MONTH_PT[Number(m[2]) - 1] ?? yyyyMm}/${m[1].slice(2)}`;
};

const formatCompactBRL = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    notation: value >= 10000 ? 'compact' : 'standard',
    maximumFractionDigits: value >= 10000 ? 1 : 0,
  }).format(value);

const formatPct = (value: number | null, digits = 1) =>
  value === null ? '—' : `${value.toLocaleString('pt-BR', { maximumFractionDigits: digits })}%`;

// ─── Filtro de período ─────────────────────────────────────────────────────────

type DatePreset = 'today' | '7d' | '30d' | 'month' | 'last_month' | 'custom';

const DATE_PRESETS: { id: DatePreset; label: string; getRange: () => { start: Date; end: Date } }[] = [
  {
    id: 'today',
    label: 'Hoje',
    getRange: () => {
      const today = new Date();
      return { start: today, end: today };
    },
  },
  {
    id: '7d',
    label: '7 dias',
    getRange: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 6);
      return { start, end };
    },
  },
  {
    id: '30d',
    label: '30 dias',
    getRange: () => {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 29);
      return { start, end };
    },
  },
  {
    id: 'month',
    label: 'Este mês',
    getRange: () => {
      const now = new Date();
      return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now };
    },
  },
  {
    id: 'last_month',
    label: 'Mês passado',
    getRange: () => {
      const n = new Date();
      return {
        start: new Date(n.getFullYear(), n.getMonth() - 1, 1),
        end: new Date(n.getFullYear(), n.getMonth(), 0),
      };
    },
  },
  {
    id: 'custom',
    label: 'Período',
    getRange: () => {
      const now = new Date();
      return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now };
    },
  },
];

// ─── Variação mês a mês (texto colorido, sem chip) ────────────────────────────

const Growth = ({ pct }: { pct: number | null }) => {
  if (pct === null) return <span className="text-[13px] text-text-muted">—</span>;
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={clsx('inline-flex items-center gap-0.5 text-[13px] font-medium tabular-nums', up ? 'text-ok' : 'text-danger')}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {up ? '+' : ''}{pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
    </span>
  );
};

// ─── Indicador (número sem caixa) ─────────────────────────────────────────────

const MiniStat = ({ label, value, helper }: { label: string; value: string; helper?: string }) => (
  <div className="min-w-0 lg:border-l lg:border-line lg:pl-6 lg:[&:nth-child(4n+1)]:border-l-0 lg:[&:nth-child(4n+1)]:pl-0">
    <p className="truncate text-[13px] text-text-secondary">{label}</p>
    <p className="mt-1 truncate text-xl font-semibold tabular-nums text-text-primary">{value}</p>
    {helper && <p className="mt-0.5 text-[12.5px] leading-snug text-text-muted">{helper}</p>}
  </div>
);

const ListBlock = ({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) => (
  <div className="min-w-0">
    <div className="border-b border-line pb-2">
      <h3 className="text-[13px] font-medium text-text-primary">{title}</h3>
      {subtitle && <p className="mt-0.5 text-[12.5px] tabular-nums text-text-muted">{subtitle}</p>}
    </div>
    {children}
  </div>
);

const listRowCls = 'flex min-w-0 items-center gap-3 border-b border-line py-2.5 text-[13px] last:border-b-0';

// Mês a mês: tabela só em telas largas; abaixo disso, linhas empilhadas.
const MONTH_GRID =
  'xl:grid xl:grid-cols-[4rem_minmax(0,1fr)_5.5rem_4rem_5rem_4.5rem_6.5rem_6.5rem_5.5rem] xl:items-center xl:gap-x-4';

// ─── Componente principal ─────────────────────────────────────────────────────

const CrmIndicators = () => {
  // mesmo comportamento do placar: nasce minimizado
  const [collapsed, setCollapsed] = useState(true);

  // Mesmo padrão de "Pedidos do período": abre mostrando o mês atual.
  const [datePreset, setDatePreset] = useState<DatePreset>('month');
  const [customStart, setCustomStart] = useState(toIsoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [customEnd, setCustomEnd] = useState(toIsoDate(new Date()));

  const { startDate, endDate } = useMemo(() => {
    if (datePreset === 'custom') return { startDate: customStart, endDate: customEnd };
    const { start, end } = DATE_PRESETS.find((p) => p.id === datePreset)!.getRange();
    return { startDate: toIsoDate(start), endDate: toIsoDate(end) };
  }, [datePreset, customStart, customEnd]);

  const periodLabel = useMemo(() => {
    if (!startDate || !endDate) return 'histórico completo';
    if (startDate === endDate) {
      return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(startDate + 'T00:00:00'));
    }
    return formatDateRange(new Date(startDate + 'T00:00:00'), new Date(endDate + 'T00:00:00'));
  }, [startDate, endDate]);

  const { data: indicatorsData, isPending: loading, error: queryError, refetch } = useCrmIndicators(startDate, endDate);
  const data: CrmIndicatorsData | null = indicatorsData ?? null;
  const error = queryError && !data ? errorMessage(queryError, 'Falha ao carregar os indicadores.') : null;

  const maxMonthRevenue = useMemo(
    () => Math.max(...(data?.monthly_series.map((m) => m.revenue) ?? [0]), 1),
    [data]
  );

  const maxStateRevenue = useMemo(
    () => Math.max(...(data?.geo.by_state.map((s) => s.revenue) ?? [0]), 1),
    [data]
  );

  if (loading) {
    return (
      <section className="border-t border-line py-4" aria-busy="true" aria-label="Carregando indicadores">
        <div className="flex animate-pulse items-center gap-4">
          <div className="h-4 w-28 rounded bg-white/[0.06]" />
          <div className="h-4 w-56 rounded bg-white/[0.04]" />
        </div>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="border-t border-line py-4">
        <p className="text-sm text-text-secondary">
          {error ?? 'Indicadores indisponíveis.'}{' '}
          <button type="button" onClick={() => void refetch()} className="font-medium text-primary hover:underline">
            Tentar de novo
          </button>
        </p>
      </section>
    );
  }

  const { totals, crm, logistics, payments_quality: pay, geo, stock } = data;
  const monthly = [...data.monthly_series].reverse();
  const lastMonth = data.monthly_series[data.monthly_series.length - 1] ?? null;

  // ── Modo minimizado: uma linha com o essencial ──────────────────────────────
  if (collapsed) {
    return (
      <section className="border-t border-line">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Expandir indicadores"
          aria-expanded={false}
          className="group flex min-h-[56px] w-full items-center gap-3 py-3 text-left"
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-[15px] font-semibold text-text-primary">Indicadores</span>
            <span className="text-[13px] tabular-nums text-text-secondary">
              LTV <span className="font-medium text-text-primary">{crm.avg_ltv !== null ? formatCompactBRL(crm.avg_ltv) : '—'}</span>
            </span>
            <span className="text-[13px] tabular-nums text-text-secondary">
              Margem <span className="font-medium text-text-primary">{formatPct(totals.gross_margin_pct)}</span>
            </span>
            <span className="text-[13px] tabular-nums text-text-secondary">
              Recompra <span className="font-medium text-text-primary">{formatPct(crm.repurchase_rate_pct, 0)}</span>
            </span>
            <span className="hidden text-[13px] tabular-nums text-text-secondary sm:inline">
              Entrega <span className="font-medium text-text-primary">{logistics.avg_delivery_days !== null ? `${logistics.avg_delivery_days.toLocaleString('pt-BR')} dias` : '—'}</span>
            </span>
            {lastMonth && <Growth pct={lastMonth.growth_pct} />}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-hover:text-text-primary" aria-hidden="true" />
        </button>
      </section>
    );
  }

  return (
    <section className="border-t border-line pb-8">
      {/* Cabeçalho */}
      <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title="Minimizar indicadores"
          aria-expanded
          className="group flex min-w-0 items-center gap-2 py-1 text-left"
        >
          <h2 className="truncate text-[15px] font-semibold text-text-primary">Indicadores</h2>
          <ChevronDown className="h-4 w-4 shrink-0 rotate-180 text-text-secondary transition-colors group-hover:text-text-primary" aria-hidden="true" />
        </button>
        <span className="hidden text-[13px] tabular-nums text-text-muted sm:inline">
          {periodLabel} · {totals.orders} vendas pagas
        </span>
      </div>

      <div className="space-y-8">
        {/* Filtro de período */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="-mx-4 flex min-w-0 items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden" role="radiogroup" aria-label="Período dos indicadores">
            {DATE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={datePreset === preset.id}
                onClick={() => setDatePreset(preset.id)}
                className={clsx(
                  'h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors',
                  datePreset === preset.id
                    ? 'bg-white/[0.08] font-medium text-text-primary'
                    : 'text-text-secondary hover:text-text-primary'
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {datePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <DatePickerButton
                label="De"
                value={customStart}
                max={customEnd}
                rangeStart={customStart}
                rangeEnd={customEnd}
                onChange={setCustomStart}
              />
              <span className="text-text-muted" aria-hidden="true">→</span>
              <DatePickerButton
                label="Até"
                value={customEnd}
                min={customStart}
                max={toIsoDate(new Date())}
                rangeStart={customStart}
                rangeEnd={customEnd}
                onChange={setCustomEnd}
              />
            </div>
          )}
          <span className="text-[13px] tabular-nums text-text-muted sm:hidden">
            {periodLabel} · {totals.orders} vendas pagas
          </span>
        </div>

        {/* Financeiro + CRM + logística + pagamentos */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-3 lg:grid-cols-4">
          <MiniStat
            label="Margem bruta"
            value={formatPct(totals.gross_margin_pct)}
            helper={`${formatCompactBRL(totals.gross_margin_value)} · lucro bruto ÷ receita líquida · CMV ${formatCompactBRL(totals.cmv_total)} (custo atual)`}
          />
          <MiniStat
            label="Receita líquida"
            value={formatCompactBRL(totals.net_revenue)}
            helper={`Produtos ${formatCompactBRL(totals.product_revenue)} − descontos ${formatCompactBRL(totals.discounts_total)} · sem impostos`}
          />
          <MiniStat
            label="LTV médio"
            value={crm.avg_ltv !== null ? formatCompactBRL(crm.avg_ltv) : '—'}
            helper={`Gasto acumulado · ${crm.clients_with_purchase} clientes`}
          />
          <MiniStat
            label="Taxa de recompra"
            value={formatPct(crm.repurchase_rate_pct)}
            helper={`${crm.repeat_clients} cliente${crm.repeat_clients !== 1 ? 's' : ''} compraram 2+ vezes`}
          />
          <MiniStat
            label="Frequência de compra"
            value={crm.purchase_frequency !== null ? `${crm.purchase_frequency.toLocaleString('pt-BR')}×` : '—'}
            helper="Pedidos por cliente"
          />
          <MiniStat
            label="Entre compras"
            value={crm.avg_days_between_purchases !== null ? `${crm.avg_days_between_purchases.toLocaleString('pt-BR')} dias` : '—'}
            helper="Intervalo médio de recompra"
          />
          <MiniStat
            label="Prazo de entrega"
            value={logistics.avg_delivery_days !== null ? `${logistics.avg_delivery_days.toLocaleString('pt-BR')} dias` : '—'}
            helper={`${logistics.delivered_orders} pedidos entregues`}
          />
          <MiniStat
            label="Chargeback"
            value={formatPct(pay.chargeback_rate_pct, 2)}
            helper={`${pay.disputed} disputa${pay.disputed !== 1 ? 's' : ''} · ${pay.refunded} reembolso${pay.refunded !== 1 ? 's' : ''} em ${pay.total_transactions} transações`}
          />
        </div>

        {/* Mês a mês */}
        <div className="min-w-0">
          <h3 className="pb-2 text-[13px] font-medium text-text-primary">Mês a mês</h3>

          <div className={clsx('hidden border-b border-line pb-2.5 text-[12.5px] text-text-secondary', MONTH_GRID)} role="presentation">
            <span>Mês</span>
            <span>Faturamento</span>
            <span className="text-right">Crescimento</span>
            <span className="text-right">Pedidos</span>
            <span className="text-right">Ticket</span>
            <span className="text-right">Margem</span>
            <span className="text-right">Novos</span>
            <span className="text-right">Recorrentes</span>
            <span className="text-right">Frete/pedido</span>
          </div>

          <ul className="border-t border-line xl:border-t-0">
            {monthly.map((m) => (
              <li key={m.month} className={clsx('border-b border-line py-3 text-[13px] tabular-nums last:border-b-0 xl:py-2.5', MONTH_GRID)}>
                {/* Desktop largo */}
                <div className="hidden xl:contents">
                  <span className="font-medium text-text-primary">{monthLabel(m.month)}</span>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${(m.revenue / maxMonthRevenue) * 100}%` }}
                      />
                    </span>
                    <span className="w-[76px] shrink-0 text-right font-medium text-text-primary">{formatCompactBRL(m.revenue)}</span>
                  </span>
                  <span className="text-right"><Growth pct={m.growth_pct} /></span>
                  <span className="text-right text-text-secondary">{m.orders}</span>
                  <span className="text-right text-text-secondary">{formatCompactBRL(m.avg_ticket)}</span>
                  <span className="text-right text-text-secondary" title={`Margem sobre venda: lucro bruto ÷ receita líquida · Lucro bruto ${formatCurrency(m.gross_margin_value)} · CMV ${formatCurrency(m.cmv)}`}>
                    {formatPct(m.gross_margin_pct)}
                  </span>
                  <span className="text-right text-text-secondary">
                    {m.new_clients} <span className="text-[12px] text-text-muted">({formatCompactBRL(m.new_clients_revenue)})</span>
                  </span>
                  <span className="text-right text-text-secondary">
                    {m.returning_clients} <span className="text-[12px] text-text-muted">({formatCompactBRL(m.returning_clients_revenue)})</span>
                  </span>
                  <span className="text-right text-text-secondary">{formatCurrency(m.shipping_per_order)}</span>
                </div>

                {/* Celular e telas médias */}
                <div className="xl:hidden">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[15px] font-medium text-text-primary">{monthLabel(m.month)}</span>
                    <span className="flex items-baseline gap-3">
                      <Growth pct={m.growth_pct} />
                      <span className="text-[15px] font-semibold text-text-primary">{formatCurrency(m.revenue)}</span>
                    </span>
                  </div>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <span className="block h-full rounded-full bg-primary" style={{ width: `${(m.revenue / maxMonthRevenue) * 100}%` }} />
                  </div>
                  <p className="mt-2 text-[12.5px] text-text-secondary">
                    {m.orders} pedidos · ticket {formatCompactBRL(m.avg_ticket)} · frete {formatCurrency(m.shipping_per_order)}/pedido
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-text-secondary">
                    Margem {formatPct(m.gross_margin_pct)} ({formatCompactBRL(m.gross_margin_value)}) · líquida {formatCompactBRL(m.net_revenue)}
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-text-muted">
                    {m.new_clients} novo{m.new_clients !== 1 ? 's' : ''} ({formatCompactBRL(m.new_clients_revenue)})
                    {' · '}
                    {m.returning_clients} recorrente{m.returning_clients !== 1 ? 's' : ''} ({formatCompactBRL(m.returning_clients_revenue)})
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Geografia + estoque em risco */}
        <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-3">
          <ListBlock title="Vendas por estado">
            <div>
              {geo.by_state.slice(0, 6).map((s) => {
                const delivery = logistics.by_state.find((d) => d.uf === s.uf);
                return (
                  <div key={s.uf} className={clsx(listRowCls, 'tabular-nums')}>
                    <span className="w-7 shrink-0 font-medium text-text-primary">{s.uf}</span>
                    <span className="h-1 min-w-[2rem] flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                      <span
                        className="block h-full rounded-full bg-primary/70"
                        style={{ width: `${(s.revenue / maxStateRevenue) * 100}%` }}
                      />
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-medium text-text-primary">{formatCompactBRL(s.revenue)}</span>
                      <span className="block text-[12px] text-text-muted">
                        {s.orders} ped.{delivery ? ` · ${delivery.avg_delivery_days.toLocaleString('pt-BR')} dias` : ''}
                      </span>
                    </span>
                  </div>
                );
              })}
              {geo.by_state.length === 0 && (
                <p className="py-3 text-[13px] text-text-secondary">Nenhuma venda registrada.</p>
              )}
            </div>
          </ListBlock>

          <ListBlock title="Top cidades">
            <div>
              {geo.by_city.slice(0, 6).map((c) => (
                <div key={`${c.city}-${c.uf}`} className={listRowCls}>
                  <span className="min-w-0 flex-1 truncate text-text-secondary">
                    {c.city} <span className="text-text-muted">· {c.uf}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    <span className="font-medium text-text-primary">{formatCompactBRL(c.revenue)}</span>{' '}
                    <span className="text-[12px] text-text-muted">({c.orders} ped.)</span>
                  </span>
                </div>
              ))}
              {geo.by_city.length === 0 && (
                <p className="py-3 text-[13px] text-text-secondary">Nenhuma venda registrada.</p>
              )}
            </div>
          </ListBlock>

          <ListBlock
            title="Estoque em risco"
            subtitle={
              <>
                <span className="text-danger">{stock.out_of_stock_selling}</span> zerados com venda recente
                {' · '}
                <span className="text-warn">{stock.below_minimum}</span> abaixo do mínimo
              </>
            }
          >
            <div>
              {stock.critical.slice(0, 6).map((item) => {
                const critical = item.coverage_days !== null && item.coverage_days <= 0;
                return (
                  <div key={item.product_id} className={listRowCls}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-text-primary">{item.name}</span>
                      <span className="block text-[12px] tabular-nums text-text-muted">
                        Estoque {item.stock.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} · {item.units_30d.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} vendidos/30d
                      </span>
                    </span>
                    <span
                      className={clsx(
                        'inline-flex shrink-0 items-center gap-1.5 text-[13px] tabular-nums',
                        item.coverage_days === null ? 'text-text-muted' : critical ? 'text-danger' : 'text-warn'
                      )}
                    >
                      {item.coverage_days !== null && (
                        <span className={clsx('h-1.5 w-1.5 rounded-full', critical ? 'bg-danger' : 'bg-warn')} aria-hidden="true" />
                      )}
                      {item.coverage_days === null
                        ? '—'
                        : critical
                          ? 'Esgotado'
                          : `${item.coverage_days.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} dias`}
                    </span>
                  </div>
                );
              })}
              {stock.critical.length === 0 && (
                <p className="py-3 text-[13px] text-text-secondary">Nenhum item em risco.</p>
              )}
            </div>
          </ListBlock>
        </div>
      </div>
    </section>
  );
};

export default CrmIndicators;
