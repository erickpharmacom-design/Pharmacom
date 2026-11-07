// Caixa e projeções (RN-80 a RN-84): caixa do mês por conta e consolidado, saldo após compromissos,
// caixa dia a dia por 91 dias, runway e projeção de 6 meses em 3 cenários. Lógica pura.

export const INFLOW_KINDS = ['sales', 'receivables', 'other_in', 'transfer_in'] as const;
export const OUTFLOW_KINDS = ['purchases', 'expenses', 'taxes', 'financial', 'withdrawals', 'refunds', 'other_out', 'transfer_out'] as const;
export type InflowKind = (typeof INFLOW_KINDS)[number];
export type OutflowKind = (typeof OUTFLOW_KINDS)[number];
export type FlowKind = InflowKind | OutflowKind;

export const FORECAST_DAYS = 91;

const round2 = (value: number) => Math.round(value * 100) / 100;
const pad = (value: number) => String(value).padStart(2, '0');

export const addDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const addMonths = (month: string, count: number) => {
  const [year, mon] = month.split('-').map(Number);
  const index = year * 12 + (mon - 1) + count;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
};

export const monthEnd = (month: string) => {
  const [year, mon] = month.split('-').map(Number);
  return `${month}-${pad(new Date(Date.UTC(year, mon, 0)).getUTCDate())}`;
};

// ── Caixa do mês (RN-80) ──────────────────────────────────────────────────────

export interface CashAccount {
  id: number;
  name: string;
  is_active: boolean;
  opening_date: string;
  /** Saldo no início do mês (abertura + movimentos antes do mês); null se abre depois do mês. */
  opening: number | null;
}

export interface CashFlowRow {
  account_id: number;
  kind: FlowKind;
  amount: number;
}

export type FlowTotals = Record<FlowKind, number>;

export interface CashMonthColumn {
  account_id: number | null;
  name: string;
  opening: number;
  flows: FlowTotals;
  total_in: number;
  total_out: number;
  change: number;
  closing: number;
}

const emptyFlows = (): FlowTotals =>
  Object.fromEntries([...INFLOW_KINDS, ...OUTFLOW_KINDS].map((kind) => [kind, 0])) as FlowTotals;

const isInflow = (kind: FlowKind): kind is InflowKind => (INFLOW_KINDS as readonly string[]).includes(kind);

/** Por conta e consolidado; no consolidado as transferências entre contas se anulam (RN-13). */
export function buildCashMonth(accounts: CashAccount[], flows: CashFlowRow[]) {
  const columns = accounts
    .filter((account) => account.opening !== null)
    .map((account): CashMonthColumn => {
      const totals = emptyFlows();
      for (const row of flows.filter((item) => item.account_id === account.id)) totals[row.kind] = round2(totals[row.kind] + row.amount);
      const totalIn = round2(INFLOW_KINDS.reduce((sum, kind) => sum + totals[kind], 0));
      const totalOut = round2(OUTFLOW_KINDS.reduce((sum, kind) => sum + totals[kind], 0));
      const opening = round2(account.opening ?? 0);
      return { account_id: account.id, name: account.name, opening, flows: totals, total_in: totalIn, total_out: totalOut, change: round2(totalIn - totalOut), closing: round2(opening + totalIn - totalOut) };
    });
  const consolidatedFlows = emptyFlows();
  for (const column of columns) {
    for (const kind of Object.keys(consolidatedFlows) as FlowKind[]) consolidatedFlows[kind] = round2(consolidatedFlows[kind] + column.flows[kind]);
  }
  consolidatedFlows.transfer_in = 0;
  consolidatedFlows.transfer_out = 0;
  const opening = round2(columns.reduce((sum, column) => sum + column.opening, 0));
  const totalIn = round2(INFLOW_KINDS.reduce((sum, kind) => sum + consolidatedFlows[kind], 0));
  const totalOut = round2(OUTFLOW_KINDS.reduce((sum, kind) => sum + consolidatedFlows[kind], 0));
  const consolidated: CashMonthColumn = {
    account_id: null,
    name: 'Consolidado',
    opening,
    flows: consolidatedFlows,
    total_in: totalIn,
    total_out: totalOut,
    change: round2(totalIn - totalOut),
    closing: round2(opening + totalIn - totalOut),
  };
  return { accounts: columns, consolidated };
}

// ── Runway (RN-83) ────────────────────────────────────────────────────────────

export interface MonthlyNet {
  /** "2026-10" */
  month: string;
  inflow: number;
  outflow: number;
}

/** Caixa ÷ saída líquida média dos 3 últimos meses fechados; sem saída líquida, não se aplica (null). */
export function runwayFor(balance: number, history: MonthlyNet[], currentMonth: string) {
  const closed = history.filter((row) => row.month < currentMonth).sort((a, b) => b.month.localeCompare(a.month)).slice(0, 3);
  const months = [1, 2, 3].map((back) => addMonths(currentMonth, -back));
  const nets = months.map((month) => {
    const row = closed.find((item) => item.month === month);
    return row ? row.outflow - row.inflow : 0;
  });
  const average = round2(nets.reduce((sum, value) => sum + value, 0) / 3);
  return {
    avg_net_outflow: average,
    months: average > 0 && balance > 0 ? Math.round((balance / average) * 10) / 10 : null,
    base_months: months.reverse(),
  };
}

// ── Caixa dia a dia (RN-81, RN-82) ────────────────────────────────────────────

export interface ForecastEvent {
  date: string;
  type: 'in' | 'out';
  amount: number;
  label: string;
}

export interface ForecastDay {
  date: string;
  inflow: number;
  outflow: number;
  balance: number;
  events: ForecastEvent[];
}

/**
 * Saldo previsto dia a dia a partir do saldo de hoje: despesas em aberto pelo vencimento (as vencidas
 * caem hoje) e fiados a receber pelo vencimento. Fiado vencido não entra: não há data para receber.
 */
export function buildForecast(balance: number, today: string, events: ForecastEvent[], cashMin: number | null, days = FORECAST_DAYS) {
  const last = addDays(today, days - 1);
  const byDay = new Map<string, ForecastEvent[]>();
  for (const event of events) {
    const date = event.date < today ? today : event.date;
    if (date > last) continue;
    byDay.set(date, [...(byDay.get(date) ?? []), { ...event, date }]);
  }
  let running = balance;
  let minBalance = balance;
  let minDate = today;
  let negativeOn: string | null = balance < 0 ? today : null;
  let belowMinOn: string | null = cashMin !== null && balance < cashMin ? today : null;
  const series: ForecastDay[] = [];
  for (let index = 0; index < days; index += 1) {
    const date = addDays(today, index);
    const dayEvents = byDay.get(date) ?? [];
    const inflow = round2(dayEvents.filter((event) => event.type === 'in').reduce((sum, event) => sum + event.amount, 0));
    const outflow = round2(dayEvents.filter((event) => event.type === 'out').reduce((sum, event) => sum + event.amount, 0));
    running = round2(running + inflow - outflow);
    if (running < minBalance) {
      minBalance = running;
      minDate = date;
    }
    if (running < 0 && !negativeOn) negativeOn = date;
    if (cashMin !== null && running < cashMin && !belowMinOn) belowMinOn = date;
    series.push({ date, inflow, outflow, balance: running, events: dayEvents });
  }
  return {
    days: series,
    end_balance: running,
    min_balance: round2(minBalance),
    min_date: minDate,
    negative_on: negativeOn,
    below_min_on: belowMinOn,
    /** Quanto falta para o saldo mínimo no pior dia (0 = não falta). */
    shortfall: cashMin === null ? null : round2(Math.max(cashMin - minBalance, 0)),
  };
}

// ── Projeção de 6 meses (RN-84) ───────────────────────────────────────────────

export interface ProjectionBase {
  /** Média mensal dos 3 últimos meses fechados. */
  gross_revenue: number;
  /** Frações da receita bruta nos mesmos meses (margem atual). */
  deductions_ratio: number;
  taxes_ratio: number;
  cmv_ratio: number;
  /** Etiquetas e pagamentos a parceiros, que variam com as vendas. */
  variable_ratio: number;
}

export interface ProjectionMonthInput {
  month: string;
  /** Despesas lançadas na competência (recorrências + lançamentos futuros): OPEX e financeiro. */
  expenses: number;
  /** Retiradas de sócios lançadas (só caixa). */
  withdrawals: number;
}

export interface ProjectionRow {
  month: string;
  revenue: number;
  deductions: number;
  taxes: number;
  cmv: number;
  variable: number;
  expenses: number;
  result: number;
  withdrawals: number;
  cash: number;
}

/** Receita cresce o % ao mês sobre a média; CMV pela margem atual; despesas pelo que já está lançado. */
export function buildProjection(base: ProjectionBase, months: ProjectionMonthInput[], growthPct: number, startCash: number): ProjectionRow[] {
  let cash = startCash;
  return months.map((input, index) => {
    const revenue = round2(base.gross_revenue * (1 + growthPct / 100) ** (index + 1));
    const deductions = round2(revenue * base.deductions_ratio);
    const taxes = round2(revenue * base.taxes_ratio);
    const cmv = round2(revenue * base.cmv_ratio);
    const variable = round2(revenue * base.variable_ratio);
    const result = round2(revenue - deductions - taxes - cmv - variable - input.expenses);
    cash = round2(cash + result - input.withdrawals);
    return { month: input.month, revenue, deductions, taxes, cmv, variable, expenses: round2(input.expenses), result, withdrawals: round2(input.withdrawals), cash };
  });
}
