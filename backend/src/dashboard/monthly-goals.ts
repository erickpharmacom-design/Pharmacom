import type { Pool } from 'pg';

export interface MonthlyGoal {
  /** "2026-11" */
  month: string;
  revenue_goal: number;
}

/** Uma alteração da meta, como o gatilho do banco registrou. */
export interface GoalChange {
  id: number;
  month: string;
  /** null: a meta foi criada nesta alteração. */
  old_revenue_goal: number | null;
  /** null: a meta foi apagada nesta alteração. */
  new_revenue_goal: number | null;
  changed_by: string;
  changed_at: string;
  /** Faturado no mês da meta até a hora da alteração. */
  revenue_at_change: number;
}

export interface MonthRevenue {
  /** "2026-10" */
  month: string;
  revenue: number;
}

export type GoalSuggestionKind = 'last_month' | 'last_month_growth' | 'average_3m' | 'same_month_last_year' | 'best_month';

export interface GoalSuggestion {
  kind: GoalSuggestionKind;
  label: string;
  /** Valor sugerido, arredondado para cima em R$ 1.000. */
  value: number;
  /** Faturamento de onde a sugestão saiu, sem arredondar. */
  base: number;
  /** Mês (ou primeiro mês) usado como base. */
  base_month: string;
}

export interface MonthlyGoalsOverview {
  goals: MonthlyGoal[];
  changes: GoalChange[];
  suggestions: GoalSuggestion[];
}

export const GROWTH_PCT = 10;

/** "2026-11" ± n meses. */
export const addMonths = (month: string, delta: number) => {
  const [year, mon] = month.split('-').map(Number);
  const index = year * 12 + (mon - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
};

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const shortMonth = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]}/${month.slice(2, 4)}`;

const roundUpThousand = (value: number) => Math.ceil(value / 1000) * 1000;

/**
 * Sugestões de meta para o mês, a partir do faturamento dos meses já fechados (antes do mês atual
 * e antes do mês da meta). Sem histórico, não sugere nada. Valores iguais aparecem uma vez só.
 */
export function buildGoalSuggestions(targetMonth: string, currentMonth: string, revenue: MonthRevenue[]): GoalSuggestion[] {
  const limit = targetMonth < currentMonth ? targetMonth : currentMonth;
  const byMonth = new Map(revenue.filter((row) => row.month < limit && row.revenue > 0).map((row) => [row.month, row.revenue]));
  const lastClosed = addMonths(limit, -1);
  const suggestions: GoalSuggestion[] = [];
  const add = (kind: GoalSuggestionKind, label: string, base: number | undefined, baseMonth: string, factor = 1) => {
    if (!base) return;
    suggestions.push({ kind, label, value: roundUpThousand(base * factor), base: Math.round(base * 100) / 100, base_month: baseMonth });
  };

  const last = byMonth.get(lastClosed);
  add('last_month', `Igual a ${shortMonth(lastClosed)}`, last, lastClosed);
  add('last_month_growth', `${shortMonth(lastClosed)} + ${GROWTH_PCT}%`, last, lastClosed, 1 + GROWTH_PCT / 100);

  const last3 = [1, 2, 3].map((back) => byMonth.get(addMonths(limit, -back))).filter((value): value is number => !!value);
  if (last3.length === 3) {
    add('average_3m', 'Média dos últimos 3 meses', last3.reduce((sum, value) => sum + value, 0) / 3, addMonths(limit, -3));
  }

  const lastYear = addMonths(targetMonth, -12);
  add('same_month_last_year', `Igual a ${shortMonth(lastYear)}`, byMonth.get(lastYear), lastYear);

  const window = [...byMonth].filter(([month]) => month >= addMonths(limit, -12));
  const best = window.sort((a, b) => b[1] - a[1])[0];
  if (best) add('best_month', `Recorde: ${shortMonth(best[0])}`, best[1], best[0]);

  const seen = new Set<number>();
  return suggestions.filter((suggestion) => !seen.has(suggestion.value) && seen.add(suggestion.value));
}

export interface MonthlyGoalsRepository {
  monthlyGoals(): Promise<MonthlyGoal[]>;
  goalChanges(limit: number): Promise<GoalChange[]>;
  /** Faturamento (vendas pagas) por mês, a partir do mês informado. */
  revenueByMonth(fromMonth: string): Promise<MonthRevenue[]>;
  /** revenue_goal null apaga a meta do mês. */
  saveMonthlyGoal(month: string, revenueGoal: number | null, userId: string | null): Promise<void>;
}

export function createPgMonthlyGoalsRepository(db: Pick<Pool, 'query'>): MonthlyGoalsRepository {
  return {
    async monthlyGoals() {
      const { rows } = await db.query<MonthlyGoal>(
        `select to_char(goal_month, 'YYYY-MM') as month, revenue_goal::float8 as revenue_goal
           from orders.monthly_goals order by goal_month desc`,
      );
      return rows;
    },

    async goalChanges(limit) {
      const { rows } = await db.query<GoalChange>(
        `select id::int as id,
                to_char(goal_month, 'YYYY-MM') as month,
                old_revenue_goal::float8 as old_revenue_goal,
                new_revenue_goal::float8 as new_revenue_goal,
                changed_by,
                to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as changed_at,
                revenue_at_change::float8 as revenue_at_change
           from orders.monthly_goal_changes
          order by changed_at desc, id desc
          limit $1`,
        [limit],
      );
      return rows;
    },

    async revenueByMonth(fromMonth) {
      const { rows } = await db.query<MonthRevenue>(
        `select to_char(sale_date, 'YYYY-MM') as month, sum(total_amount)::float8 as revenue
           from orders.v_paid_sales
          where sale_date >= ($1 || '-01')::date
          group by 1
          order by 1`,
        [fromMonth],
      );
      return rows;
    },

    // hub.goal_changed_by vale só nesta transação: o gatilho do histórico lê dele quem alterou.
    // O CTE roda antes da gravação porque a linha gravada sai dele.
    async saveMonthlyGoal(month, revenueGoal, userId) {
      const who = `with who as (
                     select set_config('hub.goal_changed_by',
                                       coalesce((select email from sessions_hub.users where id::text = $2), $2, ''),
                                       true) as ok
                   )`;
      if (revenueGoal === null) {
        await db.query(
          `${who}
           delete from orders.monthly_goals
            where goal_month = ($1 || '-01')::date and exists (select 1 from who)`,
          [month, userId],
        );
        return;
      }
      await db.query(
        `${who}
         insert into orders.monthly_goals (goal_month, revenue_goal, updated_at)
         select ($1 || '-01')::date, $3, now() from who
         on conflict (goal_month) do update
           set revenue_goal = excluded.revenue_goal, updated_at = now()
           where monthly_goals.revenue_goal is distinct from excluded.revenue_goal`,
        [month, userId, revenueGoal],
      );
    },
  };
}
