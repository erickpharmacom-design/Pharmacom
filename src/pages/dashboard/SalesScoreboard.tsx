import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronDown, CreditCard, Crown, Flame, Rocket,
  Settings2, Star, Target, TrendingDown, TrendingUp, Trophy, Users, Zap,
} from 'lucide-react';
import { formatCurrency } from '@/utils/format';
import { getSalesScoreboard, type SalesScoreboardData } from '@/services/orders.service';
import { getAccessToken } from '@/lib/api';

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
  { key: 'goal', label: 'Barra da meta', hint: 'progresso vs mês passado' },
  { key: 'chart', label: 'Corrida acumulada', hint: 'gráfico mês a mês' },
  { key: 'stats', label: 'Indicadores rápidos', hint: 'projeção, ticket, clientes...' },
  { key: 'payments', label: 'Pagamentos & extras', hint: 'PIX vs cartão, frete, seguro' },
  { key: 'records', label: 'Recordes', hint: 'melhores marcas históricas' },
  { key: 'topProducts', label: 'Top produtos', hint: 'campeões do mês' },
  { key: 'topClients', label: 'Top clientes', hint: 'quem mais comprou' },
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
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-4 text-[11px]">
          <span className="flex items-center gap-1.5 font-medium text-[#7dd3fc]">
            <span className="h-[3px] w-4 rounded-full bg-[#38bdf8]" />
            {monthLabel(data.reference.current_month)}
          </span>
          <span className="flex items-center gap-1.5 text-text-secondary/55">
            <span className="h-[3px] w-4 rounded-full bg-white/25" style={{ backgroundImage: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.4) 0 3px, transparent 3px 6px)' }} />
            {monthLabel(data.reference.previous_month)}
          </span>
        </div>
        <span className="text-[10px] text-text-secondary/40">
          linha de chegada: {formatCompactBRL(finish)}
        </span>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="relative z-30 w-full overflow-visible" role="img" aria-label="Faturamento acumulado: mês atual vs mês anterior">
        <defs>
          <linearGradient id="scoreboard-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* linha de chegada (meta do mês) */}
        {finish > 0 && (
          <line x1={PAD_L} x2={W - PAD_R} y1={y(finish)} y2={y(finish)} stroke="#f59e0b" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="2 4" />
        )}

        {/* mês anterior */}
        {prev.length > 1 && (
          <polyline points={prevPoints} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" strokeDasharray="4 4" strokeLinejoin="round" strokeLinecap="round" />
        )}

        {/* mês atual */}
        {areaPath && <path d={areaPath} fill="url(#scoreboard-area)" />}
        {cur.length > 1 && (
          <polyline points={curPoints} fill="none" stroke="#38bdf8" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        )}

        {/* ponto de "você está aqui" */}
        {last && (
          <>
            <circle cx={x(last.day)} cy={y(last.cumulative_revenue)} r="7" fill="#38bdf8" opacity="0.25">
              <animate attributeName="r" values="5;9;5" dur="2s" repeatCount="indefinite" />
            </circle>
            <circle cx={x(last.day)} cy={y(last.cumulative_revenue)} r="3.5" fill="#38bdf8" stroke="#0b1622" strokeWidth="1.5" />
          </>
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
                <circle
                  cx={x(point.day)}
                  cy={y(point.cumulative_revenue)}
                  r="7"
                  fill="#38bdf8"
                  opacity="0.25"
                />
                <circle
                  cx={x(point.day)}
                  cy={y(point.cumulative_revenue)}
                  r="4.5"
                  fill="#38bdf8"
                  stroke="#0b1622"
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
              rx="10"
              fill="rgba(11,22,34,0.96)"
              stroke="rgba(255,255,255,0.10)"
            />
            <text x={tooltipX + 10} y={tooltipY + 15} fontSize="9" fill="rgba(191,219,254,0.72)" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Dia {hoveredPoint.day}
            </text>
            <text x={tooltipX + 10} y={tooltipY + 29} fontSize="10" fill="#7dd3fc">
              {monthLabel(data.reference.current_month)}: {formatCompactBRL(hoveredPoint.cumulative_revenue)}
            </text>
            <text x={tooltipX + 10} y={tooltipY + 42} fontSize="10" fill="rgba(255,255,255,0.72)">
              {monthLabel(data.reference.previous_month)}: {formatCompactBRL(hoveredPrevRevenue)}
            </text>
            <text
              x={tooltipX + 10}
              y={tooltipY + 55}
              fontSize="10"
              fill={hoveredDelta >= 0 ? '#86efac' : '#fda4af'}
            >
              Diferença: {hoveredDelta >= 0 ? '+' : '-'}{formatCompactBRL(Math.abs(hoveredDelta))}
            </text>
          </g>
        )}

        {/* eixo de dias */}
        {dayTicks.map((d) => (
          <text key={d} x={x(d)} y={H - 6} textAnchor="middle" fontSize="9" fill="rgba(148,163,184,0.45)">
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
    <div className="relative h-3.5 overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-inset ring-white/[0.06]">
      <div
        className={[
          'h-full rounded-full transition-[width] duration-1000 ease-out',
          beaten
            ? 'bg-gradient-to-r from-emerald-500 to-emerald-300 shadow-[0_0_14px_rgba(52,211,153,0.55)]'
            : 'bg-gradient-to-r from-sky-600 via-sky-400 to-cyan-300 shadow-[0_0_12px_rgba(56,189,248,0.4)]',
        ].join(' ')}
        style={{ width: `${width}%` }}
      />
      {/* marcos de 25/50/75% */}
      {[25, 50, 75].map((m) => (
        <span key={m} className="absolute top-0 h-full w-px bg-white/15" style={{ left: `${m}%` }} />
      ))}
    </div>
  );
};

// ─── Chip de variação ─────────────────────────────────────────────────────────

const DeltaChip = ({ pct, label }: { pct: number | null; label?: string }) => {
  if (pct === null) {
    return <span className="text-[11px] text-text-secondary/40">sem base de comparação</span>;
  }
  const up = pct >= 0;
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
        up ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25' : 'bg-rose-500/10 text-rose-300 ring-rose-500/25',
      ].join(' ')}
    >
      {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {up ? '+' : ''}{pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
      {label && <span className="font-normal opacity-70">{label}</span>}
    </span>
  );
};

// ─── Mini-stat ────────────────────────────────────────────────────────────────

const MiniStat = ({ icon, label, value, helper, tone = 'default' }: {
  icon: React.ReactNode;
  label: string;
  value: string;
  helper?: string;
  tone?: 'default' | 'hot' | 'good';
}) => (
  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
    <div className="flex items-center gap-1.5">
      <span className={[
        tone === 'hot' ? 'text-orange-400' : tone === 'good' ? 'text-emerald-400' : 'text-[#5a8ab0]',
      ].join(' ')}>
        {icon}
      </span>
      <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">{label}</span>
    </div>
    <p className="mt-1.5 text-[15px] font-semibold leading-none tabular-nums text-white">{value}</p>
    {helper && <p className="mt-1 text-[10px] leading-snug text-text-secondary/50">{helper}</p>}
  </div>
);

const MEDALS = ['🥇', '🥈', '🥉', '4º', '5º'];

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
        className={[
          'flex h-6 w-6 items-center justify-center rounded-md transition active:scale-95',
          open ? 'bg-white/[0.09] text-white' : 'text-text-secondary/50 hover:bg-white/[0.07] hover:text-white',
        ].join(' ')}
      >
        <Settings2 className="h-3.5 w-3.5" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-8 z-50 w-60 rounded-xl border border-white/10 bg-[#0b1622] p-1.5 shadow-2xl shadow-black/70">
            <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
              Mostrar no placar
            </p>
            {SECTION_META.map(({ key, label, hint }) => {
              const on = sections[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onToggle(key)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-white/[0.05]"
                >
                  <span
                    className={[
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded ring-1 ring-inset transition',
                      on ? 'bg-sky-500/90 ring-sky-400/50' : 'bg-white/[0.04] ring-white/15',
                    ].join(' ')}
                  >
                    {on && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[12px] font-medium leading-tight text-[#dce8f8]">{label}</span>
                    <span className="block truncate text-[10px] leading-tight text-text-secondary/40">{hint}</span>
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
  const [data, setData] = useState<SalesScoreboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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

  const load = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      setData(await getSalesScoreboard());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar o placar.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (getAccessToken()) void load({ silent: true });
    }, 120000);
    return () => window.clearInterval(id);
  }, [load]);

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
      <section className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-5">
        <div className="animate-pulse space-y-4">
          <div className="h-3 w-40 rounded bg-white/[0.06]" />
          <div className="h-9 w-56 rounded bg-white/[0.08]" />
          <div className="h-3.5 w-full rounded-full bg-white/[0.05]" />
          <div className="h-40 w-full rounded-lg bg-white/[0.04]" />
        </div>
      </section>
    );
  }

  if (error || !data || !derived) {
    return (
      <section className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-5">
        <p className="text-[13px] text-text-secondary/55">
          {error ?? 'Placar indisponível.'}{' '}
          <button type="button" onClick={() => void load()} className="font-medium text-[#7dd3fc] hover:underline">
            Tentar de novo
          </button>
        </p>
      </section>
    );
  }

  const curLabel = monthLabel(data.reference.current_month);
  const prevLabel = monthLabel(data.reference.previous_month);
  const { hasGoal, beaten, pct, gap, runRate, willBeat, goal, dailyNeeded, bestDayThisMonth, pix, card, cash, payTotal, pixPct, cardPct, cashPct } = derived;

  const sectionClass = [
    'overflow-hidden rounded-xl border transition-colors duration-700',
    beaten
      ? 'border-emerald-400/25 bg-gradient-to-br from-emerald-500/[0.07] via-white/[0.02] to-transparent'
      : 'border-white/[0.07] bg-gradient-to-br from-sky-500/[0.05] via-white/[0.02] to-transparent',
  ].join(' ');

  // ── Modo minimizado: uma linha com o essencial ──────────────────────────────
  if (collapsed) {
    return (
      <section className={sectionClass}>
        <button
          type="button"
          onClick={toggleCollapsed}
          title="Expandir placar"
          className="flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left transition hover:bg-white/[0.02]"
        >
          <span className="flex items-center gap-2">
            <Trophy className={['h-4 w-4', beaten ? 'text-emerald-300' : 'text-amber-300/80'].join(' ')} />
            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-white/85">{curLabel}</span>
          </span>

          <span className="text-[17px] font-bold tabular-nums text-white">
            {goal > 0
              ? `${formatCurrency(data.current_month.revenue)} / ${formatCurrency(goal)}`
              : formatCurrency(data.current_month.revenue)}
          </span>

          <DeltaChip pct={data.comparison.same_day_revenue_change_pct} />

          {goal > 0 && (
            <span className={['text-[11px] font-semibold tabular-nums', beaten ? 'text-emerald-300' : 'text-[#7dd3fc]'].join(' ')}>
              {beaten
                ? '🏆 Meta batida'
                : `${pct.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}% da meta`}
            </span>
          )}

          {data.streak_days > 1 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-300">
              <Flame className="h-3 w-3" />
              {data.streak_days}d
            </span>
          )}

          <span className="ml-auto flex items-center gap-1 text-[10px] text-text-secondary/45">
            <span className="hidden sm:inline">expandir</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </span>
        </button>

        {/* barra fininha de progresso mesmo minimizado */}
        {goal > 0 && (
          <div className="h-1 w-full bg-white/[0.04]">
            <div
              className={['h-full transition-[width] duration-700', beaten ? 'bg-emerald-400/80' : 'bg-sky-400/70'].join(' ')}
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
    <section className={`${sectionClass} p-5`}>
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className={['h-4 w-4', beaten ? 'text-emerald-300' : 'text-amber-300/80'].join(' ')} />
          <h2 className="text-[13px] font-bold uppercase tracking-[0.12em] text-white/90">
            {curLabel} <span className="font-medium text-text-secondary/45">vs</span> {prevLabel}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {data.streak_days > 1 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/10 px-2 py-0.5 text-[11px] font-semibold text-orange-300 ring-1 ring-inset ring-orange-500/25">
              <Flame className="h-3 w-3" />
              <span className="hidden sm:inline">{data.streak_days} dias seguidos vendendo</span>
              <span className="sm:hidden">{data.streak_days}d vendendo</span>
            </span>
          )}
          <span className="hidden rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-text-secondary/50 ring-1 ring-inset ring-white/[0.06] sm:inline">
            dia {data.reference.day_of_month} de {data.reference.days_in_month}
          </span>
          <SettingsPopover sections={sections} onToggle={toggleSection} />
          <button
            type="button"
            onClick={toggleCollapsed}
            title="Minimizar placar"
            className="flex h-6 w-6 items-center justify-center rounded-md text-text-secondary/50 transition hover:bg-white/[0.07] hover:text-white active:scale-95"
          >
            <ChevronDown className="h-3.5 w-3.5 rotate-180" />
          </button>
        </div>
      </div>

      {/* Faturamento + comparação justa */}
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary/45">
            Faturamento de {curLabel}
          </p>
          <p className="mt-1 text-[28px] font-bold leading-none tabular-nums text-white sm:text-[40px]">
            {formatCurrency(animatedRevenue)}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <DeltaChip
              pct={data.comparison.same_day_revenue_change_pct}
              label={`vs ${prevLabel.toLowerCase()} até o dia ${data.reference.day_of_month}`}
            />
            <DeltaChip
              pct={data.comparison.same_day_orders_change_pct}
              label="em pedidos"
            />
          </div>
        </div>

        <div className="text-left sm:text-right">
          {beaten ? (
            <p className="text-[15px] font-bold text-emerald-300">
              🏆 Meta do mês batida!
            </p>
          ) : goal > 0 ? (
            <p className="text-[12px] text-text-secondary/55">
              Faltam <span className="font-bold text-white">{formatCurrency(Math.max(gap, 0))}</span> pra bater a meta
            </p>
          ) : (
            <p className="text-[12px] text-text-secondary/45">Nenhuma meta mensal definida para este mês.</p>
          )}

          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] tabular-nums text-text-secondary/40 sm:justify-end">
            <span>meta do mês: {goal > 0 ? formatCurrency(goal) : '—'}</span>
          </div>
        </div>
      </div>

      {/* Barra da meta */}
      {sections.goal && goal > 0 && (
        <div className="mt-3">
          <GoalBar pct={pct} beaten={beaten} />
          <div className="mt-1.5 flex items-center justify-between text-[10px] tabular-nums text-text-secondary/45">
            <span>
              <span className={beaten ? 'font-bold text-emerald-300' : 'font-bold text-[#7dd3fc]'}>
                {pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
              </span>{' '}
              da meta do mês
            </span>
            <span>faltam {data.reference.days_remaining} dias no mês</span>
          </div>
        </div>
      )}

      {/* Corrida acumulada */}
      {sections.chart && (
        <div className="mt-5">
          <RaceChart data={data} goal={goal} />
        </div>
      )}

      {/* Mini-stats */}
      {sections.stats && (
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <MiniStat
            icon={<Rocket className="h-3.5 w-3.5" />}
            label="Projeção do mês"
            value={formatCompactBRL(runRate)}
            helper={
              hasGoal
                ? willBeat
                  ? 'nesse ritmo você bate a meta 🚀'
                  : 'ritmo abaixo da meta — acelera!'
                : 'no ritmo atual de vendas'
            }
            tone={willBeat && hasGoal ? 'good' : 'default'}
          />
          <MiniStat
            icon={<Target className="h-3.5 w-3.5" />}
            label="Meta diária"
            value={beaten || dailyNeeded <= 0 ? '✅ Batida' : `${formatCompactBRL(dailyNeeded)}/dia`}
            helper={
              beaten
                ? 'meta do mês concluída'
                : 'pra bater a meta'
            }
            tone={beaten ? 'good' : 'default'}
          />
          <MiniStat
            icon={<Zap className="h-3.5 w-3.5" />}
            label="Pedidos"
            value={`${data.current_month.orders}`}
            helper={`${prevLabel.toLowerCase()} inteiro: ${data.previous_month.orders} · ticket ${formatCompactBRL(data.current_month.avg_ticket)}`}
          />
          <MiniStat
            icon={<Crown className="h-3.5 w-3.5" />}
            label="Clientes novos"
            value={`${data.current_month.new_clients}`}
            helper={`${data.current_month.unique_clients} clientes compraram no mês`}
            tone={data.current_month.new_clients > 0 ? 'hot' : 'default'}
          />
          <MiniStat
            icon={<Star className="h-3.5 w-3.5" />}
            label="Melhor dia do mês"
            value={bestDayThisMonth ? formatCompactBRL(bestDayThisMonth.revenue) : '—'}
            helper={
              bestDayThisMonth
                ? `dia ${bestDayThisMonth.day} · ${bestDayThisMonth.orders} pedido${bestDayThisMonth.orders !== 1 ? 's' : ''}`
                : 'nenhuma venda ainda'
            }
          />
          <MiniStat
            icon={<Users className="h-3.5 w-3.5" />}
            label="Unidades vendidas"
            value={`${data.current_month.units}`}
            helper={`${prevLabel.toLowerCase()} inteiro: ${data.previous_month.units}`}
          />
        </div>
      )}

      {/* Mix de pagamento + extras */}
      {sections.payments && (
        <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
              <CreditCard className="h-3.5 w-3.5 text-[#5a8ab0]" />
              Como o dinheiro entrou em {curLabel}
            </p>
            <p className="text-[10px] tabular-nums text-text-secondary/40">
              frete {formatCompactBRL(data.current_month.shipping_total)} · seguro {formatCompactBRL(data.current_month.insurance_total)}
            </p>
          </div>

          {payTotal > 0 ? (
            <>
              <div className="mt-2.5 flex h-3 overflow-hidden rounded-full ring-1 ring-inset ring-white/[0.06]">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 transition-[width] duration-700"
                  style={{ width: `${pixPct}%` }}
                />
                <div
                  className="h-full bg-gradient-to-r from-violet-500 to-violet-400 transition-[width] duration-700"
                  style={{ width: `${cardPct}%` }}
                />
                {cash > 0 ? (
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 to-yellow-300 transition-[width] duration-700"
                    style={{ width: `${cashPct}%` }}
                  />
                ) : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
                <span className="text-emerald-300">
                  PIX <span className="font-semibold">{formatCompactBRL(pix)}</span>{' '}
                  <span className="text-emerald-300/60">({pixPct.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%)</span>
                </span>
                <span className="text-violet-300">
                  Cartão <span className="font-semibold">{formatCompactBRL(card)}</span>{' '}
                  <span className="text-violet-300/60">({cardPct.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%)</span>
                </span>
                {cash > 0 ? (
                  <span className="text-amber-200">
                    Dinheiro <span className="font-semibold">{formatCompactBRL(cash)}</span>{' '}
                    <span className="text-amber-200/60">({cashPct.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%)</span>
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <p className="mt-2.5 text-[12px] text-text-secondary/40">Nenhum pagamento registrado este mês.</p>
          )}
        </div>
      )}

      {/* Recordes + top produtos + top clientes */}
      {bottomCards > 0 && (
        <div className={`mt-4 grid gap-2.5 ${bottomGridClass}`}>
          {/* Recordes a bater */}
          {sections.records && (
            <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
                Recordes a quebrar
              </p>
              <div className="mt-2.5 space-y-2 text-[12px]">
                {data.records.best_day && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-text-secondary/60">
                      Melhor dia <span className="text-text-secondary/40">({formatDayMonth(data.records.best_day.date)})</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-amber-200/90">{formatCompactBRL(data.records.best_day.revenue)}</span>
                  </div>
                )}
                {data.records.best_month && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-text-secondary/60">
                      Melhor mês <span className="text-text-secondary/40">({monthLabel(data.records.best_month.month)})</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-amber-200/90">{formatCompactBRL(data.records.best_month.revenue)}</span>
                  </div>
                )}
                {data.records.largest_order && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-text-secondary/60">
                      Maior pedido <span className="text-text-secondary/40">({data.records.largest_order.client_name.split(' ')[0]})</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-amber-200/90">{formatCompactBRL(data.records.largest_order.revenue)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Top produtos do mês */}
          {sections.topProducts && (
            <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
                Campeões de {curLabel}
              </p>
              {data.top_products.length === 0 ? (
                <p className="mt-2.5 text-[12px] text-text-secondary/40">Nenhuma venda ainda este mês.</p>
              ) : (
                <div className="mt-2.5 space-y-2">
                  {data.top_products.slice(0, 3).map((p, i) => (
                    <div key={p.product_id} className="flex items-center gap-2.5">
                      <span className="w-6 shrink-0 text-center text-[13px]">{MEDALS[i]}</span>
                      {p.image_url ? (
                        <img src={p.image_url} alt="" className="h-7 w-7 shrink-0 rounded-md object-cover ring-1 ring-white/10" />
                      ) : (
                        <span className="h-7 w-7 shrink-0 rounded-md bg-white/[0.05] ring-1 ring-white/10" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-[#dce8f8]">{p.name}</p>
                        {p.brand && <p className="truncate text-[10px] text-text-secondary/45">{p.brand}</p>}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[12px] font-semibold tabular-nums text-white">{formatCompactBRL(p.revenue)}</p>
                        <p className="text-[10px] tabular-nums text-text-secondary/40">×{p.units}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Top clientes do mês */}
          {sections.topClients && (
            <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-text-secondary/45">
                Clientes de ouro
              </p>
              {data.top_clients.length === 0 ? (
                <p className="mt-2.5 text-[12px] text-text-secondary/40">Nenhuma compra ainda este mês.</p>
              ) : (
                <div className="mt-2.5 space-y-2">
                  {data.top_clients.slice(0, 3).map((c, i) => (
                    <div key={c.client_id} className="flex items-center gap-2.5">
                      <span className="w-6 shrink-0 text-center text-[13px]">{MEDALS[i]}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12px] font-medium text-[#dce8f8]">{c.client_name}</p>
                        <p className="text-[10px] text-text-secondary/45">
                          {c.orders} pedido{c.orders !== 1 ? 's' : ''}
                        </p>
                      </div>
                      <p className="shrink-0 text-[12px] font-semibold tabular-nums text-white">{formatCompactBRL(c.revenue)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default SalesScoreboard;
