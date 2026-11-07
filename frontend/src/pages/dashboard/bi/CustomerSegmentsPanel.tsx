import clsx from 'clsx';
import { GLASS_DIVIDER } from '@/styles/glass';
import type { RfmSegment } from '@/services/analytics.service';
import { formatPhoneBR } from '@/utils/format';
import { errorMessage, useCustomerSegments } from '../dashboardQueries';
import { brl, brlCompact, num, pct, share } from './format';
import { EmptyState, ErrorState, Panel, PanelHeader, SkeletonBlock } from './ui';
import { INFO } from './glossary';

/** "2026-10-15" → "15/10/26". */
const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

export const SEGMENT_LABEL: Record<RfmSegment, { label: string; hint: string; dot: string }> = {
  loyal: { label: 'Fiéis', hint: '3+ pedidos, compraram nos últimos 60 dias', dot: 'bg-ok' },
  promising: { label: 'Promissores', hint: '2 pedidos, últimos 60 dias', dot: 'bg-primary' },
  new: { label: 'Novos', hint: '1 pedido, últimos 60 dias', dot: 'bg-primary/60' },
  at_risk: { label: 'Em risco', hint: '61 a 180 dias sem comprar', dot: 'bg-warn' },
  lost: { label: 'Perdidos', hint: 'mais de 180 dias sem comprar', dot: 'bg-danger' }
};

/** Clientes por recência, frequência e valor (RN-103), com a lista de quem está em risco. */
const CustomerSegmentsPanel = () => {
  const { data, error, isPending, refetch } = useCustomerSegments();

  if (isPending) return <SkeletonBlock height={320} />;
  if (error && !data) {
    return <ErrorState message={errorMessage(error, 'Falha ao carregar a classificação de clientes.')} onRetry={() => void refetch()} />;
  }
  if (!data || data.clients === 0) {
    return (
      <Panel>
        <PanelHeader title="Segmentos de clientes" info={INFO.rfm} />
        <EmptyState>Nenhum cliente com compra paga ainda.</EmptyState>
      </Panel>
    );
  }

  const totalRevenue = data.segments.reduce((sum, row) => sum + row.revenue, 0);

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <Panel>
        <PanelHeader title="Segmentos de clientes" subtitle={`${num(data.clients)} clientes com compra · todo o histórico`} info={INFO.rfm} />
        <ul className="space-y-2">
          {data.segments.map((row) => (
            <li key={row.segment} className="rounded-xl bg-background/60 px-3.5 py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="inline-flex min-w-0 items-center gap-2 text-[14px] font-medium text-text-primary">
                  <span className={clsx('h-2 w-2 shrink-0 rounded-full', SEGMENT_LABEL[row.segment].dot)} aria-hidden="true" />
                  {SEGMENT_LABEL[row.segment].label}
                </span>
                <span className="shrink-0 text-[14px] font-semibold tabular-nums text-text-primary">
                  {num(row.clients)}
                  <span className="ml-1 text-[12px] font-normal text-text-muted">{pct(share(row.clients, data.clients), 0)}</span>
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap justify-between gap-x-3 text-[12.5px] tabular-nums text-text-secondary">
                <span>{SEGMENT_LABEL[row.segment].hint}</span>
                <span>
                  {brlCompact(row.revenue)} ({pct(share(row.revenue, totalRevenue), 0)}) · lucro {brlCompact(row.profit)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel>
        <PanelHeader
          title="Clientes em risco"
          subtitle={`${num(data.segments.find((row) => row.segment === 'at_risk')?.clients ?? 0)} clientes · quem mais gastou primeiro · chame para recomprar`}
        />
        {data.atRisk.length === 0 ? (
          <EmptyState>Nenhum cliente em risco agora.</EmptyState>
        ) : (
          <div className="max-h-[440px] overflow-auto [scrollbar-width:thin]">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className={clsx('whitespace-nowrap border-b text-[12px] text-text-muted', GLASS_DIVIDER)}>
                  <th className="px-3 py-2 font-medium">Cliente</th>
                  <th className="px-3 py-2 text-right font-medium">Sem comprar</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Pedidos</th>
                  <th className="px-3 py-2 text-right font-medium">Gastou</th>
                  <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Lucro</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {data.atRisk.map((client) => (
                  <tr key={client.clientId} className={clsx('border-b last:border-b-0', GLASS_DIVIDER)}>
                    <td className="px-3 py-2">
                      <span className="block max-w-[220px] truncate font-medium text-text-primary">{client.name}</span>
                      <span className="block text-[12px] text-text-muted">
                        {client.phone ? formatPhoneBR(client.phone) : 'sem telefone'} · última {shortDate(client.lastPurchase)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-warn">{num(client.daysSinceLast)} dias</td>
                    <td className="hidden px-3 py-2 text-right text-text-secondary sm:table-cell">{num(client.orders)}</td>
                    <td className="px-3 py-2 text-right text-text-primary">{brl(client.revenue)}</td>
                    <td className="hidden px-3 py-2 text-right text-text-secondary sm:table-cell">{brl(client.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};

export default CustomerSegmentsPanel;
