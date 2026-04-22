
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Pencil, Plus } from 'lucide-react';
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
  getProductsCatalogPage,
  ProductGroupOption,
  updateProduct
} from '@/services/products.service';
import { getSuppliers as getSuppliersCatalog } from '@/services/contacts.service';
import { getStockMovements } from '@/services/inventory.service';
import { Product, Supplier } from '@/types/domain';
import { formatCurrency } from '@/utils/format';

const labelCls = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]';
const inputCls = 'w-full min-w-0 rounded-lg border border-white/12 bg-surface/70 px-4 py-3 text-sm text-[#eef3f9] placeholder:text-[#8fa0b8] transition focus:border-primary/80 focus:outline-none focus:ring-4 focus:ring-primary/25 hover:border-white/25';
const selectCls = `${inputCls} themed-select appearance-none pr-11`;
const PRODUCTS_PAGE_SIZE = 120;
const DEFAULT_PRODUCT_TYPES = new Set(['normal', 'composto', 'kit']);
const DEFAULT_UNIT_TYPES = new Set(['UN', 'ML', 'MG', 'CX', 'FR']);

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
const formatPercentInput = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number.isFinite(value) ? value : 0);

const initial = (): FormState => ({
  code: '', barcode: '', name: '', productType: '', unitType: '', isService: false,
  costPrice: 'R$ 0,00', marginPercent: '', salePrice: 'R$ 0,00', minimumStock: '', notes: '', isActive: true,
  supplierId: '', groupId: '', imageUrl: ''
});

const ProductsPage = () => {
  const [loading, setLoading] = useState(true);
  const [refreshingProducts, setRefreshingProducts] = useState(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [hasMoreProducts, setHasMoreProducts] = useState(true);
  const [search, setSearch] = useState('');
  const [list, setList] = useState<Product[]>(products);
  const [open, setOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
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
  const hasMoreProductsRef = useRef(true);
  const nextProductsPageRef = useRef(0);
  const loadedProductIdsRef = useRef<Set<string>>(new Set(products.map((item) => item.id)));
  const stockTotalsRef = useRef<Map<string, number>>(new Map());
  const stockTotalsLoadedRef = useRef(false);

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

  const resetProductsPagination = useCallback(() => {
    hasMoreProductsRef.current = true;
    nextProductsPageRef.current = 0;
    setHasMoreProducts(true);
  }, []);

  const loadProducts = useCallback(async ({ reset = false }: { reset?: boolean } = {}) => {
    if (loadingProductsRef.current) return;
    if (!reset && !hasMoreProductsRef.current) return;

    loadingProductsRef.current = true;
    if (reset) {
      setRefreshingProducts(true);
    } else {
      setLoadingMoreProducts(true);
    }

    try {
      if (reset || !stockTotalsLoadedRef.current) {
        const stockMovements = await getStockMovements();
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
        stockTotalsRef.current = movementTotals;
        stockTotalsLoadedRef.current = true;
      }

      const pageToLoad = reset ? 0 : nextProductsPageRef.current;
      const response = await getProductsCatalogPage({
        offset: pageToLoad * PRODUCTS_PAGE_SIZE,
        limit: PRODUCTS_PAGE_SIZE
      });

      const syncedProducts = response.items.map((product) => {
        const movementQuantity = stockTotalsRef.current.get(product.id);
        if (movementQuantity == null) {
          return { ...product, stock: Math.max(0, product.stock) };
        }
        return { ...product, stock: Math.max(0, movementQuantity) };
      });

      let newUniqueProducts = 0;
      if (reset) {
        setList(syncedProducts);
        loadedProductIdsRef.current = new Set(syncedProducts.map((item) => item.id));
        newUniqueProducts = syncedProducts.length;
      } else {
        const knownIds = loadedProductIdsRef.current;
        syncedProducts.forEach((item) => {
          if (!knownIds.has(item.id)) {
            newUniqueProducts += 1;
          }
          knownIds.add(item.id);
        });

        setList((current) => {
          const byId = new Map(current.map((item) => [item.id, item]));
          syncedProducts.forEach((item) => byId.set(item.id, item));
          return Array.from(byId.values());
        });
      }

      const received = syncedProducts.length;
      // Some backends enforce a maximum page size lower than requested.
      // Keep paginating while we still receive data and discover new ids.
      const hasMore = received > 0 && newUniqueProducts > 0;
      hasMoreProductsRef.current = hasMore;
      nextProductsPageRef.current = pageToLoad + 1;
      setHasMoreProducts(hasMore);
    } catch {
      if (reset) {
        setList((current) => {
          const fallback = current.length > 0 ? current : products;
          loadedProductIdsRef.current = new Set(fallback.map((item) => item.id));
          return fallback;
        });
      }
      hasMoreProductsRef.current = false;
      setHasMoreProducts(false);
    } finally {
      loadingProductsRef.current = false;
      setLoadingMoreProducts(false);
      setRefreshingProducts(false);
      setLoading(false);
    }
  }, []);

  const refreshProducts = useCallback(() => {
    resetProductsPagination();
    void loadProducts({ reset: true });
  }, [loadProducts, resetProductsPagination]);

  useEffect(() => {
    void Promise.all([
      loadGroups(),
      loadProducts({ reset: true }),
      loadSuppliers()
    ]);
  }, [loadGroups, loadProducts, loadSuppliers]);

  useEffect(() => {
    const intervalId = window.setInterval(refreshProducts, 60000);
    const onFocus = () => {
      refreshProducts();
    };

    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshProducts]);

  const groupOptions = useMemo(() => apiGroups.map((g) => ({ id: String(g.id).trim(), name: g.name })), [apiGroups]);
  const activeSupplierOptions = useMemo(
    () => supplierOptions.filter((supplier) => supplier.isActive !== false),
    [supplierOptions]
  );
  const groupMap = useMemo(() => {
    const entries: Record<string, string> = {};
    for (const group of groupOptions) {
      const normalizedId = String(group.id).trim();
      if (!normalizedId) continue;
      entries[normalizedId] = group.name;
      const numericId = Number(normalizedId);
      if (Number.isFinite(numericId)) {
        entries[String(numericId)] = group.name;
      }
    }
    return entries;
  }, [groupOptions]);
  const supplierMap = useMemo(() => Object.fromEntries(supplierOptions.map((s) => [s.id, s.name])), [supplierOptions]);

  useEffect(() => {
    if (!open || form.groupId || groupOptions.length === 0) return;
    setForm((c) => ({ ...c, groupId: groupOptions[0].id }));
  }, [open, form.groupId, groupOptions]);

  useEffect(() => {
    if (!open || form.supplierId || activeSupplierOptions.length === 0) return;
    setForm((c) => ({ ...c, supplierId: activeSupplierOptions[0].id }));
  }, [open, form.supplierId, activeSupplierOptions]);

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
    setEditingProductId(null);
    setForm(initial());
    setError(null);
    setAutoPrice(true);
    setSaving(false);
    setCustomProductType(false);
    setCustomUnitType(false);
  };

  const openCreateModal = () => {
    closeModal();
    setOpen(true);
  };

  const openEditModal = (product: Product) => {
    const resolvedProductType = (product.productType || '').trim();
    const resolvedUnitType = (product.unitType || '').trim();

    setEditingProductId(product.id);
    setOpen(true);
    setError(null);
    setSaving(false);
    setCustomProductType(
      Boolean(resolvedProductType) && !DEFAULT_PRODUCT_TYPES.has(resolvedProductType.toLowerCase())
    );
    setCustomUnitType(
      Boolean(resolvedUnitType) && !DEFAULT_UNIT_TYPES.has(resolvedUnitType.toUpperCase())
    );
    setAutoPrice(false);
    setForm({
      code: product.code || '',
      barcode: product.barcode || '',
      name: product.name || '',
      productType: resolvedProductType,
      unitType: resolvedUnitType,
      isService: product.isService ?? false,
      costPrice: formatMoney(String(Math.round(getProductCost(product) * 100))),
      marginPercent: formatPercentInput((product.margin || 0) * 100),
      salePrice: formatMoney(String(Math.round((product.price || 0) * 100))),
      minimumStock: String(Number.isFinite(product.minimumStock) ? product.minimumStock : product.stock ?? 0),
      notes: product.notes || '',
      isActive: product.status !== 'inativo',
      supplierId: product.supplierId || '',
      groupId: product.groupId || '',
      imageUrl: product.imageUrl || ''
    });
  };

  const onCreate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;
    const code = form.code.trim().toUpperCase();
    const name = form.name.trim();
    const supplierMatch = activeSupplierOptions.find((s) => normalize(s.id) === normalize(form.supplierId) || normalize(s.name) === normalize(form.supplierId));
    const groupMatch = groupOptions.find((g) => normalize(g.id) === normalize(form.groupId) || normalize(g.name) === normalize(form.groupId));
    const supplierId = Number(supplierMatch?.id ?? form.supplierId);
    const groupId = Number(groupMatch?.id ?? form.groupId);

    if (!code || !name) return setError('Preencha código e nome.');
    if (!Number.isInteger(supplierId)) return setError('Fornecedor inválido.');
    if (!Number.isInteger(groupId)) return setError('Grupo inválido.');

    setSaving(true);
    try {
      const cost = parseMoney(form.costPrice); const sale = parseMoney(form.salePrice); const min = Number(form.minimumStock || '0');
      if (editingProductId) {
        const parsedProductId = Number(editingProductId);
        if (!Number.isInteger(parsedProductId)) {
          throw new Error('ID de produto inválido para edição.');
        }

        await updateProduct({
          id: parsedProductId,
          code,
          name,
          barcode: form.barcode.trim() || null,
          product_type: form.productType.trim() || null,
          unit_type: form.unitType.trim() || null,
          is_service: form.isService,
          cost_price: cost,
          margin_percent: parseNum(form.marginPercent),
          supplier_id: supplierId,
          group_id: groupId,
          notes: form.notes.trim() || null,
          image_url: form.imageUrl.trim() || null
        });
      } else {
        await createProduct({
          code,
          name,
          cost_price: cost,
          margin_percent: parseNum(form.marginPercent),
          supplier_id: supplierId,
          group_id: groupId
        });
      }
      const next = list.length + 1;
      if (!editingProductId) {
        setList((c) => [{ id: `prd-${String(next).padStart(3, '0')}`, code, name, groupId: String(groupId), groupName: groupMatch?.name || undefined, supplierId: String(supplierId), costPrice: cost, price: sale, margin: sale > 0 ? (sale - cost) / sale : 0, stock: Math.floor(min), status: form.isActive ? 'ativo' : 'inativo' }, ...c]);
      }
      resetProductsPagination();
      await Promise.all([loadGroups(), loadProducts({ reset: true })]);
      closeModal();
    } catch (err) {
      setSaving(false);
      setError(
        err instanceof Error
          ? err.message
          : editingProductId
            ? 'Não foi possível atualizar o produto.'
            : 'Não foi possível criar o produto.'
      );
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
    <button type="button" onClick={openCreateModal} className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 font-semibold text-background transition hover:bg-primary-dark">
      <Plus className="h-4 w-4" /> Novo produto
    </button>
  );

  if (loading) return <div className="space-y-6"><PageHeader title="Produtos" description="Controle completo do seu estoque" /><SectionCard><ListPageSkeleton loadingLabel="Carregando produtos..." /></SectionCard></div>;

  return (
    <div className="space-y-6">
      <PageHeader title="Produtos" description="Controle completo do seu estoque" />
      {refreshingProducts && !loading ? (
        <div className="text-xs text-text-secondary">Atualizando produtos...</div>
      ) : null}
      <div className="grid grid-cols-1 gap-4"><StatCard label="Valor total em produtos" value={formatCurrency(stockValue)} helper="Soma dos preços de venda" /></div>

      <SectionCard padded={false}>
        <div className="border-b border-white/5 p-4"><FilterBar searchPlaceholder="Buscar por nome, código ou fornecedor" searchValue={search} onSearchChange={setSearch} actions={actionBtn} /></div>
        <div className="p-4"><DataTable data={filtered} stickyHeader maxBodyHeight="min(58vh, 34rem)" allowHorizontalScroll={false} onReachEnd={() => { if (!search.trim() && hasMoreProducts && !loadingMoreProducts) void loadProducts(); }} columns={[
          { key: 'name', header: 'Produto' },
          { key: 'code', header: 'Código' },
          {
            key: 'groupId',
            header: 'Grupo',
            render: (row) => {
              const rawGroupId = String(row.groupId ?? '').trim();
              const normalizedNumericId = Number(rawGroupId);
              const normalizedGroupId = Number.isFinite(normalizedNumericId)
                ? String(normalizedNumericId)
                : rawGroupId;
              return (
                row.groupName ||
                groupMap[rawGroupId] ||
                groupMap[normalizedGroupId] ||
                rawGroupId
              );
            }
          },
          { key: 'supplierId', header: 'Fornecedor', render: (row) => supplierMap[row.supplierId] ?? row.supplierId },
          { key: 'salePrice', header: 'Preço de venda', align: 'right', render: (row) => formatCurrency(row.price) },
          { key: 'stock', header: 'Quantidade', align: 'right' },
          {
            key: 'actions',
            header: '',
            align: 'center',
            width: '80px',
            stickyRight: true,
            render: (row) => (
              <button
                type="button"
                onClick={() => openEditModal(row)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-text-secondary transition hover:border-primary/50 hover:text-primary"
                aria-label={`Editar ${row.name}`}
              >
                <Pencil className="h-4 w-4" />
              </button>
            )
          }
        ]} />
          {!search.trim() && loadingMoreProducts ? (
            <div className="pt-3 text-center text-xs text-text-secondary">Carregando mais produtos...</div>
          ) : null}
          {!search.trim() && !hasMoreProducts ? (
            <div className="pt-3 text-center text-xs text-text-secondary">Todos os produtos foram carregados.</div>
          ) : null}
        </div>
      </SectionCard>

      <ModalShell open={open} onClose={closeModal} title={editingProductId ? 'Editar produto' : 'Criar produto'} panelClassName="h-[96dvh] w-[96vw] max-w-[96vw] border-[#223347] bg-[rgba(8,14,24,0.97)]">
        <form onSubmit={onCreate} className="space-y-8">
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
                <label className="space-y-2"><span className={labelCls}>Fornecedor *</span><div className="relative"><select className={selectCls} value={form.supplierId} onChange={(e) => setField('supplierId', e.target.value)}><option value="">Selecione</option>{activeSupplierOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" /></div></label>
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

          <div className="border-t border-white/10 pt-3"><div className="flex flex-wrap justify-end gap-3"><button type="button" onClick={closeModal} className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white">Cancelar</button><button type="submit" disabled={saving} className="min-w-[170px] rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">{saving ? (editingProductId ? 'Salvando alterações...' : 'Criando produto...') : (editingProductId ? 'Salvar alterações' : 'Criar produto')}</button></div></div>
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
