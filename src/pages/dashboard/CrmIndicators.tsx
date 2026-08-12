import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3, ChevronDown, CreditCard, Heart, MapPin, PackageX, Percent,
  Repeat, ShieldAlert, Timer, TrendingDown, TrendingUp, Truck, Users, Wallet,
} from 'lucide-react';
import { formatCurrency } from '@/utils/format';
import { getCrmIndicators, type CrmIndicatorsData } from '@/services/orders.service';
import { getAccessToken } from '@/lib/api';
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

// ─── Chip de variação (crescimento MoM) ───────────────────────────────────────

const GrowthChip = ({ pct }: { pct: number | null }) => {
  if (pct === null) return <span className="text-[10px] text-text-secondary/35">—</span>;
  const up = pct >= 0;
  return (
    <span
      className={[
        'inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset',
        up ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25' : 'bg-rose-500/10 text-rose-300 ring-rose-500/25',
      ].join(' ')}
    >
      {up ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
      {up ? '+' : ''}{pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
    </span>
  );
};

// ─── Mini-stat (mesmo idioma visual do placar) ────────────────────────────────

const MiniStat = ({ icon, label, value, helper }: {
  icon: React.ReactNode;
  label: string;
  value: string;
  helper?: string;
}) => (
  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
    <div className="flex items-center gap-1.5">
      <span className="text-[#5a8ab0]">{icon}</span>
      <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">{label}</span>
    </div>
    <p className="mt-1.5 text-[15px] font-semibold leading-none tabular-nums text-white">{value}</p>
    {helper && <p className="mt-1 text-[10px] leading-snug text-text-secondary/50">{helper}</p>}
  </div>
);

// ─── Componente principal ─────────────────────────────────────────────────────

const CrmIndicators = () => {
  const [data, setData] = useState<CrmIndicatorsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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

  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      setData(await getCrmIndicators({ startDate, endDate }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar os indicadores.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (getAccessToken()) void load({ silent: true });
    }, 300000);
    return () => window.clearInterval(id);
  }, [load]);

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
      <section className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-4">
        <div className="animate-pulse space-y-3">
          <div className="h-3 w-44 rounded bg-white/[0.06]" />
          <div className="h-3 w-72 rounded bg-white/[0.04]" />
        </div>
      </section>
    );
  }

  if (error || !data) {
    return (
      <section className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-5">
        <p className="text-[13px] text-text-secondary/55">
          {error ?? 'Indicadores indisponíveis.'}{' '}
          <button type="button" onClick={() => void load()} className="font-medium text-[#7dd3fc] hover:underline">
            Tentar de novo
          </button>
        </p>
      </section>
    );
  }

  const { totals, crm, logistics, payments_quality: pay, geo, stock } = data;
  const monthly = [...data.monthly_series].reverse();
  const lastMonth = data.monthly_series[data.monthly_series.length - 1] ?? null;

  const sectionClass =
    'overflow-hidden rounded-xl border border-white/[0.07] bg-gradient-to-br from-violet-500/[0.04] via-white/[0.02] to-transparent';

  // ── Modo minimizado: uma linha com o essencial ──────────────────────────────
  if (collapsed) {
    return (
      <section className={sectionClass}>
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          title="Expandir indicadores"
          className="flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left transition hover:bg-white/[0.02]"
        >
          <span className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-violet-300/80" />
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-white/85">Indicadores</span>
          </span>

          <span className="text-[12px] tabular-nums text-[#c8daf0]">
            LTV <span className="font-semibold text-white">{crm.avg_ltv !== null ? formatCompactBRL(crm.avg_ltv) : '—'}</span>
          </span>
          <span className="text-[12px] tabular-nums text-[#c8daf0]">
            Margem <span className="font-semibold text-white">{formatPct(totals.gross_margin_pct)}</span>
          </span>
          <span className="text-[12px] tabular-nums text-[#c8daf0]">
            Recompra <span className="font-semibold text-white">{formatPct(crm.repurchase_rate_pct, 0)}</span>
          </span>
          <span className="hidden text-[12px] tabular-nums text-[#c8daf0] sm:inline">
            Entrega <span className="font-semibold text-white">{logistics.avg_delivery_days !== null ? `${logistics.avg_delivery_days.toLocaleString('pt-BR')}d` : '—'}</span>
          </span>
          {lastMonth && <GrowthChip pct={lastMonth.growth_pct} />}

          <span className="ml-auto flex items-center gap-1 text-[10px] text-text-secondary/45">
            <span className="hidden sm:inline">expandir</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>
      </section>
    );
  }

  return (
    <section className={`${sectionClass} p-5`}>
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-violet-300/80" />
          <h2 className="text-[13px] font-bold uppercase tracking-[0.12em] text-white/90">Indicadores</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-text-secondary/50 ring-1 ring-inset ring-white/[0.06] sm:inline">
            {periodLabel} · {totals.orders} vendas pagas
          </span>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Minimizar indicadores"
            className="flex h-6 w-6 items-center justify-center rounded-md text-text-secondary/50 transition hover:bg-white/[0.07] hover:text-white active:scale-95"
          >
            <ChevronDown className="h-3.5 w-3.5 rotate-180" />
          </button>
        </div>
      </div>

      {/* Filtro de período */}
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <div className="max-w-full overflow-x-auto overscroll-x-contain">
          <div className="flex w-max gap-0 rounded-lg border border-white/[0.07] bg-white/[0.02] p-0.5">
          {DATE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setDatePreset(preset.id)}
              className={`whitespace-nowrap rounded-[5px] px-2.5 py-[5px] text-[11px] font-medium transition ${
                datePreset === preset.id
                  ? 'bg-white/[0.09] text-white shadow-sm'
                  : 'text-text-secondary/55 hover:text-white/80'
              }`}
            >
              {preset.label}
            </button>
          ))}
          </div>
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
            <span className="text-[#2a4a68]">→</span>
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
      </div>

      {/* Financeiro + CRM + logística + pagamentos */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        <MiniStat
          icon={<Percent className="h-3.5 w-3.5" />}
          label="Margem bruta"
          value={formatPct(totals.gross_margin_pct)}
          helper={`${formatCompactBRL(totals.gross_margin_value)} · lucro bruto ÷ receita líquida · CMV ${formatCompactBRL(totals.cmv_total)} (custo atual)`}
        />
        <MiniStat
          icon={<Wallet className="h-3.5 w-3.5" />}
          label="Receita líquida"
          value={formatCompactBRL(totals.net_revenue)}
          helper={`produtos ${formatCompactBRL(totals.product_revenue)} − descontos ${formatCompactBRL(totals.discounts_total)} · sem impostos`}
        />
        <MiniStat
          icon={<Heart className="h-3.5 w-3.5" />}
          label="LTV médio"
          value={crm.avg_ltv !== null ? formatCompactBRL(crm.avg_ltv) : '—'}
          helper={`gasto acumulado · ${crm.clients_with_purchase} clientes`}
        />
        <MiniStat
          icon={<Repeat className="h-3.5 w-3.5" />}
          label="Taxa de recompra"
          value={formatPct(crm.repurchase_rate_pct)}
          helper={`${crm.repeat_clients} cliente${crm.repeat_clients !== 1 ? 's' : ''} compraram 2+ vezes`}
        />
        <MiniStat
          icon={<Users className="h-3.5 w-3.5" />}
          label="Freq. de compra"
          value={crm.purchase_frequency !== null ? `${crm.purchase_frequency.toLocaleString('pt-BR')}×` : '—'}
          helper="pedidos por cliente"
        />
        <MiniStat
          icon={<Timer className="h-3.5 w-3.5" />}
          label="Entre compras"
          value={crm.avg_days_between_purchases !== null ? `${crm.avg_days_between_purchases.toLocaleString('pt-BR')} dias` : '—'}
          helper="intervalo médio de recompra"
        />
        <MiniStat
          icon={<Truck className="h-3.5 w-3.5" />}
          label="Prazo de entrega"
          value={logistics.avg_delivery_days !== null ? `${logistics.avg_delivery_days.toLocaleString('pt-BR')} dias` : '—'}
          helper={`${logistics.delivered_orders} pedidos entregues`}
        />
        <MiniStat
          icon={<ShieldAlert className="h-3.5 w-3.5" />}
          label="Chargeback"
          value={formatPct(pay.chargeback_rate_pct, 2)}
          helper={`${pay.disputed} disputa${pay.disputed !== 1 ? 's' : ''} · ${pay.refunded} reembolso${pay.refunded !== 1 ? 's' : ''} em ${pay.total_transactions} transações`}
        />
      </div>

      {/* Mês a mês */}
      <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
          <CreditCard className="h-3.5 w-3.5 text-[#5a8ab0]" />
          Mês a mês
        </p>

        {/* Desktop: tabela */}
        <div className="mt-2.5 hidden md:block">
          <div className="grid grid-cols-[64px_1fr_88px_64px_76px_72px_96px_96px_80px] items-center gap-x-3 px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-text-secondary/30">
            <span>Mês</span>
            <span>Faturamento</span>
            <span className="text-right">Cresc.</span>
            <span className="text-right">Pedidos</span>
            <span className="text-right">Ticket</span>
            <span className="text-right">Margem</span>
            <span className="text-right">Novos</span>
            <span className="text-right">Recorrentes</span>
            <span className="text-right">Frete/pedido</span>
          </div>
          {monthly.map((m) => (
            <div
              key={m.month}
              className="grid grid-cols-[64px_1fr_88px_64px_76px_72px_96px_96px_80px] items-center gap-x-3 border-t border-white/[0.04] px-1 py-2 text-[12px] tabular-nums"
            >
              <span className="font-medium text-[#dce8f8]">{monthLabel(m.month)}</span>
              <span className="flex items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                  <span
                    className="block h-full rounded-full bg-gradient-to-r from-violet-500/70 to-violet-300/70"
                    style={{ width: `${(m.revenue / maxMonthRevenue) * 100}%` }}
                  />
                </span>
                <span className="w-[76px] shrink-0 text-right font-semibold text-white">{formatCompactBRL(m.revenue)}</span>
              </span>
              <span className="text-right"><GrowthChip pct={m.growth_pct} /></span>
              <span className="text-right text-[#c4d6ec]">{m.orders}</span>
              <span className="text-right text-[#c4d6ec]">{formatCompactBRL(m.avg_ticket)}</span>
              <span className="text-right text-amber-200/90" title={`Margem sobre venda: lucro bruto ÷ receita líquida · Lucro bruto ${formatCurrency(m.gross_margin_value)} · CMV ${formatCurrency(m.cmv)}`}>
                {formatPct(m.gross_margin_pct)}
              </span>
              <span className="text-right text-emerald-300/90">
                {m.new_clients} <span className="text-[10px] text-text-secondary/40">({formatCompactBRL(m.new_clients_revenue)})</span>
              </span>
              <span className="text-right text-sky-300/90">
                {m.returning_clients} <span className="text-[10px] text-text-secondary/40">({formatCompactBRL(m.returning_clients_revenue)})</span>
              </span>
              <span className="text-right text-[#c4d6ec]">{formatCurrency(m.shipping_per_order)}</span>
            </div>
          ))}
        </div>

        {/* Mobile: cards */}
        <div className="mt-2.5 space-y-2 md:hidden">
          {monthly.map((m) => (
            <div key={m.month} className="rounded-lg border border-white/[0.05] bg-white/[0.02] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[#dce8f8]">{monthLabel(m.month)}</span>
                <GrowthChip pct={m.growth_pct} />
              </div>
              <p className="mt-1 text-[16px] font-bold tabular-nums text-white">{formatCurrency(m.revenue)}</p>
              <p className="mt-0.5 text-[10px] tabular-nums text-text-secondary/50">
                {m.orders} pedidos · ticket {formatCompactBRL(m.avg_ticket)} · frete {formatCurrency(m.shipping_per_order)}/pedido
              </p>
              <p className="mt-0.5 text-[10px] tabular-nums text-amber-200/80">
                margem {formatPct(m.gross_margin_pct)} ({formatCompactBRL(m.gross_margin_value)}) · líquida {formatCompactBRL(m.net_revenue)}
              </p>
              <p className="mt-0.5 text-[10px] tabular-nums">
                <span className="text-emerald-300/90">{m.new_clients} novo{m.new_clients !== 1 ? 's' : ''} ({formatCompactBRL(m.new_clients_revenue)})</span>
                <span className="text-text-secondary/35"> · </span>
                <span className="text-sky-300/90">{m.returning_clients} recorrente{m.returning_clients !== 1 ? 's' : ''} ({formatCompactBRL(m.returning_clients_revenue)})</span>
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Geografia + estoque em risco */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 lg:grid-cols-3">
        {/* Por UF */}
        <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
            <MapPin className="h-3.5 w-3.5 text-[#5a8ab0]" />
            Vendas por estado
          </p>
          <div className="mt-2.5 space-y-2">
            {geo.by_state.slice(0, 6).map((s) => {
              const delivery = logistics.by_state.find((d) => d.uf === s.uf);
              return (
                <div key={s.uf} className="flex items-center gap-2.5 text-[12px] tabular-nums">
                  <span className="w-7 shrink-0 font-semibold text-[#dce8f8]">{s.uf}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                    <span
                      className="block h-full rounded-full bg-gradient-to-r from-sky-500/70 to-cyan-300/70"
                      style={{ width: `${(s.revenue / maxStateRevenue) * 100}%` }}
                    />
                  </span>
                  <span className="w-[70px] shrink-0 text-right font-semibold text-white">{formatCompactBRL(s.revenue)}</span>
                  <span className="w-[88px] shrink-0 text-right text-[10px] text-text-secondary/45">
                    {s.orders} ped. {delivery ? `· ${delivery.avg_delivery_days.toLocaleString('pt-BR')}d entrega` : ''}
                  </span>
                </div>
              );
            })}
            {geo.by_state.length === 0 && (
              <p className="text-[12px] text-text-secondary/40">Nenhuma venda registrada.</p>
            )}
          </div>
        </div>

        {/* Por cidade */}
        <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
            <MapPin className="h-3.5 w-3.5 text-[#5a8ab0]" />
            Top cidades
          </p>
          <div className="mt-2.5 space-y-2">
            {geo.by_city.slice(0, 6).map((c) => (
              <div key={`${c.city}-${c.uf}`} className="flex items-center justify-between gap-3 text-[12px]">
                <span className="min-w-0 truncate text-text-secondary/60">
                  {c.city} <span className="text-text-secondary/35">· {c.uf}</span>
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="font-semibold text-white">{formatCompactBRL(c.revenue)}</span>{' '}
                  <span className="text-[10px] text-text-secondary/40">({c.orders} ped.)</span>
                </span>
              </div>
            ))}
            {geo.by_city.length === 0 && (
              <p className="text-[12px] text-text-secondary/40">Nenhuma venda registrada.</p>
            )}
          </div>
        </div>

        {/* Estoque em risco */}
        <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
            <PackageX className="h-3.5 w-3.5 text-[#5a8ab0]" />
            Estoque em risco
          </p>
          <p className="mt-1 text-[10px] tabular-nums text-text-secondary/45">
            <span className="font-semibold text-rose-300/90">{stock.out_of_stock_selling}</span> zerados com venda recente
            {' · '}
            <span className="font-semibold text-amber-200/90">{stock.below_minimum}</span> abaixo do mínimo
          </p>
          <div className="mt-2.5 space-y-2">
            {stock.critical.slice(0, 6).map((item) => {
              const critical = item.coverage_days !== null && item.coverage_days <= 0;
              return (
                <div key={item.product_id} className="flex items-center justify-between gap-3 text-[12px]">
                  <span className="min-w-0">
                    <span className="block truncate text-text-secondary/60">{item.name}</span>
                    <span className="block text-[10px] tabular-nums text-text-secondary/40">
                      estoque {item.stock.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} · {item.units_30d.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} vendidos/30d
                    </span>
                  </span>
                  <span
                    className={[
                      'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ring-1 ring-inset',
                      critical
                        ? 'bg-rose-500/10 text-rose-300 ring-rose-500/25'
                        : 'bg-amber-500/10 text-amber-200 ring-amber-500/25',
                    ].join(' ')}
                  >
                    {item.coverage_days === null
                      ? '—'
                      : critical
                        ? 'esgotado'
                        : `${item.coverage_days.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} dias`}
                  </span>
                </div>
              );
            })}
            {stock.critical.length === 0 && (
              <p className="text-[12px] text-text-secondary/40">Nenhum item em risco.</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export default CrmIndicators;
