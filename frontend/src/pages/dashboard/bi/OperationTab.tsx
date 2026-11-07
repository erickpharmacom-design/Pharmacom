import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, ChevronRight, Wallet } from 'lucide-react';
import { GLASS_DIVIDER } from '@/styles/glass';
import { errorMessage, useMelhorEnvioBalance } from '../dashboardQueries';
import { LOW_BALANCE } from '../MelhorEnvioBalanceCard';
import { brl, brlCompact, num, pct } from './format';
import { periodLabel, type Period } from './period';
import { HBarList } from './charts';
import { Chip, EmptyState, ErrorState, InfoTip, KpiCard, Panel, PanelHeader, SkeletonBlock, SkeletonGrid } from './ui';
import { useCrmData } from './useCrmData';
import { INFO } from './glossary';
import TopProductsStockPanel from './TopProductsStockPanel';
import AbcCurvePanel from './AbcCurvePanel';

// Saldo em destaque, com o mesmo tamanho dos outros indicadores. Abaixo de R$ 100 fica vermelho.
const BalanceKpi = () => {
  const { data, error, isLoading } = useMelhorEnvioBalance();
  const low = data ? data.balance < LOW_BALANCE : false;
  const details = data
    ? [data.reserved ? `${brl(data.reserved)} reservado` : null, data.debts ? `${brl(data.debts)} em débito` : null].filter(Boolean).join(' · ')
    : '';
  const Icon = low ? AlertTriangle : Wallet;

  return (
    <div
      className={clsx(
        'flex min-w-0 items-start gap-3 rounded-xl border px-4 py-3.5 backdrop-blur-md',
        low ? 'border-danger/50 bg-danger/[0.1]' : 'border-primary/30 bg-primary/[0.07]'
      )}
      role={low ? 'alert' : undefined}
    >
      <span
        className={clsx(
          'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
          low ? 'bg-danger/15 text-danger' : 'bg-primary/15 text-primary'
        )}
      >
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[13px] text-text-secondary">
          <span className="truncate">Saldo Melhor Envio</span>
          <InfoTip text={`Saldo atual da conta que paga as etiquetas. Abaixo de ${brl(LOW_BALANCE)} fica em alerta.`} />
        </p>
        <p className={clsx('mt-1 truncate text-[22px] font-semibold leading-tight tabular-nums', low ? 'text-danger' : 'text-text-primary')}>
          {isLoading ? '…' : data ? brl(data.balance) : '—'}
        </p>
        <p className={clsx('mt-1.5 text-[12.5px] leading-snug', low ? 'font-medium text-danger' : 'text-text-muted')}>
          {error && !data
            ? errorMessage(error, 'Saldo indisponível.')
            : low
              ? 'Saldo baixo: recarregue já'
              : details || 'Disponível para etiquetas'}
        </p>
      </div>
    </div>
  );
};

const OperationTab = ({ period }: { period: Period }) => {
  const { current } = useCrmData(period);
  const data = current.data;

  const stockRisk = useMemo(() => {
    const items = data?.stock.critical ?? [];
    // Primeiro o que está zerado e vendendo; depois quem acaba antes.
    return [...items].sort((left, right) => {
      const leftOut = left.stock <= 0 && left.units_30d > 0 ? 0 : 1;
      const rightOut = right.stock <= 0 && right.units_30d > 0 ? 0 : 1;
      if (leftOut !== rightOut) return leftOut - rightOut;
      return (left.coverage_days ?? Number.POSITIVE_INFINITY) - (right.coverage_days ?? Number.POSITIVE_INFINITY) || right.units_30d - left.units_30d;
    });
  }, [data]);

  if (current.isPending) {
    return (
      <div className="space-y-4">
        <SkeletonGrid count={4} className="grid-cols-2 lg:grid-cols-4" />
        <SkeletonBlock height={280} />
      </div>
    );
  }
  if (!data) {
    return <ErrorState message={errorMessage(current.error, 'Falha ao carregar os indicadores de operação.')} onRetry={() => void current.refetch()} />;
  }

  const { logistics, payments_quality: payments, geo, totals, stock } = data;
  const slowestStates = [...logistics.by_state].sort((left, right) => right.avg_delivery_days - left.avg_delivery_days).slice(0, 8);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Prazo médio de entrega"
          info={INFO.deliveryTime}
          value={logistics.avg_delivery_days !== null ? `${num(logistics.avg_delivery_days, 1)} dias` : '—'}
          helper={`${num(logistics.delivered_orders)} entregues de ${num(logistics.shipped_orders)} enviados`}
        />
        <KpiCard
          label="Frete por pedido"
          info={INFO.shippingPerOrder}
          value={totals.orders > 0 ? brl(totals.shipping_total / totals.orders) : '—'}
          helper={`${brlCompact(totals.shipping_total)} em fretes`}
        />
        <KpiCard
          label="Chargebacks"
          info={INFO.chargebacks}
          value={pct(payments.chargeback_rate_pct, 2)}
          tone={payments.disputed > 0 ? 'bad' : 'default'}
          helper={`${num(payments.disputed)} disputas · ${num(payments.refunded)} reembolsos em ${num(payments.total_transactions)} transações`}
        />
        <BalanceKpi />
      </div>

      <TopProductsStockPanel period={period} />

      <AbcCurvePanel />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="Vendas por estado" subtitle={periodLabel(period)} />
          <HBarList
            items={geo.by_state.slice(0, 10).map((state) => ({
              key: state.uf,
              label: state.uf,
              value: state.revenue,
              valueLabel: brlCompact(state.revenue),
              detail: `${num(state.orders)} pedidos · ${num(state.clients)} clientes · ticket ${brlCompact(state.avg_ticket)}`
            }))}
            emptyLabel="Nenhuma venda com estado informado no período."
          />
        </Panel>
        <Panel>
          <PanelHeader title="Top cidades" subtitle={periodLabel(period)} />
          <HBarList
            items={geo.by_city.slice(0, 10).map((city) => ({
              key: `${city.city}-${city.uf}`,
              label: `${city.city} · ${city.uf}`,
              value: city.revenue,
              valueLabel: brlCompact(city.revenue),
              detail: `${num(city.orders)} pedidos · ${num(city.clients)} clientes`
            }))}
            emptyLabel="Nenhuma venda com cidade informada no período."
          />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Panel>
          <PanelHeader title="Prazo de entrega por estado" subtitle="Estados mais lentos primeiro" />
          <HBarList
            items={slowestStates.map((state) => ({
              key: state.uf,
              label: state.uf,
              value: state.avg_delivery_days,
              valueLabel: `${num(state.avg_delivery_days, 1)} dias`,
              tone: state.avg_delivery_days > (logistics.avg_delivery_days ?? Infinity) ? 'warn' : 'primary',
              detail: `${num(state.delivered_orders)} entregas`
            }))}
            emptyLabel="Nenhuma entrega concluída no período."
          />
        </Panel>

        <Panel className="flex flex-col">
          <PanelHeader
            title="Estoque em risco"
            subtitle={`${num(stock.out_of_stock_selling)} esgotados com demanda · ${num(stock.below_minimum)} abaixo do mínimo`}
            info={INFO.stockRisk}
            action={
              <Link to="/inventory" className="inline-flex items-center gap-0.5 text-[13px] font-medium text-primary hover:underline">
                Estoque <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {stockRisk.length === 0 ? (
            <EmptyState>Nenhum produto em risco.</EmptyState>
          ) : (
            // Ocupa toda a altura do cartão (que acompanha o painel ao lado), rolando por dentro.
            <div className="relative min-h-[360px] flex-1">
              <div className="absolute inset-0 overflow-auto [scrollbar-width:thin]">
              <table className="w-full min-w-[480px] text-sm">
                <thead className="sticky top-0 z-[1] bg-background bg-[linear-gradient(rgb(var(--c-contrast)/0.025),rgb(var(--c-contrast)/0.025))]">
                  <tr className={clsx('border-b text-right text-[12.5px] text-text-secondary', GLASS_DIVIDER)}>
                    <th className="py-2 pr-3 text-left font-normal">Produto</th>
                    <th className="py-2 pr-3 font-normal">Estoque</th>
                    <th className="py-2 pr-3 font-normal">Mínimo</th>
                    <th className="py-2 pr-3 font-normal">Vendas 30d</th>
                    <th className="py-2 font-normal">Cobertura</th>
                  </tr>
                </thead>
                <tbody>
                  {stockRisk.map((item) => {
                    const out = item.stock <= 0;
                    return (
                      <tr key={item.product_id} className={clsx('border-b text-right tabular-nums last:border-b-0', GLASS_DIVIDER)}>
                        <td className="max-w-[16rem] py-2.5 pr-3 text-left">
                          <p className="truncate text-text-primary">{item.name}</p>
                          {item.brand && <p className="truncate text-[12px] text-text-muted">{item.brand}</p>}
                        </td>
                        <td className="py-2.5 pr-3">
                          {out ? <Chip className="bg-danger/10 text-danger">Esgotado</Chip> : <span className="text-text-primary">{num(item.stock)}</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-text-secondary">{num(item.minimum_stock)}</td>
                        <td className="py-2.5 pr-3 text-text-secondary">{num(item.units_30d)}</td>
                        <td className={clsx('py-2.5', !out && item.coverage_days !== null && item.coverage_days < 7 ? 'text-warn' : 'text-text-secondary')}>
                          {out ? '—' : item.coverage_days !== null ? `${num(item.coverage_days)} dias` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};

export default OperationTab;
