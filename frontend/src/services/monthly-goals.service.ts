import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';

export interface MonthlyGoal {
  /** "2026-11" */
  month: string;
  revenueGoal: number;
}

/** Uma alteração da meta (o banco registra todas, inclusive as feitas fora do painel). */
export interface GoalChange {
  id: number;
  month: string;
  /** null: a meta foi criada nesta alteração. */
  oldRevenueGoal: number | null;
  /** null: a meta foi apagada nesta alteração. */
  newRevenueGoal: number | null;
  changedBy: string;
  /** ISO em UTC. */
  changedAt: string;
  /** Faturado no mês da meta até a hora da alteração. */
  revenueAtChange: number;
}

export interface GoalSuggestion {
  kind: string;
  label: string;
  value: number;
  /** Faturamento de onde a sugestão saiu. */
  base: number;
}

export interface MonthlyGoalsOverview {
  goals: MonthlyGoal[];
  changes: GoalChange[];
  suggestions: GoalSuggestion[];
}

const post = async (path: string, body: unknown, fallbackError: string) => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(getErrorMessage(data) || fallbackError);
  return data;
};

const n = (value: unknown) => Number(value ?? 0) || 0;
const nOrNull = (value: unknown) => (value === null || value === undefined ? null : n(value));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);

const readOverview = (data: Record<string, unknown> | null): MonthlyGoalsOverview => ({
  goals: rows(data?.goals).map((row) => ({ month: String(row.month ?? ''), revenueGoal: n(row.revenue_goal) })),
  changes: rows(data?.changes).map((row) => ({
    id: n(row.id),
    month: String(row.month ?? ''),
    oldRevenueGoal: nOrNull(row.old_revenue_goal),
    newRevenueGoal: nOrNull(row.new_revenue_goal),
    changedBy: String(row.changed_by ?? ''),
    changedAt: String(row.changed_at ?? ''),
    revenueAtChange: n(row.revenue_at_change),
  })),
  suggestions: rows(data?.suggestions).map((row) => ({
    kind: String(row.kind ?? ''),
    label: String(row.label ?? ''),
    value: n(row.value),
    base: n(row.base),
  })),
});

/** Metas cadastradas, histórico de alterações e sugestões para o mês informado. */
export const getMonthlyGoals = async (month: string): Promise<MonthlyGoalsOverview> =>
  readOverview(await post('/dashboard/get_monthly_goals', { month }, 'Falha ao carregar as metas.'));

/** revenueGoal null remove a meta do mês. */
export const saveMonthlyGoal = async ({ month, revenueGoal }: { month: string; revenueGoal: number | null }) =>
  readOverview(await post('/dashboard/save_monthly_goal', { month, revenue_goal: revenueGoal }, 'Falha ao salvar a meta.'));
