import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, HandCoins, Landmark, PackageX, PiggyBank, Receipt, Target, TrendingDown, Wallet, type LucideIcon } from 'lucide-react';
import { getCurrentUserId } from '@/lib/api';
import { useAccess } from '@/hooks/useAccess';
import { getBudget, getExpenseAlerts } from '@/services/expenses.service';
import { getReceivableAlerts } from '@/services/receivables.service';
import { getCashAlerts, getResultAlerts } from '@/services/finance-reports.service';
import { categoryLabel, monthShort } from '@/pages/finance/expenses';
import { getAlertReads, markAlertsRead, SEED_SIGNATURE, type AlertReadItem, type AlertReadsState } from '@/services/alerts.service';
import { LOW_BALANCE } from '../MelhorEnvioBalanceCard';
import { useCrmIndicators, useMelhorEnvioBalance, useSalesScoreboard } from '../dashboardQueries';
import { brl, brlCompact, num, pct, share } from './format';
import { lastMonthsRange } from './period';

export interface AttentionAlert {
  key: string;
  /** Muda quando o alerta muda (ex.: 7 → 9 esgotados): volta a contar como não lido. */
  signature: string;
  icon: LucideIcon;
  label: string;
  detail: string;
  value: string;
  tone: 'danger' | 'warn';
  to?: string;
}

/** Pontos de atenção da operação, a partir dos dados que o Início já carrega (com cache). */
export const useAttentionAlerts = () => {
  const history = useMemo(() => lastMonthsRange(6), []);
  const scoreboard = useSalesScoreboard();
  const crm = useCrmIndicators(history.startDate, history.endDate);
  const balance = useMelhorEnvioBalance();
  // Financeiro: só para quem vê Despesas / Orçamento (RN-112).
  const { can, ready } = useAccess();
  const seesExpenses = ready && can('expenses');
  const seesBudget = ready && can('budget');
  const seesReceivables = ready && can('receivables');
  const fiado = useQuery({ queryKey: ['finance', 'receivable-alerts'], queryFn: getReceivableAlerts, enabled: seesReceivables, staleTime: 5 * 60_000 });
  const expenses = useQuery({ queryKey: ['finance', 'expense-alerts'], queryFn: getExpenseAlerts, enabled: seesExpenses, staleTime: 5 * 60_000 });
  const budget = useQuery({ queryKey: ['finance', 'budget', 'current'], queryFn: () => getBudget(), enabled: seesBudget, staleTime: 5 * 60_000 });
  // Metas (RN-112): margem/CAC/MER para quem vê a DRE; alertas de caixa só para quem vê o caixa.
  const seesDre = ready && can('dre');
  const seesCash = ready && can('cash');
  const resultAlerts = useQuery({ queryKey: ['finance', 'result-alerts'], queryFn: getResultAlerts, enabled: seesDre, staleTime: 10 * 60_000 });
  const cashAlerts = useQuery({ queryKey: ['finance', 'cash-alerts'], queryFn: getCashAlerts, enabled: seesCash, staleTime: 10 * 60_000 });

  const alerts = useMemo<AttentionAlert[]>(() => {
    const list: AttentionAlert[] = [];
    const board = scoreboard.data;
    const stock = crm.data?.stock;
    const payments = crm.data?.payments_quality;

    if (balance.data && balance.data.balance < LOW_BALANCE) {
      list.push({
        key: 'balance-low',
        signature: `balance-low:${Math.floor(balance.data.balance)}`,
        icon: Wallet,
        label: 'Saldo do Melhor Envio baixo',
        detail: 'Recarregue para não travar a geração de etiquetas',
        value: brl(balance.data.balance),
        tone: 'danger',
        to: '/dashboard?aba=operation'
      });
    } else if (balance.error && !balance.data) {
      list.push({
        key: 'balance-error',
        signature: 'balance-error',
        icon: Wallet,
        label: 'Saldo do Melhor Envio indisponível',
        detail: 'Confira a integração: sem saldo não há etiqueta',
        value: 'Verificar',
        tone: 'warn',
        to: '/dashboard?aba=operation'
      });
    }
    if (stock && stock.out_of_stock_selling > 0) {
      list.push({
        key: 'stock-out',
        signature: `stock-out:${stock.out_of_stock_selling}`,
        icon: PackageX,
        label: 'Produtos esgotados com demanda',
        detail: 'Venderam nos últimos 30 dias e estão sem estoque',
        value: num(stock.out_of_stock_selling),
        tone: 'danger',
        to: '/dashboard?aba=operation'
      });
    }
    if (stock && stock.below_minimum > 0) {
      list.push({
        key: 'stock-min',
        signature: `stock-min:${stock.below_minimum}`,
        icon: AlertTriangle,
        label: 'Produtos abaixo do estoque mínimo',
        detail: 'Abaixo do ponto de reposição cadastrado',
        value: num(stock.below_minimum),
        tone: 'warn',
        to: '/inventory'
      });
    }
    if (
      board &&
      board.monthly_goal.revenue_goal > 0 &&
      !board.monthly_goal.goal_beaten &&
      board.projection.run_rate_revenue < board.monthly_goal.revenue_goal
    ) {
      list.push({
        key: 'goal-pace',
        signature: `goal-pace:${board.reference.current_month}`,
        icon: TrendingDown,
        label: 'Ritmo abaixo da meta',
        detail: `Para bater a meta: ${brlCompact(board.monthly_goal.daily_pace_needed_to_goal)} por dia nos ${board.reference.days_remaining} dias restantes`,
        value: pct(share(board.projection.run_rate_revenue, board.monthly_goal.revenue_goal), 0),
        tone: 'warn',
        to: '/dashboard'
      });
    }
    if (payments && payments.disputed > 0) {
      list.push({
        key: 'chargeback',
        signature: `chargeback:${payments.disputed}`,
        icon: AlertTriangle,
        label: 'Chargebacks e disputas',
        detail: `${payments.disputed} disputa${payments.disputed !== 1 ? 's' : ''} nos últimos 6 meses`,
        value: pct(payments.chargeback_rate_pct, 2),
        tone: 'danger',
        to: '/dashboard?aba=operation'
      });
    }
    const overdue = seesExpenses ? expenses.data?.overdue : undefined;
    if (overdue && overdue.count > 0) {
      list.push({
        key: 'expenses-overdue',
        signature: `expenses-overdue:${overdue.count}:${Math.round(overdue.total)}`,
        icon: Receipt,
        label: 'Despesas vencidas',
        detail: `${overdue.count} despesa${overdue.count !== 1 ? 's' : ''} em aberto depois do vencimento`,
        value: brl(overdue.total),
        tone: 'danger',
        to: '/finance/expenses'
      });
    }
    // RN-36: fiado que vence hoje (um ponto por fiado, com telefone para ligar) e vencidos até receber.
    if (seesReceivables && fiado.data) {
      for (const item of fiado.data.dueToday) {
        list.push({
          key: `fiado-today-${item.saleOrderId}`,
          signature: `fiado-today:${item.saleOrderId}:${item.dueDate}`,
          icon: HandCoins,
          label: `Fiado vence hoje · ${item.clientName ?? 'Cliente'}`,
          detail: `Venda de ${item.saleDate.split('-').reverse().join('/')}${item.clientPhone ? ` · ligar ${item.clientPhone}` : ''}`,
          value: brl(item.openAmount),
          tone: 'warn',
          to: '/finance/receivables'
        });
      }
      const overdue = fiado.data.overdue;
      if (overdue.length > 0) {
        const total = overdue.reduce((sum, item) => sum + item.openAmount, 0);
        list.push({
          key: 'fiado-overdue',
          signature: `fiado-overdue:${overdue.map((item) => item.saleOrderId).join(',')}:${Math.round(total)}`,
          icon: HandCoins,
          label: 'Fiado vencido',
          detail: `${overdue.length} fiado${overdue.length !== 1 ? 's' : ''} sem receber: ${overdue.slice(0, 3).map((item) => item.clientName ?? 'cliente').join(', ')}${overdue.length > 3 ? '…' : ''}`,
          value: brl(total),
          tone: 'danger',
          to: '/finance/receivables'
        });
      }
    }
    const overBudget = seesBudget ? (budget.data?.lines ?? []).filter((line) => line.overBudget) : [];
    if (budget.data && overBudget.length > 0) {
      const names = overBudget.map((line) => categoryLabel(line.category));
      list.push({
        key: 'budget-over',
        signature: `budget-over:${budget.data.month}:${overBudget.map((line) => line.category).join(',')}`,
        icon: PiggyBank,
        label: 'Orçamento estourado',
        detail: `${names.join(', ')} acima de 100% em ${monthShort(budget.data.month)}`,
        value: pct(Math.max(...overBudget.map((line) => line.executionPct ?? 0)), 0),
        tone: 'warn',
        to: '/finance/budget'
      });
    }
    for (const alert of [...(seesCash ? cashAlerts.data ?? [] : []), ...(seesDre ? resultAlerts.data ?? [] : [])]) {
      list.push({
        key: `finance-${alert.key}`,
        signature: `finance:${alert.key}:${alert.value}`,
        icon: alert.to.startsWith('/finance/cash') ? Landmark : Target,
        label: alert.label,
        detail: alert.detail,
        value: alert.value,
        tone: alert.severity === 'danger' ? 'danger' : 'warn',
        to: alert.to
      });
    }
    return list;
  }, [scoreboard.data, crm.data, balance.data, balance.error, seesExpenses, expenses.data, seesBudget, budget.data, seesReceivables, fiado.data, seesCash, cashAlerts.data, seesDre, resultAlerts.data]);

  return {
    alerts,
    loading: scoreboard.isPending || crm.isPending,
    /** Todas as fontes responderam (com dado ou erro): a lista de alertas está completa. */
    settled:
      !scoreboard.isPending &&
      !crm.isPending &&
      !balance.isPending &&
      ready &&
      !(seesExpenses && expenses.isPending) &&
      !(seesBudget && budget.isPending) &&
      !(seesReceivables && fiado.isPending) &&
      !(seesCash && cashAlerts.isPending) &&
      !(seesDre && resultAlerts.isPending)
  };
};

// ─── Leituras (por usuário, no banco: valem em qualquer aparelho) ─────────────

const readsKey = (userId: string) => ['alert-reads', userId] as const;

const toItem = (alert: AttentionAlert): AlertReadItem => ({
  signature: alert.signature,
  label: alert.label,
  detail: alert.detail,
  value: alert.value
});

/**
 * Pontos que o usuário limpou (somem da tela) e o histórico deles; o sino e a Visão executiva
 * dividem o mesmo cache. Na primeira vez do usuário, tudo o que já está na tela começa limpo.
 */
export const useAlertReads = (alerts: AttentionAlert[], settled: boolean) => {
  const userId = getCurrentUserId() || 'anon';
  const queryClient = useQueryClient();
  const key = readsKey(userId);
  const reads = useQuery({ queryKey: key, queryFn: getAlertReads, staleTime: 60_000 });

  const { mutate } = useMutation({
    mutationFn: markAlertsRead,
    onMutate: async (items: AlertReadItem[]) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<AlertReadsState>(key);
      const now = new Date().toISOString();
      const marked = items.filter((item) => item.signature !== SEED_SIGNATURE);
      queryClient.setQueryData<AlertReadsState>(key, (current) => ({
        signatures: [...new Set([...(current?.signatures ?? []), ...marked.map((item) => item.signature)])],
        seeded: (current?.seeded ?? false) || items.some((item) => item.signature === SEED_SIGNATURE),
        history: [
          ...marked
            .filter((item) => item.label)
            .map((item) => ({ signature: item.signature, label: item.label!, detail: item.detail ?? null, value: item.value ?? null, readAt: now })),
          ...(current?.history ?? []).filter((entry) => !marked.some((item) => item.signature === entry.signature))
        ]
      }));
      return { previous };
    },
    onError: (_error, _items, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
    }
  });

  /** Limpa os pontos: somem da tela e vão para o histórico com o texto de agora. */
  const clear = useCallback((items: AttentionAlert[]) => {
    if (items.length) mutate(items.map(toItem));
  }, [mutate]);

  // Primeira vez: o que está na tela começa limpo (sem ir para o histórico), depois que todas as fontes responderam.
  const seeding = useRef(false);
  useEffect(() => {
    if (!reads.data || reads.data.seeded || !settled || seeding.current) return;
    seeding.current = true;
    mutate([{ signature: SEED_SIGNATURE }, ...alerts.map((alert) => ({ signature: alert.signature }))]);
  }, [reads.data, settled, alerts, mutate]);

  const read = useMemo(() => new Set(reads.data?.signatures ?? []), [reads.data]);
  // Sem a resposta do banco (ou antes da primeira marcação), nada aparece como pendente.
  const isRead = useCallback(
    (alert: AttentionAlert) => !reads.data || !reads.data.seeded || read.has(alert.signature),
    [reads.data, read]
  );

  return { isRead, clear, history: reads.data?.history ?? [] };
};
