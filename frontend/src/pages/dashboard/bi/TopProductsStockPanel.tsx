import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { errorMessage, useTopProductsStock } from '../dashboardQueries';
import { brlCompact, num } from './format';
import { periodLabel, type Period } from './period';
import { HBarList, type SeriesTone } from './charts';
import { ErrorState, Panel, PanelHeader, SkeletonBlock, segmentCls } from './ui';
import { useExportSheets } from './excelExport';
import { ATTENTION_DAYS, CRITICAL_DAYS, STOCK_STATUS_LABEL, stockStatus, type StockStatus } from './stockStatus';

const TONE: Record<StockStatus, SeriesTone> = { out: 'danger', critical: 'danger', attention: 'warn', ok: 'primary' };
const DOT: Record<StockStatus, string> = { out: 'bg-danger', critical: 'bg-danger', attention: 'bg-warn', ok: 'bg-primary' };

type Filter = 'all' | 'needs';

/** Mais vendidos do período com a situação do estoque: a cor da barra diz o que precisa de reposição. */
const TopProductsStockPanel = ({ period }: { period: Period }) => {
  const { data, error, isPending, refetch } = useTopProductsStock(period.startDate, period.endDate);
  const [filter, setFilter] = useState<Filter>('all');

  const items = useMemo(() => (data ?? []).map((item) => ({ ...item, status: stockStatus(item) })), [data]);
  const needs = items.filter((item) => item.status !== 'ok');
  // Exporta todos os produtos, qualquer que seja o filtro da tela.
  useExportSheets(
    'operation.topProducts',
    useMemo(
      () =>
        data
          ? [
              {
                name: 'Mais vendidos x estoque',
                columns: [
                  { label: 'Produto', width: 40 },
                  { label: 'Marca', width: 20 },
                  { label: 'Unidades vendidas', kind: 'number' as const, width: 17 },
                  { label: 'Faturamento', kind: 'money' as const },
                  { label: 'Estoque atual', kind: 'number' as const, width: 13 },
                  { label: 'Mínimo', kind: 'number' as const, width: 10 },
                  { label: 'Cobertura (dias)', kind: 'number' as const, width: 16 },
                  { label: 'Situação', width: 14 }
                ],
                rows: items.map((item) => [
                  item.name,
                  item.brand ?? '',
                  item.units,
                  item.revenue,
                  item.stock,
                  item.minimumStock,
                  item.stock > 0 ? item.coverageDays : null,
                  STOCK_STATUS_LABEL[item.status]
                ])
              }
            ]
          : null,
      [data, items]
    )
  );
  const visible = filter === 'needs' ? needs : items;

  return (
    <Panel>
      <PanelHeader
        title="Mais vendidos × estoque"
        subtitle={
          data
            ? `${periodLabel(period)} · ${needs.length ? `${num(needs.length)} de ${num(items.length)} precisam de atenção` : 'estoque ok para todos'}`
            : periodLabel(period)
        }
        info={`Os ${num(15)} produtos que mais venderam no período (unidades, vendas pagas), com o estoque de agora.\n\nCobertura = estoque ÷ média de vendas por dia nos últimos 30 dias.\n\nVermelho: esgotado, cobre menos de ${CRITICAL_DAYS} dias ou abaixo do mínimo.\nAmarelo: cobre menos de ${ATTENTION_DAYS} dias ou está perto do mínimo.`}
        action={
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1" role="radiogroup" aria-label="Filtrar produtos">
              {([
                { id: 'all' as const, label: 'Todos' },
                { id: 'needs' as const, label: `Precisam de atenção${needs.length ? ` (${needs.length})` : ''}` }
              ]).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={filter === option.id}
                  onClick={() => setFilter(option.id)}
                  className={segmentCls(filter === option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <Link to="/inventory" className="inline-flex items-center gap-0.5 text-[13px] font-medium text-primary hover:underline">
              Estoque <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        }
      />
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-text-secondary">
        {(['ok', 'attention', 'critical'] as StockStatus[]).map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${DOT[status]}`} aria-hidden="true" />
            {status === 'critical' ? 'Repor já / esgotado' : STOCK_STATUS_LABEL[status]}
          </span>
        ))}
      </div>
      {isPending ? (
        <SkeletonBlock height={320} />
      ) : error && !data ? (
        <ErrorState message={errorMessage(error, 'Falha ao carregar os produtos mais vendidos.')} onRetry={() => void refetch()} />
      ) : (
        <div className="grid grid-cols-1 gap-x-6 lg:grid-cols-2">
          {[visible.slice(0, Math.ceil(visible.length / 2)), visible.slice(Math.ceil(visible.length / 2))].map((column, index) =>
            column.length === 0 && index === 1 ? null : (
              <HBarList
                key={index}
                items={column.map((item) => ({
                  key: String(item.productId),
                  label: item.brand ? `${item.name} · ${item.brand}` : item.name,
                  value: item.units,
                  valueLabel: `${num(item.units)} un`,
                  tone: TONE[item.status],
                  detail: [
                    STOCK_STATUS_LABEL[item.status],
                    item.stock <= 0 ? 'sem estoque' : `estoque ${num(item.stock)}`,
                    item.stock > 0 && item.coverageDays !== null ? `cobre ${num(item.coverageDays)} dias` : null,
                    item.minimumStock > 0 ? `mínimo ${num(item.minimumStock)}` : null,
                    brlCompact(item.revenue)
                  ]
                    .filter(Boolean)
                    .join(' · ')
                }))}
                emptyLabel={filter === 'needs' ? 'Nenhum dos mais vendidos precisa de atenção.' : 'Nenhuma venda no período.'}
              />
            )
          )}
        </div>
      )}
    </Panel>
  );
};

export default TopProductsStockPanel;
