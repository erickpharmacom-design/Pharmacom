import { useMemo, useState } from 'react';
import type { AbcClass } from '@/services/analytics.service';
import { errorMessage, useAbcCurve } from '../dashboardQueries';
import { brlCompact, num, pct } from './format';
import { HBarList, type SeriesTone } from './charts';
import { EmptyState, ErrorState, Panel, PanelHeader, SkeletonBlock, segmentCls } from './ui';
import { INFO } from './glossary';
import { useExportSheets } from './excelExport';

const TONE: Record<AbcClass, SeriesTone> = { A: 'primary', B: 'warn', C: 'muted' };
const LIMIT = 30;

/** "2026-08-10" → "10/08". */
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Curva ABC dos últimos 90 dias (RN-105): quais produtos fazem a maior parte da receita. */
const AbcCurvePanel = () => {
  const { data, error, isPending, refetch } = useAbcCurve();
  const [filter, setFilter] = useState<AbcClass>('A');

  const products = useMemo(() => (data?.products ?? []).filter((item) => item.abc === filter), [data, filter]);
  // Todas as classes, todos os produtos (a tela mostra uma classe e no máximo LIMIT).
  useExportSheets(
    'operation.abc',
    useMemo(
      () =>
        data
          ? [
              {
                name: 'Curva ABC',
                columns: [
                  { label: 'Classe', width: 8 },
                  { label: 'Produto', width: 40 },
                  { label: 'Marca', width: 20 },
                  { label: 'Unidades', kind: 'number' as const, width: 11 },
                  { label: 'Receita', kind: 'money' as const },
                  { label: '% da receita', kind: 'pct' as const, width: 12 },
                  { label: '% acumulado', kind: 'pct' as const, width: 12 }
                ],
                rows: data.products.map((item) => [item.abc, item.name, item.brand ?? '', item.units, item.revenue, item.sharePct, item.cumulativePct])
              },
              {
                name: 'Curva ABC - classes',
                columns: [
                  { label: 'Classe', width: 8 },
                  { label: 'Produtos', kind: 'int' as const, width: 10 },
                  { label: 'Receita', kind: 'money' as const },
                  { label: '% da receita', kind: 'pct' as const, width: 12 },
                  { label: 'Período', width: 26 }
                ],
                rows: data.classes.map((item) => [item.abc, item.products, item.revenue, item.sharePct, `${dm(data.startDate)} a ${dm(data.endDate)}`])
              }
            ]
          : null,
      [data]
    )
  );

  return (
    <Panel>
      <PanelHeader
        title="Curva ABC"
        subtitle={data ? `Receita dos últimos 90 dias · ${dm(data.startDate)} a ${dm(data.endDate)} · ${brlCompact(data.revenue)}` : 'Últimos 90 dias'}
        info={INFO.abcCurve}
        action={
          data && data.products.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Classe">
              {data.classes.map((item) => (
                <button
                  key={item.abc}
                  type="button"
                  role="radio"
                  aria-checked={filter === item.abc}
                  onClick={() => setFilter(item.abc)}
                  className={segmentCls(filter === item.abc)}
                >
                  {item.abc}
                  <span className="ml-1.5 tabular-nums text-text-muted">
                    {num(item.products)} · {pct(item.sharePct, 0)}
                  </span>
                </button>
              ))}
            </div>
          ) : undefined
        }
      />
      {isPending ? (
        <SkeletonBlock height={280} />
      ) : error && !data ? (
        <ErrorState message={errorMessage(error, 'Falha ao carregar a curva ABC.')} onRetry={() => void refetch()} />
      ) : !data || data.products.length === 0 ? (
        <EmptyState>Nenhuma venda paga nos últimos 90 dias.</EmptyState>
      ) : (
        <>
          <p className="mb-3 text-[12.5px] text-text-secondary">
            {filter === 'A'
              ? 'Classe A: os produtos que somam até 80% da receita. Não podem faltar.'
              : filter === 'B'
                ? 'Classe B: os produtos seguintes, até 95% da receita.'
                : 'Classe C: os 5% finais da receita. Candidatos a comprar menos.'}
          </p>
          <HBarList
            items={products.slice(0, LIMIT).map((item) => ({
              key: String(item.productId),
              label: item.brand ? `${item.name} · ${item.brand}` : item.name,
              value: item.revenue,
              valueLabel: brlCompact(item.revenue),
              tone: TONE[item.abc],
              detail: `${num(item.units)} un · ${pct(item.sharePct)} da receita · acumulado ${pct(item.cumulativePct, 0)}`
            }))}
            emptyLabel="Nenhum produto nesta classe."
          />
          {products.length > LIMIT && (
            <p className="mt-2 text-[12px] text-text-muted">
              Mostrando {num(LIMIT)} de {num(products.length)} produtos da classe {filter}.
            </p>
          )}
        </>
      )}
    </Panel>
  );
};

export default AbcCurvePanel;
