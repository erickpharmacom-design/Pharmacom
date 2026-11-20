import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { Download, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import ModalShell from '@/components/ui/ModalShell';
import SearchInput from '@/components/ui/SearchInput';
import { getProductsCatalog } from '@/services/products.service';
import { GLASS_DIVIDER, MODAL_BG } from '@/styles/glass';
import type { Product } from '@/types/domain';
import { downloadSheets } from './excelExport';
import { brl, num } from './format';

type Situation = 'all' | 'in_stock' | 'out' | 'below_min';
type Status = 'active' | 'inactive' | 'all';

const NO_BRAND = '__none__';

const SITUATIONS: Array<{ id: Situation; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'in_stock', label: 'Com estoque' },
  { id: 'out', label: 'Sem estoque' },
  { id: 'below_min', label: 'No mínimo ou abaixo' }
];
const STATUSES: Array<{ id: Status; label: string }> = [
  { id: 'active', label: 'Ativos' },
  { id: 'inactive', label: 'Inativos' },
  { id: 'all', label: 'Todos' }
];

const chipCls = (active: boolean) =>
  clsx(
    'inline-flex h-8 items-center rounded-lg border px-3 text-[13px] transition-colors',
    active ? 'border-primary/40 bg-primary/[0.10] text-text-primary' : 'border-white/[0.08] text-text-secondary hover:border-white/[0.16] hover:text-text-primary'
  );

const normalize = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const stockOf = (product: Product) => Math.max(0, Number(product.stock) || 0);
const minimumOf = (product: Product) => Number(product.minimumStock) || 0;
const situationOf = (product: Product) =>
  stockOf(product) <= 0 ? 'Sem estoque' : minimumOf(product) > 0 && stockOf(product) <= minimumOf(product) ? 'No mínimo ou abaixo' : 'Ok';

/** Saldo atual dos produtos em Excel, com filtros de marca, grupo, situação do estoque e status. */
const StockExportDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const products = useQuery({ queryKey: ['products', 'catalog', 'stock-export'], queryFn: () => getProductsCatalog({ force: true }), enabled: open, staleTime: 60_000 });
  const [search, setSearch] = useState('');
  const [brands, setBrands] = useState<Set<string>>(new Set());
  const [groups, setGroups] = useState<Set<string>>(new Set());
  const [situation, setSituation] = useState<Situation>('all');
  const [status, setStatus] = useState<Status>('active');
  const [generating, setGenerating] = useState(false);

  const all = useMemo(() => (products.data ?? []).filter((product) => !product.isService), [products.data]);
  const brandOptions = useMemo(
    () => [...new Set(all.map((product) => product.brand || NO_BRAND))].sort((a, b) => (a === NO_BRAND ? 1 : b === NO_BRAND ? -1 : a.localeCompare(b, 'pt-BR'))),
    [all]
  );
  const groupOptions = useMemo(() => [...new Set(all.map((product) => product.groupName).filter((name): name is string => Boolean(name)))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [all]);

  const selected = useMemo(() => {
    const term = normalize(search.trim());
    return all
      .filter((product) => {
        if (status !== 'all' && (status === 'active') !== (product.status === 'ativo')) return false;
        if (brands.size && !brands.has(product.brand || NO_BRAND)) return false;
        if (groups.size && !groups.has(product.groupName ?? '')) return false;
        const stock = stockOf(product);
        if (situation === 'in_stock' && stock <= 0) return false;
        if (situation === 'out' && stock > 0) return false;
        if (situation === 'below_min' && !(minimumOf(product) > 0 && stock <= minimumOf(product))) return false;
        return !term || normalize(`${product.name} ${product.code} ${product.barcode ?? ''}`).includes(term);
      })
      .sort((a, b) => (a.brand ?? '').localeCompare(b.brand ?? '', 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR'));
  }, [all, search, brands, groups, situation, status]);

  const units = selected.reduce((sum, product) => sum + stockOf(product), 0);
  const costValue = selected.reduce((sum, product) => sum + stockOf(product) * (product.costPrice ?? 0), 0);

  const toggle = (set: Set<string>, value: string) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  const download = async () => {
    if (!selected.length || generating) return;
    setGenerating(true);
    try {
      const saleValue = selected.reduce((sum, product) => sum + stockOf(product) * (product.price ?? 0), 0);
      await downloadSheets(`saldo-produtos-${new Date().toISOString().slice(0, 10)}.xlsx`, [
        {
          name: 'Saldo de produtos',
          columns: [
            { label: 'Código', width: 14 },
            { label: 'Produto', width: 40 },
            { label: 'Marca', width: 20 },
            { label: 'Grupo', width: 18 },
            { label: 'Saldo', kind: 'number', width: 10 },
            { label: 'Mínimo', kind: 'number', width: 10 },
            { label: 'Situação', width: 18 },
            { label: 'Custo unit.', kind: 'money' },
            { label: 'Valor em estoque (custo)', kind: 'money', width: 22 },
            { label: 'Preço de venda', kind: 'money' },
            { label: 'Valor em estoque (venda)', kind: 'money', width: 22 },
            { label: 'Status', width: 10 }
          ],
          rows: [
            ...selected.map((product) => {
              const stock = stockOf(product);
              return [
                product.code,
                product.name,
                product.brand ?? '',
                product.groupName ?? '',
                stock,
                minimumOf(product) || null,
                situationOf(product),
                product.costPrice ?? null,
                stock * (product.costPrice ?? 0),
                product.price ?? null,
                stock * (product.price ?? 0),
                product.status === 'ativo' ? 'Ativo' : 'Inativo'
              ];
            }),
            ['Total', `${selected.length} produtos`, null, null, units, null, null, null, costValue, null, saleValue, null]
          ]
        }
      ]);
      toast.success('Planilha gerada', { description: `${num(selected.length)} produtos · ${num(units)} unidades` });
      onClose();
    } catch (error) {
      toast.error('Não foi possível gerar a planilha', { description: error instanceof Error ? error.message : 'Tente novamente.' });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} title="Saldo dos produtos" panelClassName={`w-[min(720px,96vw)] ${MODAL_BG}`}>
      <div className="space-y-5">
        <p className="-mt-2 text-[13px] text-text-secondary">Estoque de agora, com custo e preço de venda. Escolha os filtros e baixe em Excel.</p>

        {products.isPending ? (
          <p className="flex items-center gap-2 py-6 text-[13px] text-text-secondary">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando produtos…
          </p>
        ) : products.error && !products.data ? (
          <p className="py-6 text-[13px] text-danger">Não foi possível carregar os produtos.</p>
        ) : (
          <>
            <SearchInput value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome, código ou código de barras" />

            <section className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 w-20 text-[12.5px] text-text-secondary">Estoque</span>
                {SITUATIONS.map((option) => (
                  <button key={option.id} type="button" aria-pressed={situation === option.id} onClick={() => setSituation(option.id)} className={chipCls(situation === option.id)}>
                    {option.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 w-20 text-[12.5px] text-text-secondary">Status</span>
                {STATUSES.map((option) => (
                  <button key={option.id} type="button" aria-pressed={status === option.id} onClick={() => setStatus(option.id)} className={chipCls(status === option.id)}>
                    {option.label}
                  </button>
                ))}
              </div>
              {brandOptions.length > 1 && (
                <div className="flex items-start gap-1.5">
                  <span className="mr-1 mt-1.5 w-20 shrink-0 text-[12.5px] text-text-secondary">Marca</span>
                  <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                    {brandOptions.map((option) => (
                      <button key={option} type="button" aria-pressed={brands.has(option)} onClick={() => setBrands((set) => toggle(set, option))} className={chipCls(brands.has(option))}>
                        {option === NO_BRAND ? 'Sem marca' : option}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {groupOptions.length > 1 && (
                <div className="flex items-start gap-1.5">
                  <span className="mr-1 mt-1.5 w-20 shrink-0 text-[12.5px] text-text-secondary">Grupo</span>
                  <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                    {groupOptions.map((option) => (
                      <button key={option} type="button" aria-pressed={groups.has(option)} onClick={() => setGroups((set) => toggle(set, option))} className={chipCls(groups.has(option))}>
                        {option}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="text-[12px] text-text-muted">Marca e grupo: nenhum marcado = todos.</p>
            </section>
          </>
        )}

        <div className={clsx('flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between', GLASS_DIVIDER)}>
          <p className="text-[13px] tabular-nums text-text-secondary">
            {num(selected.length)} {selected.length === 1 ? 'produto' : 'produtos'} · {num(units)} un · {brl(costValue)} a custo
          </p>
          <button
            type="button"
            onClick={() => void download()}
            disabled={!selected.length || generating}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-on-primary transition hover:bg-primary-hover disabled:opacity-40"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {generating ? 'Gerando…' : 'Baixar planilha (.xlsx)'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

export default StockExportDialog;
