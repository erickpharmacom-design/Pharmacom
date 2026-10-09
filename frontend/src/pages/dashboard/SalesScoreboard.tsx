import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, Check, ChevronDown, Flame, Settings2 } from 'lucide-react';
import { formatCurrency } from '@/utils/format';
import type { SalesScoreboardData } from '@/services/orders.service';
import { errorMessage, useSalesScoreboard } from './dashboardQueries';

const MONTH_PT = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

const monthLabel = (yyyyMm: string) => {
  const m = /^(\d{4})-(\d{2})$/.exec(yyyyMm);
  if (!m) return yyyyMm;
  return MONTH_PT[Number(m[2]) - 1] ?? yyyyMm;
};

const formatCompactBRL = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    notation: value >= 10000 ? 'compact' : 'standard',
    maximumFractionDigits: value >= 10000 ? 1 : 0,
  }).format(value);

const formatDayMonth = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(
    new Date(iso.slice(0, 10) + 'T00:00:00')
  );

// ─── Preferências (seções visíveis + minimizado) ──────────────────────────────

type SectionKey = 'goal' | 'chart' | 'stats' | 'payments' | 'records' | 'topProducts' | 'topClients';

const SECTION_META: { key: SectionKey; label: string; hint: string }[] = [
  { key: 'goal', label: 'Barra da meta', hint: 'Progresso vs mês passado' },
  { key: 'chart', label: 'Corrida acumulada', hint: 'Gráfico mês a mês' },
  { key: 'stats', label: 'Indicadores rápidos', hint: 'Projeção, ticket, clientes...' },
  { key: 'payments', label: 'Pagamentos e extras', hint: 'PIX vs cartão, frete, seguro' },
  { key: 'records', label: 'Recordes', hint: 'Melhores marcas históricas' },
  { key: 'topProducts', label: 'Top produtos', hint: 'Campeões do mês' },
  { key: 'topClients', label: 'Top clientes', hint: 'Quem mais comprou' },
];

type SectionsState = Record<SectionKey, boolean>;

const PREFS_KEY = 'pharmacom:scoreboard-prefs:v1';

const DEFAULT_SECTIONS: SectionsState = {
  goal: true,
  chart: true,
  stats: true,
  payments: true,
  records: true,
  topProducts: true,
  topClients: true,
};

const loadSections = (): SectionsState => {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_SECTIONS;
    const parsed = JSON.parse(raw) as { sections?: Partial<SectionsState> };
    return { ...DEFAULT_SECTIONS, ...(parsed.sections ?? {}) };
  } catch {
    return DEFAULT_SECTIONS;
  }
};

// ─── Detecção de mobile (pra escalar o gráfico) ───────────────────────────────

const useIsMobile = () => {
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 639px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = (e: MediaQueryListEvent) => setMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return mobile;
};

// ─── Count-up animado ─────────────────────────────────────────────────────────

const useCountUp = (target: number, durationMs = 900) => {
  const [value, setValue] = useState(0);
  const prevTarget = useRef(0);

  useEffect(() => {
    const from = prevTarget.current;
    prevTarget.current = target;
    if (from === target) { setValue(target); return; }

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min((now - start) / durationMs, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(from + (target - from) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);

  return value;
};

// ─── Gráfico de corrida (acumulado atual vs anterior) ─────────────────────────

const RaceChart = ({ data, goal }: { data: SalesScoreboardData; goal: number }) => {
  const isMobile = useIsMobile();
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  // no mobile o viewBox é menor pra fonte/traço renderizarem em ~1:1
  const W = isMobile ? 340 : 640;
  const H = isMobile ? 150 : 110;
  const PAD_L = 8;
  const PAD_R = 8;
  const PAD_T = 10;
  const PAD_B = 18;

  const cur = data.daily_series.current;
  const prev = data.daily_series.previous;
  const maxDays = Math.max(data.reference.days_in_month, prev.length, 1);
  const curTotal = cur.length ? cur[cur.length - 1].cumulative_revenue : 0;
  const prevTotal = prev.length ? prev[prev.length - 1].cumulative_revenue : 0;
  const finish = goal > 0 ? goal : prevTotal;
  const maxY = Math.max(curTotal, prevTotal, finish, 1);

  const x = (day: number) => PAD_L + ((day - 1) / Math.max(maxDays - 1, 1)) * (W - PAD_L - PAD_R);
  const y = (v: number) => H - PAD_B - (v / maxY) * (H - PAD_T - PAD_B);

  const toPoints = (series: typeof cur) => series.map((p) => `${x(p.day).toFixed(1)},${y(p.cumulative_revenue).toFixed(1)}`).join(' ');

  const curPoints = toPoints(cur);
  const prevPoints = toPoints(prev);
  const last = cur.length ? cur[cur.length - 1] : null;

  const hoveredPoint = hoveredDay !== null
    ? cur.find((point) => point.day === hoveredDay) ?? null
    : null;
  const hoveredPrevPoint = hoveredDay !== null
    ? prev.find((point) => point.day === hoveredDay) ?? null
    : null;
  const hoveredPrevRevenue = hoveredPrevPoint?.cumulative_revenue ?? 0;
  const hoveredDelta = hoveredPoint ? hoveredPoint.cumulative_revenue - hoveredPrevRevenue : 0;

  const tooltipWidth = isMobile ? 164 : 188;
  const tooltipHeight = 60;
  const tooltipAnchorX = hoveredPoint ? x(hoveredPoint.day) : 0;
  const tooltipAnchorY = hoveredPoint ? y(hoveredPoint.cumulative_revenue) : 0;
  const tooltipX = Math.min(
    Math.max(tooltipAnchorX - tooltipWidth / 2, PAD_L),
    W - PAD_R - tooltipWidth
  );
  const preferredTooltipY = tooltipAnchorY - tooltipHeight - 12 < PAD_T
    ? tooltipAnchorY + 12
    : tooltipAnchorY - tooltipHeight - 12;
  const tooltipY = preferredTooltipY;

  const areaPath = cur.length
    ? `M ${x(cur[0].day)},${y(cur[0].cumulative_revenue)} ` +
      cur.slice(1).map((p) => `L ${x(p.day)},${y(p.cumulative_revenue)}`).join(' ') +
      ` L ${x(cur[cur.length - 1].day)},${H - PAD_B} L ${x(cur[0].day)},${H - PAD_B} Z`
    : '';

  const dayTicks = (isMobile ? [1, 10, 20, maxDays] : [1, 5, 10, 15, 20, 25, maxDays])
    .filter((d, i, a) => d <= maxDays && a.indexOf(d) === i);

  return (
    <div className={hoveredPoint ? 'relative z-30' : 'relative'}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12.5px]">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5 text-text-primary">
            <span className="h-[2px] w-4 rounded-full bg-primary" aria-hidden="true" />
            {monthLabel(data.reference.current_month)}
          </span>
          <span className="flex items-center gap-1.5 text-text-secondary">
            <span className="w-4 border-t border-dashed border-text-secondary" aria-hidden="true" />
            {monthLabel(data.reference.previous_month)}
          </span>
        </div>
        <span className="flex items-center gap-1.5 tabular-nums text-text-muted">
          <span className="w-4 border-t border-dotted border-warn/70" aria-hidden="true" />
          Linha de chegada: {formatCompactBRL(finish)}
        </span>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="relative z-30 w-full overflow-visible" role="img" aria-label="Faturamento acumulado: mês atual vs mês anterior">
        {/* linha de base */}
        <line x1={PAD_L} x2={W - PAD_R} y1={H - PAD_B} y2={H - PAD_B} className="stroke-line" strokeWidth="1" />

        {/* linha de chegada (meta do mês) */}
        {finish > 0 && (
          <line x1={PAD_L} x2={W - PAD_R} y1={y(finish)} y2={y(finish)} className="stroke-warn" strokeOpacity="0.5" strokeWidth="1" strokeDasharray="2 4" />
        )}

        {/* mês anterior */}
        {prev.length > 1 && (
          <polyline points={prevPoints} fill="none" className="stroke-text-secondary" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="4 4" strokeLinejoin="round" strokeLinecap="round" />
        )}

        {/* mês atual */}
        {areaPath && <path d={areaPath} className="fill-primary" fillOpacity="0.08" />}
        {cur.length > 1 && (
          <polyline points={curPoints} fill="none" className="stroke-primary" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        )}

        {/* ponto de "você está aqui" */}
        {last && (
          <circle cx={x(last.day)} cy={y(last.cumulative_revenue)} r="3.5" className="fill-primary stroke-background" strokeWidth="1.5" />
        )}

        {/* hotspots para hover sem poluir o gráfico */}
        {cur.map((point) => (
          <g
            key={point.day}
            onMouseEnter={() => setHoveredDay(point.day)}
            onMouseLeave={() => setHoveredDay((current) => (current === point.day ? null : current))}
          >
            <circle
              cx={x(point.day)}
              cy={y(point.cumulative_revenue)}
              r="9"
              fill="transparent"
              className="cursor-pointer"
            />
            {hoveredDay === point.day && (
              <>
                <line x1={x(point.day)} x2={x(point.day)} y1={PAD_T} y2={H - PAD_B} className="stroke-line" strokeWidth="1" />
                <circle
                  cx={x(point.day)}
                  cy={y(point.cumulative_revenue)}
                  r="4"
                  className="fill-primary stroke-background"
                  strokeWidth="1.5"
                />
              </>
            )}
          </g>
        ))}

        {/* tooltip comparativo no hover */}
        {hoveredPoint && (
          <g pointerEvents="none">
            <rect
              x={tooltipX}
              y={tooltipY}
              width={tooltipWidth}
              height={tooltipHeight}
              rx="8"
              className="fill-surface-raised"
              stroke="rgba(255,255,255,0.06)"
            />
            <text x={tooltipX + 10} y={tooltipY + 15} fontSize="9.5" className="fill-text-secondary">
              Dia {hoveredPoint.day}
            </text>
            <text x={tooltipX + 10} y={tooltipY + 29} fontSize="10" className="fill-primary">
              {monthLabel(data.reference.current_month)}: {formatCompactBRL(hoveredPoint.cumulative_revenue)}
            </text>
            <text x={tooltipX + 10} y={tooltipY + 42} fontSize="10" className="fill-text-primary">
              {monthLabel(data.reference.previous_month)}: {formatCompactBRL(hoveredPrevRevenue)}
            </text>
            <text
              x={tooltipX + 10}
              y={tooltipY + 55}
              fontSize="10"
              className={hoveredDelta >= 0 ? 'fill-ok' : 'fill-danger'}
            >
              Diferença: {hoveredDelta >= 0 ? '+' : '-'}{formatCompactBRL(Math.abs(hoveredDelta))}
            </text>
          </g>
        )}

        {/* eixo de dias */}
        {dayTicks.map((d) => (
          <text key={d} x={x(d)} y={H - 4} textAnchor="middle" fontSize="9" className="fill-text-muted">
            {d}
          </text>
        ))}
      </svg>
    </div>
  );
};

// ─── Barra de progresso da meta ───────────────────────────────────────────────

const GoalBar = ({ pct, beaten }: { pct: number; beaten: boolean }) => {
  const clamped = Math.min(pct, 100);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => setWidth(clamped), 80);
    return () => window.clearTimeout(id);
  }, [clamped]);

  return (
    <div className="relative h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
      <div
        className={clsx('h-full rounded-full transition-[width] duration-1000 ease-out', beaten ? 'bg-ok' : 'bg-primary')}
        style={{ width: `${width}%` }}
      />
      {/* marcos de 25/50/75% */}
      {[25, 50, 75].map((m) => (
        <span key={m} className="absolute top-0 h-full w-px bg-background" style={{ left: `${m}%` }} />
      ))}
    </div>
  );
};

// ─── Variação (texto colorido, sem chip) ──────────────────────────────────────

const Delta = ({ pct, label }: { pct: number | null; label?: string }) => {
  if (pct === null) {
    return <span className="text-[13px] text-text-muted">Sem base de comparação</span>;
  }
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1 text-[13px] tabular-nums">
      <span className={clsx('inline-flex items-center gap-0.5 font-medium', up ? 'text-ok' : 'text-danger')}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {up ? '+' : ''}{pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
      </span>
      {label && <span className="text-text-secondary">{label}</span>}
    </span>
  );
};

// ─── Indicador (número sem caixa) ─────────────────────────────────────────────

const MiniStat = ({ label, value, helper, tone = 'default' }: {
  label: string;
  value: string;
  helper?: string;
  tone?: 'default' | 'good';
}) => (
  <div className="min-w-0 lg:border-l lg:border-line lg:pl-5 lg:first:border-l-0 lg:first:pl-0">
    <p className="truncate text-[13px] text-text-secondary">{label}</p>
    <p className={clsx('mt-1 truncate text-xl font-semibold tabular-nums', tone === 'good' ? 'text-ok' : 'text-text-primary')}>
      {value}
    </p>
    {helper && <p className="mt-0.5 text-[12.5px] leading-snug text-text-muted">{helper}</p>}
  </div>
);

// ─── Lista aberta (recordes, top produtos, top clientes) ──────────────────────

const ListBlock = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="min-w-0">
    <h3 className="border-b border-line pb-2 text-[13px] font-medium text-text-primary">{title}</h3>
    {children}
  </div>
);

const listRowCls = 'flex min-w-0 items-center gap-3 border-b border-line py-2.5 last:border-b-0';

// ─── Popover de personalização ────────────────────────────────────────────────

const SettingsPopover = ({ sections, onToggle }: {
  sections: Record<SectionKey, boolean>;
  onToggle: (key: SectionKey) => void;
}) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Personalizar placar"
        aria-label="Personalizar placar"
        aria-expanded={open}
        className={clsx(
          'flex h-9 w-9 items-center justify-center rounded-lg transition-colors',
          open ? 'bg-white/[0.06] text-text-primary' : 'text-text-secondary hover:bg-white/[0.06] hover:text-text-primary'
        )}
      >
        <Settings2 className="h-4 w-4" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-50 w-64 rounded-xl bg-surface-raised p-1 shadow-elevated ring-1 ring-white/[0.06]">
            <p className="px-2.5 pb-1 pt-2 text-[12.5px] text-text-secondary">Mostrar no placar</p>
            {SECTION_META.map(({ key, label, hint }) => {
              const on = sections[key];
              return (
                <button
                  key={key}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => onToggle(key)}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-white/[0.07]"
                >
                  <span
                    className={clsx(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded transition-colors',
                      on ? 'bg-primary text-background' : 'ring-1 ring-inset ring-white/20'
                    )}
                  >
                    {on && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm leading-tight text-text-primary">{label}</span>
                    <span className="block truncate text-[12px] leading-tight text-text-muted">{hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

// ─── Componente principal ─────────────────────────────────────────────────────

const SalesScoreboard = () => {
  const { data: scoreboardData, isPending: loading, error: queryError, refetch } = useSalesScoreboard();
  const data: SalesScoreboardData | null = scoreboardData ?? null;
  const error = queryError && !data ? errorMessage(queryError, 'Falha ao carregar o placar.') : null;
  // sempre nasce minimizado; expandir vale só pra sessão atual
  const [collapsed, setCollapsed] = useState(true);
  const [sections, setSections] = useState<SectionsState>(loadSections);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify({ sections }));
    } catch {
      // storage cheio/bloqueado: só perde a persistência
    }
  }, [sections]);

  const toggleSection = useCallback((key: SectionKey) => {
    setSections((s) => ({ ...s, [key]: !s[key] }));
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => !c);
  }, []);

  const animatedRevenue = useCountUp(data?.current_month.revenue ?? 0);

  const derived = useMemo(() => {
    if (!data) return null;
    const revenue = data.current_month.revenue;
    const runRate = data.projection.run_rate_revenue;
    const hasGoal = data.monthly_goal.revenue_goal > 0;

    const goal = hasGoal ? data.monthly_goal.revenue_goal : 0;
    const beaten = hasGoal && data.monthly_goal.goal_beaten;
    const pct = hasGoal ? (data.monthly_goal.progress_revenue_pct ?? 0) : 0;
    const gap = hasGoal ? data.monthly_goal.gap_to_goal : 0;
    const willBeat = hasGoal && runRate > goal;
    const dailyNeeded = hasGoal ? data.monthly_goal.daily_pace_needed_to_goal : 0;

    const soldDays = data.daily_series.current.filter((d) => d.revenue > 0);
    const bestDayThisMonth = soldDays.length
      ? soldDays.reduce((a, b) => (b.revenue > a.revenue ? b : a))
      : null;

    const pix = data.current_month.pix_revenue;
    const card = data.current_month.card_revenue;
    const cash = data.current_month.cash_revenue;
    const payTotal = pix + card + cash;
    const pixPct = payTotal > 0 ? (pix / payTotal) * 100 : 0;
    const cardPct = payTotal > 0 ? (card / payTotal) * 100 : 0;
    const cashPct = payTotal > 0 ? (cash / payTotal) * 100 : 0;

    return { hasGoal, beaten, pct, gap, runRate, willBeat, goal, dailyNeeded, bestDayThisMonth, pix, card, cash, payTotal, pixPct, cardPct, cashPct };
  }, [data]);

  if (loading) {
    return (
      <section className="border-t border-line py-4" aria-busy="true" aria-label="Carregando placar">
        <div className="flex animate-pulse items-center gap-4">
          <div className="h-4 w-36 rounded bg-white/[0.06]" />
          <div className="h-4 w-48 rounded bg-white/[0.04]" />
        </div>
      </section>
    );
  }

  if (error || !data || !derived) {
    return (
      <section className="border-t border-line py-4">
        <p className="text-sm text-text-secondary">
          {error ?? 'Placar indisponível.'}{' '}
          <button type="button" onClick={() => void refetch()} className="font-medium text-primary hover:underline">
            Tentar de novo
          </button>
        </p>
      </section>
    );
  }

  const curLabel = monthLabel(data.reference.current_month);
  const prevLabel = monthLabel(data.reference.previous_month);
  const { hasGoal, beaten, pct, gap, runRate, willBeat, goal, dailyNeeded, bestDayThisMonth, pix, card, cash, payTotal, pixPct, cardPct, cashPct } = derived;
  const pctLabel = (value: number, digits = 0) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: digits })}%`;

  // ── Modo minimizado: uma linha com o essencial ──────────────────────────────
  if (collapsed) {
    return (
      <section className="border-t border-line">
        <button
          type="button"
          onClick={toggleCollapsed}
          title="Expandir placar"
          aria-expanded={false}
          className="group flex min-h-[56px] w-full items-center gap-3 py-3 text-left"
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-[15px] font-semibold text-text-primary">Placar de {curLabel.toLowerCase()}</span>
            <span className="text-[15px] font-medium tabular-nums text-text-primary">
              {goal > 0
                ? <>{formatCurrency(data.current_month.revenue)} <span className="font-normal text-text-muted">/ {formatCurrency(goal)}</span></>
                : formatCurrency(data.current_month.revenue)}
            </span>
            <Delta pct={data.comparison.same_day_revenue_change_pct} />
            {goal > 0 && (
              <span className={clsx('text-[13px] tabular-nums', beaten ? 'text-ok' : 'text-text-secondary')}>
                {beaten ? 'Meta batida' : `${pctLabel(pct)} da meta`}
              </span>
            )}
            {data.streak_days > 1 && (
              <span className="inline-flex items-center gap-1 text-[13px] tabular-nums text-text-secondary">
                <Flame className="h-3.5 w-3.5 text-warn" aria-hidden="true" />
                {data.streak_days} dias seguidos
              </span>
            )}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-hover:text-text-primary" aria-hidden="true" />
        </button>

        {/* barra fininha de progresso mesmo minimizado */}
        {goal > 0 && (
          <div className="-mt-1 mb-3 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className={clsx('h-full rounded-full transition-[width] duration-700', beaten ? 'bg-ok' : 'bg-primary')}
              style={{ width: `${Math.min(pct, 100)}%` }}
            />
          </div>
        )}
      </section>
    );
  }

  const bottomCards = [sections.records, sections.topProducts, sections.topClients].filter(Boolean).length;
  const bottomGridClass =
    bottomCards >= 3 ? 'grid-cols-1 lg:grid-cols-3' : bottomCards === 2 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1';

  return (
    <section className="border-t border-line pb-8">
      {/* Cabeçalho */}
      <div className="flex min-h-[56px] items-center justify-between gap-3 py-2">
        <button
          type="button"
          onClick={toggleCollapsed}
          title="Minimizar placar"
          aria-expanded
          className="group flex min-w-0 items-center gap-2 py-1 text-left"
        >
          <h2 className="truncate text-[15px] font-semibold text-text-primary">
            {curLabel} <span className="font-normal text-text-secondary">vs</span> {prevLabel.toLowerCase()}
          </h2>
          <ChevronDown className="h-4 w-4 shrink-0 rotate-180 text-text-secondary transition-colors group-hover:text-text-primary" aria-hidden="true" />
        </button>
        <div className="flex shrink-0 items-center gap-3">
          {data.streak_days > 1 && (
            <span className="inline-flex items-center gap-1 text-[13px] tabular-nums text-text-secondary">
              <Flame className="h-3.5 w-3.5 text-warn" aria-hidden="true" />
              <span className="hidden sm:inline">{data.streak_days} dias seguidos vendendo</span>
              <span className="sm:hidden">{data.streak_days} dias</span>
            </span>
          )}
          <span className="hidden text-[13px] tabular-nums text-text-muted sm:inline">
            Dia {data.reference.day_of_month} de {data.reference.days_in_month}
          </span>
          <SettingsPopover sections={sections} onToggle={toggleSection} />
        </div>
      </div>

      <div className="space-y-8 pt-2">
        {/* Faturamento + comparação justa */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <p className="text-[13px] text-text-secondary">Faturamento de {curLabel.toLowerCase()}</p>
              <p className="mt-1 text-[32px] font-semibold leading-none tabular-nums tracking-[-0.01em] text-text-primary sm:text-[40px]">
                {formatCurrency(animatedRevenue)}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
                <Delta
                  pct={data.comparison.same_day_revenue_change_pct}
                  label={`vs ${prevLabel.toLowerCase()} até o dia ${data.reference.day_of_month}`}
                />
                <Delta pct={data.comparison.same_day_orders_change_pct} label="em pedidos" />
              </div>
            </div>

            <div className="text-left sm:text-right">
              {beaten ? (
                <p className="text-[15px] font-semibold text-ok">Meta do mês batida</p>
              ) : goal > 0 ? (
                <p className="text-[13px] text-text-secondary">
                  Faltam <span className="font-semibold tabular-nums text-text-primary">{formatCurrency(Math.max(gap, 0))}</span> para bater a meta
                </p>
              ) : (
                <p className="text-[13px] text-text-secondary">Nenhuma meta mensal definida para este mês.</p>
              )}
              <p className="mt-0.5 text-[12.5px] tabular-nums text-text-muted">
                Meta do mês: {goal > 0 ? formatCurrency(goal) : '—'}
              </p>
            </div>
          </div>

          {/* Barra da meta */}
          {sections.goal && goal > 0 && (
            <div>
              <GoalBar pct={pct} beaten={beaten} />
              <div className="mt-2 flex items-center justify-between gap-3 text-[12.5px] tabular-nums text-text-secondary">
                <span>
                  <span className={clsx('font-semibold', beaten ? 'text-ok' : 'text-text-primary')}>{pctLabel(pct, 1)}</span>{' '}
                  da meta do mês
                </span>
                <span className="text-text-muted">Faltam {data.reference.days_remaining} dias no mês</span>
              </div>
            </div>
          )}
        </div>

        {/* Corrida acumulada */}
        {sections.chart && <RaceChart data={data} goal={goal} />}

        {/* Indicadores rápidos */}
        {sections.stats && (
          <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
            <MiniStat
              label="Projeção do mês"
              value={formatCompactBRL(runRate)}
              helper={
                hasGoal
                  ? willBeat
                    ? 'Nesse ritmo, a meta é batida'
                    : 'Ritmo abaixo da meta'
                  : 'No ritmo atual de vendas'
              }
              tone={willBeat && hasGoal ? 'good' : 'default'}
            />
            <MiniStat
              label="Meta diária"
              value={beaten || dailyNeeded <= 0 ? 'Batida' : `${formatCompactBRL(dailyNeeded)}/dia`}
              helper={beaten ? 'Meta do mês concluída' : 'Para bater a meta'}
              tone={beaten ? 'good' : 'default'}
            />
            <MiniStat
              label="Pedidos"
              value={`${data.current_month.orders}`}
              helper={`${prevLabel} inteiro: ${data.previous_month.orders} · ticket ${formatCompactBRL(data.current_month.avg_ticket)}`}
            />
            <MiniStat
              label="Clientes novos"
              value={`${data.current_month.new_clients}`}
              helper={`${data.current_month.unique_clients} clientes compraram no mês`}
            />
            <MiniStat
              label="Melhor dia do mês"
              value={bestDayThisMonth ? formatCompactBRL(bestDayThisMonth.revenue) : '—'}
              helper={
                bestDayThisMonth
                  ? `Dia ${bestDayThisMonth.day} · ${bestDayThisMonth.orders} pedido${bestDayThisMonth.orders !== 1 ? 's' : ''}`
                  : 'Nenhuma venda ainda'
              }
            />
            <MiniStat
              label="Unidades vendidas"
              value={`${data.current_month.units}`}
              helper={`${prevLabel} inteiro: ${data.previous_month.units}`}
            />
          </div>
        )}

        {/* Mix de pagamento + extras */}
        {sections.payments && (
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="text-[13px] font-medium text-text-primary">Como o dinheiro entrou em {curLabel.toLowerCase()}</h3>
              <p className="text-[12.5px] tabular-nums text-text-muted">
                Frete {formatCurrency(data.current_month.shipping_total)} · seguro {formatCurrency(data.current_month.insurance_total)}
              </p>
            </div>

            {payTotal > 0 ? (
              <>
                <div className="mt-3 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
                  <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${pixPct}%` }} />
                  <div className="h-full rounded-full bg-text-secondary/60 transition-[width] duration-700" style={{ width: `${cardPct}%` }} />
                  {cash > 0 ? (
                    <div className="h-full rounded-full bg-warn/80 transition-[width] duration-700" style={{ width: `${cashPct}%` }} />
                  ) : null}
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-text-secondary">
                    <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                    PIX <span className="font-medium text-text-primary">{formatCurrency(pix)}</span>
                    <span className="text-text-muted">{pctLabel(pixPct)}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-text-secondary">
                    <span className="h-1.5 w-1.5 rounded-full bg-text-secondary/60" aria-hidden="true" />
                    Cartão <span className="font-medium text-text-primary">{formatCurrency(card)}</span>
                    <span className="text-text-muted">{pctLabel(cardPct)}</span>
                  </span>
                  {cash > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-text-secondary">
                      <span className="h-1.5 w-1.5 rounded-full bg-warn/80" aria-hidden="true" />
                      Dinheiro <span className="font-medium text-text-primary">{formatCurrency(cash)}</span>
                      <span className="text-text-muted">{pctLabel(cashPct)}</span>
                    </span>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="mt-2.5 text-[13px] text-text-secondary">Nenhum pagamento registrado este mês.</p>
            )}
          </div>
        )}

        {/* Recordes + top produtos + top clientes */}
        {bottomCards > 0 && (
          <div className={`grid gap-x-10 gap-y-8 ${bottomGridClass}`}>
            {sections.records && (
              <ListBlock title="Recordes a quebrar">
                <div>
                  {data.records.best_day && (
                    <div className={listRowCls}>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-text-secondary">
                        Melhor dia <span className="text-text-muted">· {formatDayMonth(data.records.best_day.date)}</span>
                      </span>
                      <span className="shrink-0 text-sm font-medium tabular-nums text-text-primary">{formatCompactBRL(data.records.best_day.revenue)}</span>
                    </div>
                  )}
                  {data.records.best_month && (
                    <div className={listRowCls}>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-text-secondary">
                        Melhor mês <span className="text-text-muted">· {monthLabel(data.records.best_month.month)}</span>
                      </span>
                      <span className="shrink-0 text-sm font-medium tabular-nums text-text-primary">{formatCompactBRL(data.records.best_month.revenue)}</span>
                    </div>
                  )}
                  {data.records.largest_order && (
                    <div className={listRowCls}>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-text-secondary">
                        Maior pedido <span className="text-text-muted">· {data.records.largest_order.client_name.split(' ')[0]}</span>
                      </span>
                      <span className="shrink-0 text-sm font-medium tabular-nums text-text-primary">{formatCompactBRL(data.records.largest_order.revenue)}</span>
                    </div>
                  )}
                </div>
              </ListBlock>
            )}

            {sections.topProducts && (
              <ListBlock title={`Campeões de ${curLabel.toLowerCase()}`}>
                {data.top_products.length === 0 ? (
                  <p className="py-3 text-[13px] text-text-secondary">Nenhuma venda ainda este mês.</p>
                ) : (
                  <div>
                    {data.top_products.slice(0, 3).map((p, i) => (
                      <div key={p.product_id} className={listRowCls}>
                        <span className="w-4 shrink-0 text-center text-[13px] tabular-nums text-text-muted">{i + 1}</span>
                        {p.image_url ? (
                          <img src={p.image_url} alt="" className="h-8 w-8 shrink-0 rounded-md bg-white/[0.04] object-cover" />
                        ) : null}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-text-primary">{p.name}</p>
                          {p.brand && <p className="truncate text-[12.5px] text-text-muted">{p.brand}</p>}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm font-medium tabular-nums text-text-primary">{formatCompactBRL(p.revenue)}</p>
                          <p className="text-[12.5px] tabular-nums text-text-muted">×{p.units}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </ListBlock>
            )}

            {sections.topClients && (
              <ListBlock title="Clientes de ouro">
                {data.top_clients.length === 0 ? (
                  <p className="py-3 text-[13px] text-text-secondary">Nenhuma compra ainda este mês.</p>
                ) : (
                  <div>
                    {data.top_clients.slice(0, 3).map((c, i) => (
                      <div key={c.client_id} className={listRowCls}>
                        <span className="w-4 shrink-0 text-center text-[13px] tabular-nums text-text-muted">{i + 1}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-text-primary">{c.client_name}</p>
                          <p className="text-[12.5px] tabular-nums text-text-muted">
                            {c.orders} pedido{c.orders !== 1 ? 's' : ''}
                          </p>
                        </div>
                        <p className="shrink-0 text-sm font-medium tabular-nums text-text-primary">{formatCompactBRL(c.revenue)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </ListBlock>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export default SalesScoreboard;
