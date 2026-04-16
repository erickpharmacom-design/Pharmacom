
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import StatCard from '@/components/ui/StatCard';
import ModalShell from '@/components/ui/ModalShell';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import { products, suppliers as mockSuppliers } from '@/mocks/products';
import {
  createProduct,
  createProductGroup,
  getProductGroupsCatalog,
  getProductsCatalog,
  ProductGroupOption
} from '@/services/products.service';
import { getSuppliers as getSuppliersCatalog } from '@/services/contacts.service';
import { getStockMovements } from '@/services/inventory.service';
import { Product, Supplier } from '@/types/domain';
import { formatCurrency } from '@/utils/format';

const labelCls = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]';
const inputCls = 'w-full min-w-0 rounded-lg border border-white/12 bg-surface/70 px-4 py-3 text-sm text-[#eef3f9] placeholder:text-[#8fa0b8] transition focus:border-primary/80 focus:outline-none focus:ring-4 focus:ring-primary/25 hover:border-white/25';
const selectCls = `${inputCls} themed-select appearance-none pr-11`;

type FormState = {
  code: string; barcode: string; name: string; productType: string; unitType: string; isService: boolean;
  costPrice: string; marginPercent: string; salePrice: string; minimumStock: string; notes: string; isActive: boolean;
  supplierId: string; groupId: string; imageUrl: string;
};

const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const getProductCost = (product: Product) =>
  Number.isFinite(product.costPrice) ? Number(product.costPrice) : product.price * (1 - product.margin);
const parseMoney = (v: string) => (v.replace(/\D/g, '') ? Number(v.replace(/\D/g, '')) / 100 : 0);
const formatMoney = (v: string) => {
  const d = v.replace(/\D/g, '');
  if (!d) return '';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(d) / 100);
};
const parseNum = (v: string) => {
  const n = Number(v.replace(/\s|%/g, '').replace(/\./g, '').replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
};
const normalizePercent = (v: string) => {
  const c = v.replace(/[^\d,]/g, '');
  if (!c) return '';
  const i = c.indexOf(',');
  if (i === -1) return c.replace(/^0+(?=\d)/, '') || '0';
  const int = (c.slice(0, i).replace(/,/g, '').replace(/^0+(?=\d)/, '') || '0');
  const dec = c.slice(i + 1).replace(/,/g, '').slice(0, 2);
  return `${int},${dec}`;
};

const initial = (): FormState => ({
  code: '', barcode: '', name: '', productType: '', unitType: '', isService: false,
  costPrice: 'R$ 0,00', marginPercent: '', salePrice: 'R$ 0,00', minimumStock: '', notes: '', isActive: true,
  supplierId: '', groupId: '', imageUrl: ''
});

const ProductsPage = () => {
  const [loading, setLoading] = useState(true);
  const [refreshingProducts, setRefreshingProducts] = useState(false);
  const [search, setSearch] = useState('');
  const [list, setList] = useState<Product[]>(products);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoPrice, setAutoPrice] = useState(true);
  const [customProductType, setCustomProductType] = useState(false);
  const [customUnitType, setCustomUnitType] = useState(false);
  const [supplierOptions, setSupplierOptions] = useState<Supplier[]>(mockSuppliers);
  const [form, setForm] = useState<FormState>(initial);
  const [apiGroups, setApiGroups] = useState<ProductGroupOption[]>([]);

  const [openGroupModal, setOpenGroupModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupSaving, setGroupSaving] = useState(false);
  const loadingProductsRef = useRef(false);

  const loadGroups = useCallback(async () => {
    try {
      const groups = await getProductGroupsCatalog();
      setApiGroups(groups);
      return groups;
    } catch {
      setApiGroups([]);
      return [] as ProductGroupOption[];
    }
  }, []);

  const loadSuppliers = useCallback(async () => {
    try {
      const suppliersResponse = await getSuppliersCatalog();
      setSupplierOptions(suppliersResponse);
      return suppliersResponse;
    } catch {
      setSupplierOptions(mockSuppliers);
      return mockSuppliers;
    }
  }, []);

  const loadProducts = useCallback(async () => {
    if (loadingProductsRef.current) return;
    loadingProductsRef.current = true;
    setRefreshingProducts(true);
    try {
      const [apiProducts, stockMovements] = await Promise.all([
        getProductsCatalog(),
        getStockMovements()
      ]);

      const movementTotals = new Map<string, number>();
      stockMovements.forEach((movement) => {
        const current = movementTotals.get(movement.productId) ?? 0;
        const absoluteQuantity = Math.abs(movement.quantity);

        if (movement.type === 'entrada') {
          movementTotals.set(movement.productId, current + absoluteQuantity);
          return;
        }

        if (movement.type === 'saida') {
          movementTotals.set(movement.productId, current - absoluteQuantity);
          return;
        }

        movementTotals.set(movement.productId, current + movement.quantity);
      });

      const syncedProducts = apiProducts.map((product) => {
        const movementQuantity = movementTotals.get(product.id);
        if (movementQuantity == null) {
          return { ...product, stock: Math.max(0, product.stock) };
        }
        return { ...product, stock: Math.max(0, movementQuantity) };
      });

      setList(syncedProducts);
    } catch {
      setList((current) => (current.length > 0 ? current : products));
    } finally {
      loadingProductsRef.current = false;
      setRefreshingProducts(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadGroups(), loadProducts(), loadSuppliers()]);
  }, [loadGroups, loadProducts, loadSuppliers]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void loadProducts();
    }, 10000);

    const onFocus = () => {
      void loadProducts();
    };

    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadProducts]);

  const groupOptions = useMemo(() => apiGroups.map((g) => ({ id: String(g.id), name: g.name })), [apiGroups]);
  const groupMap = useMemo(() => Object.fromEntries(groupOptions.map((g) => [g.id, g.name])), [groupOptions]);
  const supplierMap = useMemo(() => Object.fromEntries(supplierOptions.map((s) => [s.id, s.name])), [supplierOptions]);

  useEffect(() => {
    if (!open || form.groupId || groupOptions.length === 0) return;
    setForm((c) => ({ ...c, groupId: groupOptions[0].id }));
  }, [open, form.groupId, groupOptions]);

  useEffect(() => {
    if (!open || form.supplierId || supplierOptions.length === 0) return;
    setForm((c) => ({ ...c, supplierId: supplierOptions[0].id }));
  }, [open, form.supplierId, supplierOptions]);

  const stockValue = useMemo(
    () => list.reduce((acc, product) => acc + (Number.isFinite(product.price) ? product.price : 0), 0),
    [list]
  );
  const filtered = useMemo(() => list.filter((p) => {
    const n = normalize(search); if (!n) return true;
    return [p.name, p.code, supplierMap[p.supplierId] ?? ''].some((f) => normalize(f).includes(n));
  }), [list, search, supplierMap]);

  const setField = <K extends keyof FormState>(k: K, v: FormState[K]) => { setForm((c) => ({ ...c, [k]: v })); setError(null); };
  const recalcSale = (cost: string, margin: string) => formatMoney(String((parseMoney(cost) * (1 + parseNum(margin) / 100)) * 100));
  const closeModal = () => {
    setOpen(false);
    setForm(initial());
    setError(null);
    setAutoPrice(true);
    setSaving(false);
    setCustomProductType(false);
    setCustomUnitType(false);
  };

  const onCreate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    const code = form.code.trim().toUpperCase();
    const name = form.name.trim();
    const supplierMatch = supplierOptions.find((s) => normalize(s.id) === normalize(form.supplierId) || normalize(s.name) === normalize(form.supplierId));
    const groupMatch = groupOptions.find((g) => normalize(g.id) === normalize(form.groupId) || normalize(g.name) === normalize(form.groupId));
    const supplierId = Number(supplierMatch?.id ?? form.supplierId);
    const groupId = Number(groupMatch?.id ?? form.groupId);

    if (!code || !name) return setError('Preencha código e nome.');
    if (!Number.isInteger(supplierId)) return setError('Fornecedor inválido.');
    if (!Number.isInteger(groupId)) return setError('Grupo inválido.');

    setSaving(true);
    try {
      const cost = parseMoney(form.costPrice); const sale = parseMoney(form.salePrice); const min = Number(form.minimumStock || '0');
      await createProduct({
        code,
        barcode: form.barcode.trim() || null,
        name,
        product_type: form.productType.trim() || 'normal',
        unit_type: form.unitType.trim() || null,
        is_service: form.isService,
        cost_price: cost.toFixed(2),
        margin_percent: parseNum(form.marginPercent).toFixed(2),
        sale_price: sale.toFixed(2),
        minimum_stock: min.toFixed(3),
        notes: form.notes.trim() || null,
        is_active: form.isActive,
        supplier_id: supplierId,
        group_id: groupId,
        image_url: form.imageUrl.trim() || null
      });
      const next = list.length + 1;
      setList((c) => [{ id: `prd-${String(next).padStart(3, '0')}`, code, name, groupId: String(groupId), supplierId: String(supplierId), costPrice: cost, price: sale, margin: sale > 0 ? (sale - cost) / sale : 0, stock: Math.floor(min), status: form.isActive ? 'ativo' : 'inativo' }, ...c]);
      await Promise.all([loadGroups(), loadProducts()]);
      closeModal();
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error ? err.message : 'Não foi possível criar o produto.');
    }
  };
  const onCreateGroup = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (groupSaving) return;
    const name = groupName.trim();
    if (!name) return setGroupError('Informe o nome do grupo.');
    const duplicate = groupOptions.find((g) => normalize(g.name) === normalize(name));
    if (duplicate) {
      setField('groupId', duplicate.id);
      setOpenGroupModal(false);
      setGroupName('');
      setGroupDescription('');
      setGroupError(null);
      return;
    }
    setGroupSaving(true);
    setGroupError(null);
    try {
      const id = await createProductGroup({ name, description: groupDescription.trim() || undefined, isActive: true });
      setApiGroups((current) => {
        if (current.some((group) => String(group.id) === String(id))) return current;
        return [{ id, name, description: groupDescription.trim() || undefined, isActive: true }, ...current];
      });
      setField('groupId', String(id));
      setOpenGroupModal(false);
      setGroupName('');
      setGroupDescription('');
      void loadGroups();
    } catch (err) {
      setGroupError(err instanceof Error ? err.message : 'Falha ao criar grupo.');
    } finally {
      setGroupSaving(false);
    }
  };

  const actionBtn = (
    <button type="button" onClick={() => { closeModal(); setOpen(true); }} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 font-semibold text-background transition hover:bg-primary-dark">
      <Plus className="h-4 w-4" /> Novo produto
    </button>
  );

  if (loading) return <div className="space-y-6"><PageHeader title="Produtos" description="Controle completo do seu estoque" action={actionBtn} /><SectionCard><ListPageSkeleton loadingLabel="Carregando produtos..." /></SectionCard></div>;

  return (
    <div className="space-y-6">
      <PageHeader title="Produtos" description="Controle completo do seu estoque" action={actionBtn} />
      {refreshingProducts && !loading ? (
        <div className="text-xs text-text-secondary">Atualizando produtos...</div>
      ) : null}
      <div className="grid grid-cols-1 gap-4"><StatCard label="Valor total em produtos" value={formatCurrency(stockValue)} helper="Soma dos preços de venda" /></div>

      <SectionCard padded={false}>
        <div className="border-b border-white/5 p-4"><FilterBar searchPlaceholder="Buscar por nome, código ou fornecedor" searchValue={search} onSearchChange={setSearch} /></div>
        <div className="p-4"><DataTable data={filtered} stickyHeader maxBodyHeight="min(58vh, 34rem)" columns={[
          { key: 'name', header: 'Produto' },
          { key: 'code', header: 'Código' },
          { key: 'groupId', header: 'Grupo', render: (row) => groupMap[row.groupId] ?? row.groupId },
          { key: 'supplierId', header: 'Fornecedor', render: (row) => supplierMap[row.supplierId] ?? row.supplierId },
          { key: 'price', header: 'Preço de custo', align: 'right', render: (row) => formatCurrency(getProductCost(row)) },
          { key: 'salePrice', header: 'Preço de venda', align: 'right', render: (row) => formatCurrency(row.price) },
          { key: 'stock', header: 'Quantidade', align: 'right' }
        ]} /></div>
      </SectionCard>

      <ModalShell open={open} onClose={closeModal} title="Criar produto" panelClassName="h-[96dvh] w-[96vw] max-w-[96vw] border-[#223347] bg-[rgba(8,14,24,0.97)]">
        <form onSubmit={onCreate} className="space-y-8 pb-24 lg:pb-4">
          {error ? <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">{error}</div> : null}

          <section className="space-y-8">
            <div className="space-y-4 border-b border-white/10 pb-6">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#e3ebf7]">Identificação</p>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2"><span className={labelCls}>Código *</span><input className={inputCls} value={form.code} onChange={(e) => setField('code', e.target.value)} placeholder="Código do produto" /></label>
                <label className="space-y-2"><span className={labelCls}>Código de barras</span><input className={inputCls} value={form.barcode} onChange={(e) => setField('barcode', e.target.value)} placeholder="Código de barras" /></label>
                <label className="space-y-2 md:col-span-2"><span className={labelCls}>Nome *</span><input className={inputCls} value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="Nome do produto" /></label>
              </div>
            </div>

            <div className="space-y-4 border-b border-white/10 pb-6">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#e3ebf7]">Classificação</p>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2"><span className={labelCls}>Tipo de produto</span>{customProductType ? <input className={inputCls} value={form.productType} onChange={(e) => setField('productType', e.target.value)} placeholder="Digite o tipo" /> : <div className="relative"><select className={selectCls} value={form.productType} onChange={(e) => { if (e.target.value === '__other__') { setCustomProductType(true); setField('productType', ''); return; } setField('productType', e.target.value); }}><option value="">Selecione</option><option value="normal">normal</option><option value="composto">composto</option><option value="kit">kit</option><option value="__other__">Outro</option></select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" /></div>}</label>
                <label className="space-y-2"><span className={labelCls}>Unidade de medida</span>{customUnitType ? <input className={inputCls} value={form.unitType} onChange={(e) => setField('unitType', e.target.value)} placeholder="Digite a unidade" /> : <div className="relative"><select className={selectCls} value={form.unitType} onChange={(e) => { if (e.target.value === '__other__') { setCustomUnitType(true); setField('unitType', ''); return; } setField('unitType', e.target.value); }}><option value="">Selecione</option><option value="UN">UN</option><option value="ML">ML</option><option value="MG">MG</option><option value="CX">CX</option><option value="FR">FR</option><option value="__other__">Outro</option></select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" /></div>}</label>
                <label className="space-y-2"><span className={labelCls}>Fornecedor *</span><div className="relative"><select className={selectCls} value={form.supplierId} onChange={(e) => setField('supplierId', e.target.value)}><option value="">Selecione</option>{supplierOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" /></div></label>
                <label className="space-y-2"><span className={labelCls}>Grupo *</span><div className="flex items-center gap-2"><div className="relative flex-1"><select className={selectCls} value={form.groupId} onChange={(e) => setField('groupId', e.target.value)} disabled={groupOptions.length === 0}>{groupOptions.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" /></div><button type="button" onClick={() => setOpenGroupModal(true)} className="shrink-0 rounded-lg border border-primary/45 bg-primary/15 px-3 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-[#8fc8f8] transition hover:bg-primary/25">Novo grupo</button></div></label>
              </div>
            </div>

            <div className="space-y-4 rounded-2xl border border-[#365d80] bg-[linear-gradient(165deg,rgba(36,77,112,0.26),rgba(13,23,36,0.9))] p-5">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#eff6ff]">Preços e estoque</p>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2"><span className={labelCls}>Preço de custo *</span><input className={`${inputCls} bg-primary/10 border-primary/35`} type="text" inputMode="numeric" placeholder="R$ 0,00" value={form.costPrice} onChange={(e) => { const n = formatMoney(e.target.value); if (autoPrice) { setForm((c) => ({ ...c, costPrice: n, salePrice: recalcSale(n, c.marginPercent) })); setError(null); return; } setField('costPrice', n); }} /></label>
                <label className="space-y-2"><span className={labelCls}>Margem (%)</span><input className={`${inputCls} bg-primary/10 border-primary/35`} type="text" inputMode="decimal" placeholder="0,00" value={form.marginPercent} onChange={(e) => { const n = normalizePercent(e.target.value); if (autoPrice) { setForm((c) => ({ ...c, marginPercent: n, salePrice: recalcSale(c.costPrice, n) })); setError(null); return; } setField('marginPercent', n); }} onBlur={() => setField('marginPercent', form.marginPercent ? new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(parseNum(form.marginPercent)) : '')} /></label>
                <label className="space-y-2"><span className={labelCls}>Preço de venda *</span><input className={`${inputCls} bg-primary/10 border-primary/35`} type="text" inputMode="numeric" placeholder="R$ 0,00" value={form.salePrice} onChange={(e) => { setAutoPrice(false); setField('salePrice', formatMoney(e.target.value)); }} /></label>
                <label className="space-y-2"><span className={labelCls}>Estoque mínimo</span><input className={`${inputCls} bg-primary/10 border-primary/35`} type="text" placeholder="Quantidade" value={form.minimumStock} onChange={(e) => setField('minimumStock', e.target.value)} /></label>
              </div>
            </div>

            <div className="space-y-4">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#e3ebf7]">Extras</p>
              <div className="grid gap-4">
                <label className="space-y-2">
                  <span className={labelCls}>Link da imagem do produto</span>
                  <input
                    className={inputCls}
                    value={form.imageUrl}
                    onChange={(e) => setField('imageUrl', e.target.value)}
                    placeholder="URL da imagem"
                  />
                </label>
                <label className="space-y-2">
                  <span className={labelCls}>Notas internas (não visível ao cliente)</span>
                  <textarea
                    className={`${inputCls} min-h-[100px] resize-y`}
                    value={form.notes}
                    onChange={(e) => setField('notes', e.target.value)}
                    placeholder="Observações operacionais"
                  />
                </label>
              </div>
            </div>
          </section>

          <div className="sticky bottom-0 z-20 border-t border-white/10 bg-[rgba(8,14,24,0.96)] px-0 py-3 backdrop-blur-sm sm:static"><div className="flex flex-wrap justify-end gap-3"><button type="button" onClick={closeModal} className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white">Cancelar</button><button type="submit" disabled={saving} className="min-w-[170px] rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Criando produto...' : 'Criar produto'}</button></div></div>
        </form>
      </ModalShell>

      <ModalShell open={openGroupModal} onClose={() => { if (!groupSaving) { setOpenGroupModal(false); setGroupName(''); setGroupDescription(''); setGroupError(null); } }} title="Criar grupo" panelClassName="w-[min(560px,94vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]">
        <form onSubmit={onCreateGroup} className="space-y-5">
          {groupError ? (
            <div
              className={`rounded-xl px-4 py-3 text-sm ${
                groupError.toLowerCase().includes('sucesso')
                  ? 'border border-emerald-400/40 bg-emerald-500/10 text-emerald-100'
                  : 'border border-rose-400/40 bg-rose-500/10 text-rose-100'
              }`}
            >
              {groupError}
            </div>
          ) : null}
          <div className="space-y-2"><span className={labelCls}>Nome do grupo *</span><input className={inputCls} value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Ex.: Vitaminas" /></div>
          <div className="space-y-2"><span className={labelCls}>Descrição</span><textarea className={`${inputCls} min-h-[96px] resize-y`} value={groupDescription} onChange={(e) => setGroupDescription(e.target.value)} placeholder="Descrição opcional do grupo" /></div>
          <div className="flex justify-end gap-3"><button type="button" onClick={() => { if (!groupSaving) { setOpenGroupModal(false); setGroupName(''); setGroupDescription(''); setGroupError(null); } }} className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white">Cancelar</button><button type="submit" disabled={groupSaving} className="min-w-[140px] rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">{groupSaving ? 'Criando...' : 'Criar grupo'}</button></div>
        </form>
      </ModalShell>
    </div>
  );
};

export default ProductsPage;
