// Leitura do histórico da meta do mês: o que mudou, quando (antes, durante ou depois do mês) e se
// merece atenção. Lógica pura (sem imports de runtime), testada em tests/goalChanges.test.mjs.

export interface GoalChangeInput {
  /** "2026-11": mês da meta. */
  month: string;
  oldRevenueGoal: number | null;
  newRevenueGoal: number | null;
  changedBy: string;
  /** ISO. */
  changedAt: string;
  revenueAtChange: number;
}

export type GoalChangeKind = 'created' | 'raised' | 'lowered' | 'removed';
/** before: alterada antes do mês começar · during: no próprio mês · after: depois do mês fechado. */
export type GoalChangeTiming = 'before' | 'during' | 'after';
/** ok: sem ressalva · attention: vale olhar · alert: pode ser manipulação para bater a meta. */
export type GoalChangeLevel = 'ok' | 'attention' | 'alert';

export interface GoalChangeReading {
  kind: GoalChangeKind;
  timing: GoalChangeTiming;
  /** Variação do valor em %; null na criação ou remoção. */
  deltaPct: number | null;
  /** Quanto da meta anterior já tinha sido faturado na hora; null quando não havia meta. */
  progressOfOldPct: number | null;
  /** Feita fora do painel (direto no banco). */
  offPanel: boolean;
  level: GoalChangeLevel;
  /** Motivos do nível, em português; vazio quando ok. */
  reasons: string[];
}

export const OFF_PANEL_PREFIX = 'Fora do painel';

/** "2026-11" do instante, no fuso do navegador. */
const localMonth = (iso: string) => {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const pctLabel = (value: number) => `${Math.round(value)}%`;

export function readGoalChange(change: GoalChangeInput): GoalChangeReading {
  const { oldRevenueGoal: oldGoal, newRevenueGoal: newGoal } = change;
  const kind: GoalChangeKind =
    oldGoal === null ? 'created' : newGoal === null ? 'removed' : newGoal < oldGoal ? 'lowered' : 'raised';

  const changedMonth = localMonth(change.changedAt);
  const timing: GoalChangeTiming = changedMonth < change.month ? 'before' : changedMonth === change.month ? 'during' : 'after';

  const deltaPct = oldGoal !== null && newGoal !== null && oldGoal > 0 ? ((newGoal - oldGoal) / oldGoal) * 100 : null;
  const progressOfOldPct = oldGoal !== null && oldGoal > 0 ? (change.revenueAtChange / oldGoal) * 100 : null;
  const offPanel = change.changedBy.startsWith(OFF_PANEL_PREFIX);

  const reasons: string[] = [];
  let level: GoalChangeLevel = 'ok';
  const raise = (to: GoalChangeLevel, reason: string) => {
    reasons.push(reason);
    if (to === 'alert' || level === 'ok') level = to;
  };

  if (timing === 'after') {
    raise('alert', 'Alterada depois do mês fechado');
  } else if (timing === 'during' && (kind === 'lowered' || kind === 'removed')) {
    const progress = progressOfOldPct === null ? '' : ` com ${pctLabel(progressOfOldPct)} da meta anterior já faturado`;
    raise('alert', `${kind === 'lowered' ? 'Reduzida' : 'Removida'} no meio do mês${progress}`);
  } else if (timing === 'during' && kind === 'created' && change.revenueAtChange > 0) {
    raise('attention', 'Criada com o mês em andamento');
  }
  if (offPanel) raise('attention', 'Alterada fora do painel');

  return { kind, timing, deltaPct, progressOfOldPct, offPanel, level, reasons };
}
