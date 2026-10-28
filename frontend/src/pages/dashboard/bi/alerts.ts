import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, PackageX, TrendingDown, Wallet, type LucideIcon } from 'lucide-react';
import { getCurrentUserId } from '@/lib/api';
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
    return list;
  }, [scoreboard.data, crm.data, balance.data, balance.error]);

  return { alerts, loading: scoreboard.isPending || crm.isPending };
};

// ─── Leituras (por usuário, neste navegador) ──────────────────────────────────

const READ_EVENT = 'pharmacom:alerts-read';
const storageKey = () => `pharmacom:alerts-read:v1:${getCurrentUserId() || 'anon'}`;

const loadRead = (): Set<string> => {
  try {
    const raw = window.localStorage.getItem(storageKey());
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
};

const saveRead = (read: Set<string>) => {
  try {
    // Guarda só as últimas leituras para a lista não crescer sem fim.
    window.localStorage.setItem(storageKey(), JSON.stringify([...read].slice(-200)));
  } catch {
    // Armazenamento bloqueado: a leitura vale só até recarregar a página.
  }
  window.dispatchEvent(new Event(READ_EVENT));
};

/** Quais alertas o usuário marcou como lidos; sincroniza entre o sino e a Visão executiva. */
export const useAlertReads = () => {
  const [read, setRead] = useState<Set<string>>(loadRead);

  useEffect(() => {
    const sync = () => setRead(loadRead());
    window.addEventListener(READ_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(READ_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const markRead = useCallback((signatures: string[]) => {
    const next = loadRead();
    signatures.forEach((signature) => next.add(signature));
    saveRead(next);
  }, []);

  const isRead = useCallback((alert: AttentionAlert) => read.has(alert.signature), [read]);

  return { isRead, markRead };
};
