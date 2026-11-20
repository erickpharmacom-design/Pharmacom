import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import Tabs from '@/components/ui/Tabs';
import { MODAL_BG } from '@/styles/glass';
import { getProfitability, type ProfitLine } from '@/services/finance-reports.service';
import { errorMessage } from '../dashboardQueries';
import { brl, pct } from './format';
import { periodLabel, type Period } from './period';
import { ErrorState, Panel, PanelHeader, SkeletonBlock } from './ui';
import { useExportSheets, type ExportColumn, type ExportSheet } from './excelExport';

type View = 'products' | 'brands' | 'orders' | 'payments';

const INFO =
  'Quanto cada produto, marca, pedido e forma de pagamento deixa depois de devoluções, descontos, impostos e CMV.\n\nA receita de cada pedido (com frete) é repartida entre os itens pelo valor deles, então a soma bate com a receita bruta da DRE. Impostos pela alíquota efetiva do mês. Em pedidos e formas de pagamento, a etiqueta também sai.';

const qty = (value: number) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const br = (iso?: string) => (iso ? iso.split('-').reverse().join('/') : '');
const productList = (products: NonNullable<ProfitLine['products']>) => products.map((item) => `${qty(item.quantity)}× ${item.label}`).join(', ');

const LINE_COLUMNS: ExportColumn[] = [
  { label: 'Receita', kind: 'money' },
  { label: 'Devoluções', kind: 'money' },
  { label: 'Descontos', kind: 'money' },
  { label: 'Impostos', kind: 'money' },
  { label: 'CMV (custo)', kind: 'money' },
  { label: 'Contribuição', kind: 'money' },
  { label: 'Margem', kind: 'pct', width: 10 }
];
const lineValues = (line: ProfitLine) => [line.revenue, line.refunds, line.discounts, line.taxes, line.cmv, line.contribution, line.marginPct];

/** Planilhas da rentabilidade: produtos, marcas, pedidos, itens dos pedidos e formas de pagamento. */
const profitabilitySheets = (data: Awaited<ReturnType<typeof getProfitability>>): ExportSheet[] => [
  {
    name: 'Rentab. produtos',
    columns: [{ label: 'Produto', width: 40 }, { label: 'Marca', width: 20 }, { label: 'Qtd.', kind: 'number', width: 10 }, { label: 'Pedidos', kind: 'int', width: 10 }, { label: 'Custo unit.', kind: 'money' }, ...LINE_COLUMNS],
    rows: data.products.map((line) => [line.label, line.brand ?? '', line.quantity, line.orders, line.unitCost, ...lineValues(line)])
  },
  {
    name: 'Rentab. marcas',
    columns: [{ label: 'Marca', width: 20 }, { label: 'Pedidos', kind: 'int', width: 10 }, ...LINE_COLUMNS, { label: 'Produtos', width: 60 }],
    rows: data.brands.map((line) => [line.label, line.orders, ...lineValues(line), line.products ? productList(line.products) : ''])
  },
  {
    name: 'Rentab. pedidos',
    columns: [
      { label: 'Pedido', kind: 'int', width: 10 },
      { label: 'Data', kind: 'date', width: 12 },
      { label: 'Cliente', width: 28 },
      { label: 'Forma de pagamento', width: 18 },
      ...LINE_COLUMNS,
      { label: 'Etiqueta', kind: 'money' },
      { label: 'Resultado', kind: 'money' },
      { label: 'Produtos', width: 60 }
    ],
    rows: data.orders.map((line) => [Number(line.key), line.soldOn, line.label, line.paymentLabel, ...lineValues(line), line.labelCost ?? 0, line.result ?? line.contribution, line.products ? productList(line.products) : ''])
  },
  {
    name: 'Itens dos pedidos',
    columns: [
      { label: 'Pedido', kind: 'int', width: 10 },
      { label: 'Data', kind: 'date', width: 12 },
      { label: 'Cliente', width: 28 },
      { label: 'Produto', width: 40 },
      { label: 'Marca', width: 20 },
      { label: 'Qtd.', kind: 'number', width: 10 },
      { label: 'Valor', kind: 'money' },
      { label: 'Custo (CMV)', kind: 'money' },
      { label: 'Custo unit.', kind: 'money' }
    ],
    rows: data.orders.flatMap((line) =>
      (line.products ?? []).map((item) => [
        Number(line.key),
        line.soldOn,
        line.label,
        item.label,
        item.brand ?? '',
        item.quantity,
        item.value,
        item.cmv,
        item.cmv !== undefined && item.quantity > 0 ? item.cmv / item.quantity : null
      ])
    )
  },
  {
    name: 'Rentab. pagamentos',
    columns: [{ label: 'Forma de pagamento', width: 20 }, { label: 'Pedidos', kind: 'int', width: 10 }, ...LINE_COLUMNS, { label: 'Etiqueta', kind: 'money' }, { label: 'Resultado', kind: 'money' }],
    rows: data.payments.map((line) => [line.label, line.orders, ...lineValues(line), line.labelCost ?? 0, line.result ?? line.contribution])
  }
];

/** Produtos de uma marca, com a rentabilidade de cada um. */
const BrandProductsModal = ({ brand, products, onClose }: { brand: ProfitLine | null; products: ProfitLine[]; onClose: () => void }) => (
  <ModalShell open={brand !== null} onClose={onClose} title={brand?.label ?? ''} panelClassName={`w-[min(880px,96vw)] ${MODAL_BG}`}>
    {brand && (
      <div className="space-y-4">
        <p className="-mt-2 text-[13px] text-text-secondary">
          {products.length} {products.length === 1 ? 'produto' : 'produtos'} · {brand.orders} {brand.orders === 1 ? 'pedido' : 'pedidos'} · receita {brl(brand.revenue)} · contribuição{' '}
          {brl(brand.contribution)}
          {brand.marginPct !== null ? ` (${pct(brand.marginPct, 1)})` : ''}
        </p>
        <div className="-mx-1 max-h-[60vh] overflow-auto px-1">
          <table className="w-full min-w-[680px] text-[13px]">
            <thead className="sticky top-0 bg-background text-left text-[12px] text-text-muted">
              <tr>
                <th className="py-2 pr-3 font-medium">Produto</th>
                <th className="px-2 py-2 text-right font-medium">Qtd.</th>
                <th className="px-2 py-2 text-right font-medium">Receita</th>
                <th className="px-2 py-2 text-right font-medium">CMV</th>
                <th className="px-2 py-2 text-right font-medium">Custo unit.</th>
                <th className="px-2 py-2 text-right font-medium">Contribuição</th>
                <th className="py-2 pl-2 text-right font-medium">Margem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {products.map((line) => (
                <tr key={line.key}>
                  <td className="max-w-[300px] truncate py-2 pr-3 text-text-primary" title={line.label}>
                    {line.label}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{qty(line.quantity)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-text-primary">{brl(line.revenue)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.cmv)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{line.unitCost == null ? '—' : brl(line.unitCost)}</td>
                  <td className={clsx('px-2 py-2 text-right font-medium tabular-nums', line.contribution < 0 ? 'text-danger' : 'text-text-primary')}>{brl(line.contribution)}</td>
                  <td className={clsx('py-2 pl-2 text-right tabular-nums', line.marginPct !== null && line.marginPct < 0 ? 'text-danger' : 'text-text-secondary')}>
                    {line.marginPct === null ? '—' : pct(line.marginPct, 1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )}
  </ModalShell>
);

/** Rentabilidade por produto, marca, pedido e forma de pagamento (RN-100, RN-101). */
const ProfitabilityPanel = ({ period }: { period: Period }) => {
  const [view, setView] = useState<View>('products');
  const [showAll, setShowAll] = useState(false);
  const [openBrand, setOpenBrand] = useState<ProfitLine | null>(null);
  const query = useQuery({
    queryKey: ['finance', 'profitability', period.startDate, period.endDate],
    queryFn: () => getProfitability(period.startDate, period.endDate),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000
  });
  const data = query.data;
  const lines: ProfitLine[] = useMemo(() => (data ? data[view] : []), [data, view]);
  const shown = showAll ? lines : lines.slice(0, 15);
  const withResult = view === 'orders' || view === 'payments';
  const mismatch = data && Math.abs(data.totals.revenue - data.dreGrossRevenue) > 0.05;
  const brandProducts = useMemo(
    () => (data && openBrand ? data.products.filter((line) => (line.brand ?? 'Sem marca') === openBrand.key) : []),
    [data, openBrand]
  );
  useExportSheets('finance.profitability', useMemo(() => (data ? profitabilitySheets(data) : null), [data]));

  return (
    <Panel>
      <PanelHeader
        title="Rentabilidade"
        subtitle="Contribuição depois de devoluções, descontos, impostos e CMV"
        info={INFO}
        action={<span className="rounded-lg bg-white/[0.04] px-2.5 py-1 text-[12.5px] tabular-nums text-text-secondary">{periodLabel(period)}</span>}
      />
      {query.isPending ? (
        <SkeletonBlock height={260} />
      ) : !data ? (
        <ErrorState message={errorMessage(query.error, 'Falha ao carregar a rentabilidade.')} onRetry={() => void query.refetch()} />
      ) : (
        <div className="space-y-3">
          <Tabs
            dense
            value={view}
            onChange={(value) => {
              setView(value as View);
              setShowAll(false);
            }}
            items={[
              { value: 'products', label: 'Produtos', count: data.products.length },
              { value: 'brands', label: 'Marcas', count: data.brands.length },
              { value: 'orders', label: 'Pedidos', count: data.ordersCount },
              { value: 'payments', label: 'Forma de pagamento', count: data.payments.length }
            ]}
            rightSlot={
              <span className="text-[12.5px] text-text-muted">
                Receita {brl(data.totals.revenue)} · contribuição {brl(data.totals.contribution)}
                {data.totals.marginPct !== null ? ` (${pct(data.totals.marginPct, 1)})` : ''}
              </span>
            }
          />
          {mismatch && <p className="text-[12px] text-warn">A soma não bateu com a receita bruta da DRE ({brl(data.dreGrossRevenue)}). Avise o suporte.</p>}
          {lines.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-text-muted">Nenhuma venda paga no período.</p>
          ) : (
            <div className="-mx-1 overflow-x-auto px-1">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead className="text-left text-[12px] text-text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-medium">{view === 'orders' ? 'Pedido' : view === 'payments' ? 'Forma' : view === 'brands' ? 'Marca' : 'Produto'}</th>
                    {view === 'products' && <th className="px-2 py-2 font-medium">Marca</th>}
                    <th className="px-2 py-2 text-right font-medium">{view === 'products' ? 'Qtd.' : 'Pedidos'}</th>
                    <th className="px-2 py-2 text-right font-medium">Receita</th>
                    <th className="px-2 py-2 text-right font-medium">Dev. e desc.</th>
                    <th className="px-2 py-2 text-right font-medium">Impostos</th>
                    <th className="px-2 py-2 text-right font-medium">CMV</th>
                    {view === 'products' && <th className="px-2 py-2 text-right font-medium">Custo unit.</th>}
                    {withResult && <th className="px-2 py-2 text-right font-medium">Etiqueta</th>}
                    <th className="px-2 py-2 text-right font-medium">{withResult ? 'Resultado' : 'Contribuição'}</th>
                    <th className="py-2 pl-2 text-right font-medium">Margem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {shown.map((line) => {
                    const value = withResult ? line.result ?? line.contribution : line.contribution;
                    return (
                      <tr key={line.key}>
                        <td className="max-w-[280px] py-2 pr-3">
                          {view === 'brands' ? (
                            <button
                              type="button"
                              onClick={() => setOpenBrand(line)}
                              className="inline-flex max-w-full items-center gap-1 text-left text-text-primary hover:text-primary"
                              title="Ver os produtos da marca"
                            >
                              <span className="truncate">{line.label}</span>
                              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
                            </button>
                          ) : (
                            <span className="block truncate text-text-primary">{view === 'orders' ? `#${line.key} · ${line.label}` : line.label}</span>
                          )}
                          {view === 'orders' && (
                            <span className="block text-[11.5px] text-text-muted">
                              {br(line.soldOn)} · {line.paymentLabel}
                            </span>
                          )}
                          {view === 'orders' && line.products && line.products.length > 0 && (
                            <span className="block truncate text-[11.5px] text-text-muted" title={productList(line.products)}>
                              {productList(line.products)}
                            </span>
                          )}
                        </td>
                        {view === 'products' && <td className="max-w-[160px] truncate px-2 py-2 text-text-secondary">{line.brand ?? '—'}</td>}
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{view === 'products' ? qty(line.quantity) : line.orders}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-primary">{brl(line.revenue)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.refunds + line.discounts)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.taxes)}</td>
                        <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.cmv)}</td>
                        {view === 'products' && (
                          <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{line.unitCost == null ? '—' : brl(line.unitCost)}</td>
                        )}
                        {withResult && <td className="px-2 py-2 text-right tabular-nums text-text-secondary">{brl(line.labelCost ?? 0)}</td>}
                        <td className={clsx('px-2 py-2 text-right font-medium tabular-nums', value < 0 ? 'text-danger' : 'text-text-primary')}>{brl(value)}</td>
                        <td className={clsx('py-2 pl-2 text-right tabular-nums', line.marginPct !== null && line.marginPct < 0 ? 'text-danger' : 'text-text-secondary')}>
                          {line.marginPct === null ? '—' : pct(line.marginPct, 1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {lines.length > 15 && (
            <button type="button" onClick={() => setShowAll((value) => !value)} className="text-[12.5px] font-medium text-primary hover:underline">
              {showAll ? 'Mostrar menos' : `Mostrar todos (${lines.length}${view === 'orders' && data.ordersCount > lines.length ? ` de ${data.ordersCount}` : ''})`}
            </button>
          )}
        </div>
      )}
      <BrandProductsModal brand={openBrand} products={brandProducts} onClose={() => setOpenBrand(null)} />
    </Panel>
  );
};

export default ProfitabilityPanel;
