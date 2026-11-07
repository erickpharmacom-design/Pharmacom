import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Layers, SlidersHorizontal } from 'lucide-react';
import Button from '@/components/ui/Button';
import ModalShell from '@/components/ui/ModalShell';
import SideDrawer from '@/components/ui/SideDrawer';
import SearchInput from '@/components/ui/SearchInput';
import Tabs from '@/components/ui/Tabs';
import { GLASS_CARD, MODAL_BG } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import { Field } from '@/pages/finance/AccountDialogs';
import { DecimalInput } from '@/pages/purchases/PurchaseDialogs';
import { money, qty } from '@/pages/purchases/purchaseMath';
import { getCostLayers, getReplenishment, saveStockParams, type CostLayer, type ReplenishmentRow } from '@/services/purchases.service';

const br = (iso: string) => iso.split('-').reverse().join('/');
const SOURCE_LABEL: Record<CostLayer['source'], string> = {
  opening: 'Estoque de abertura',
  purchase: 'Compra',
  return: 'Devolução',
  adjustment: 'Ajuste de entrada'
};

const ParamsDialog = ({ row, onClose, onSaved }: { row: ReplenishmentRow | null; onClose: () => void; onSaved: () => void }) => {
  const [safety, setSafety] = useState<number | null>(null);
  const [coverage, setCoverage] = useState<number | null>(null);
  const [minOrder, setMinOrder] = useState<number | null>(null);
  const [multiple, setMultiple] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!row) return;
    setSafety(row.safetyStock);
    setCoverage(row.coverageDays);
    setMinOrder(row.minOrder);
    setMultiple(row.orderMultiple);
  }, [row]);
  const save = async () => {
    if (!row) return;
    setBusy(true);
    try {
      await saveStockParams(row.productId, {
        safetyStock: safety,
        coverageDays: coverage === null ? null : Math.max(1, Math.round(coverage)),
        minOrder: minOrder || null,
        orderMultiple: multiple || null
      });
      toast.success('Parâmetros salvos.');
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalShell open={row !== null} title={row ? `Reposição · ${row.name}` : 'Reposição'} onClose={onClose} panelClassName={MODAL_BG}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Estoque de segurança" hint="Unidades que nunca devem faltar">
            <DecimalInput value={safety} onChange={setSafety} placeholder="0" />
          </Field>
          <Field label="Cobertura alvo (dias)" hint="Sem valor: 30 dias">
            <DecimalInput value={coverage} onChange={setCoverage} placeholder="30" />
          </Field>
          <Field label="Pedido mínimo" hint="Unidades por compra">
            <DecimalInput value={minOrder} onChange={setMinOrder} placeholder="—" />
          </Field>
          <Field label="Múltiplo de compra" hint="Ex.: caixa com 12">
            <DecimalInput value={multiple} onChange={setMultiple} placeholder="1" />
          </Field>
        </div>
        {row && (
          <p className="text-[12.5px] text-text-muted">
            Prazo de entrega do fornecedor: {row.leadTimeDays != null ? `${row.leadTimeDays} dias` : 'não informado (conta como 0)'}. O prazo fica no cadastro do fornecedor, em Compras → Fornecedores e freteiros.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar'}
          </Button>
        </div>
      </div>
    </ModalShell>
  );
};

const LayersDrawer = ({ row, onClose }: { row: ReplenishmentRow | null; onClose: () => void }) => {
  const query = useQuery({ queryKey: ['inventory', 'layers', row?.productId], queryFn: () => getCostLayers(row!.productId), enabled: row !== null });
  const open = (query.data ?? []).filter((layer) => layer.remaining > 0);
  const used = (query.data ?? []).filter((layer) => layer.remaining <= 0);
  return (
    <SideDrawer open={row !== null} onClose={onClose} title="Custo por compra (PEPS)" panelClassName="w-[min(480px,100vw)]">
      {row && (
        <div className="space-y-5">
          <div>
            <span className="block text-[17px] font-semibold text-text-primary">{row.name}</span>
            <span className="mt-0.5 block text-[13px] text-text-secondary">
              A venda consome primeiro a camada mais antiga. Próximo custo a vender: {row.nextCost !== null ? money(row.nextCost) : '—'}.
            </span>
          </div>
          {query.isPending ? (
            <div className="h-32 animate-pulse rounded-xl bg-white/[0.04]" />
          ) : (
            <>
              <section>
                <h4 className="mb-2 text-[14px] font-semibold text-text-primary">Em estoque · {money(row.stockValue)}</h4>
                {open.length === 0 ? (
                  <p className="text-[13px] text-text-muted">Nenhuma camada com saldo.</p>
                ) : (
                  <ul className={clsx('divide-y divide-white/[0.06]', GLASS_CARD)}>
                    {open.map((layer, index) => (
                      <li key={layer.id} className="flex justify-between gap-3 px-3 py-2.5 text-[13px]">
                        <span>
                          <span className="block text-text-primary">
                            {index === 0 ? 'Próxima · ' : ''}
                            {SOURCE_LABEL[layer.source]}
                            {layer.purchaseOrderId ? ` #${layer.purchaseOrderId}` : ''}
                          </span>
                          <span className="text-[12px] text-text-muted">
                            {layer.source === 'opening' ? 'Custo do cadastro na virada' : br(layer.layerDate)} · {qty(layer.remaining)} de {qty(layer.quantity)} un
                          </span>
                        </span>
                        <span className="shrink-0 font-medium tabular-nums text-text-primary">{money(layer.unitCost)}/un</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              {used.length > 0 && (
                <section>
                  <h4 className="mb-2 text-[14px] font-semibold text-text-primary">Já vendidas</h4>
                  <ul className={clsx('divide-y divide-white/[0.06]', GLASS_CARD)}>
                    {used.map((layer) => (
                      <li key={layer.id} className="flex justify-between gap-3 px-3 py-2 text-[12.5px] text-text-secondary">
                        <span>
                          {SOURCE_LABEL[layer.source]}
                          {layer.purchaseOrderId ? ` #${layer.purchaseOrderId}` : ''} · {qty(layer.quantity)} un
                        </span>
                        <span className="tabular-nums">{money(layer.unitCost)}/un</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </SideDrawer>
  );
};

/** Reposição (RN-106 a RN-108): valor do estoque a custo, em trânsito e compra sugerida. */
const ReplenishmentPanel = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const query = useQuery({ queryKey: ['inventory', 'replenishment'], queryFn: getReplenishment, staleTime: 60_000 });
  const data = query.data;
  const [tab, setTab] = useState<'buy' | 'all'>('buy');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<ReplenishmentRow | null>(null);
  const [layers, setLayers] = useState<ReplenishmentRow | null>(null);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.products ?? [])
      .filter((row) => (tab === 'buy' ? row.suggested > 0 : row.available > 0 || row.inTransit > 0 || row.sold30d > 0))
      .filter((row) => !term || row.name.toLowerCase().includes(term) || row.code.toLowerCase().includes(term))
      .sort((left, right) => (tab === 'buy' ? right.suggested - left.suggested : right.stockValue - left.stockValue));
  }, [data, tab, search]);

  const inTransitUnits = (data?.products ?? []).reduce((sum, row) => sum + row.inTransit, 0);

  return (
    <section className="min-w-0 space-y-4" aria-labelledby="replenishment-title">
      <div>
        <h2 id="replenishment-title" className="text-[15px] font-semibold text-text-primary">
          Reposição e valor do estoque
        </h2>
        <p className="mt-0.5 text-[13px] text-text-secondary">
          Consumo dos últimos 30 dias, prazo do fornecedor e o que já está em trânsito. Valor pelo custo de cada compra (PEPS).
        </p>
      </div>

      {query.isPending ? (
        <div className={clsx('h-40 animate-pulse', GLASS_CARD)} />
      ) : !data ? (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{query.error instanceof Error ? query.error.message : 'Falha ao carregar a reposição.'}</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className={clsx('p-4', GLASS_CARD)}>
              <span className="block text-[12.5px] text-text-muted">Valor do estoque a custo</span>
              <span className="mt-1 block text-[20px] font-semibold tabular-nums text-text-primary">{money(data.stockValue)}</span>
            </div>
            <div className={clsx('p-4', GLASS_CARD)}>
              <span className="block text-[12.5px] text-text-muted">Comprar agora</span>
              <span className={clsx('mt-1 block text-[20px] font-semibold tabular-nums', data.toBuy ? 'text-warn' : 'text-text-primary')}>
                {data.toBuy} {data.toBuy === 1 ? 'produto' : 'produtos'}
              </span>
            </div>
            <div className={clsx('p-4', GLASS_CARD)}>
              <span className="block text-[12.5px] text-text-muted">Em trânsito</span>
              <span className="mt-1 block text-[20px] font-semibold tabular-nums text-text-primary">{qty(inTransitUnits)} un</span>
            </div>
          </div>
          {data.flaggedItems > 0 && (
            <p className="rounded-xl bg-warn/10 px-3 py-2 text-[13px] text-warn">
              {data.flaggedItems} {data.flaggedItems === 1 ? 'item vendido saiu' : 'itens vendidos saíram'} sem estoque registrado e usaram o custo do cadastro. Confira o estoque desses produtos.
            </p>
          )}

          <Tabs
            value={tab}
            onChange={(value) => setTab(value as 'buy' | 'all')}
            items={[
              { value: 'buy', label: 'Comprar agora', count: data.toBuy },
              { value: 'all', label: 'Todos com movimento' }
            ]}
            rightSlot={<SearchInput placeholder="Buscar produto" value={search} onChange={(event) => setSearch(event.target.value)} />}
          />

          {rows.length === 0 ? (
            <p className={clsx('px-4 py-6 text-center text-[13.5px] text-text-secondary', GLASS_CARD)}>
              {tab === 'buy' ? 'Nenhum produto abaixo do ponto de reposição.' : 'Nenhum produto encontrado.'}
            </p>
          ) : (
            <div className={clsx('overflow-x-auto', GLASS_CARD)}>
              <table className="w-full min-w-[860px] text-[13px]">
                <thead className="text-left text-[12px] text-text-muted">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Produto</th>
                    <th className="px-2 py-2.5 text-right font-medium">Disponível</th>
                    <th className="px-2 py-2.5 text-right font-medium">Em trânsito</th>
                    <th className="px-2 py-2.5 text-right font-medium">Consumo/dia</th>
                    <th className="px-2 py-2.5 text-right font-medium">Ponto de reposição</th>
                    <th className="px-2 py-2.5 text-right font-medium">Sugerido</th>
                    <th className="px-2 py-2.5 text-right font-medium">Valor a custo</th>
                    <th className="w-20" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {rows.map((row) => (
                    <tr key={row.productId}>
                      <td className="px-3 py-2.5">
                        <span className="block max-w-[280px] truncate text-text-primary">{row.name}</span>
                        <span className="text-[11.5px] text-text-muted">
                          {row.supplierName ?? 'Sem fornecedor'} · {row.missingLeadTime ? 'sem prazo' : `prazo ${row.leadTimeDays} dias`}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-text-primary">{qty(row.available)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-text-secondary">{row.inTransit ? qty(row.inTransit) : '—'}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-text-secondary">{row.dailyUsage ? qty(row.dailyUsage) : '—'}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-text-secondary">{row.reorderPoint ? qty(row.reorderPoint) : '—'}</td>
                      <td className={clsx('px-2 py-2.5 text-right font-semibold tabular-nums', row.suggested ? 'text-warn' : 'text-text-muted')}>
                        {row.suggested ? qty(row.suggested) : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-text-primary">{money(row.stockValue)}</td>
                      <td className="px-2 py-2.5">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" iconOnly aria-label="Custo por compra" title="Custo por compra (PEPS)" onClick={() => setLayers(row)}>
                            <Layers className="h-4 w-4" />
                          </Button>
                          {can('inventory', 'edit') && (
                            <Button variant="ghost" size="sm" iconOnly aria-label="Parâmetros de reposição" title="Parâmetros de reposição" onClick={() => setEditing(row)}>
                              <SlidersHorizontal className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <ParamsDialog
        row={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void queryClient.invalidateQueries({ queryKey: ['inventory', 'replenishment'] });
        }}
      />
      <LayersDrawer row={layers} onClose={() => setLayers(null)} />
    </section>
  );
};

export default ReplenishmentPanel;
