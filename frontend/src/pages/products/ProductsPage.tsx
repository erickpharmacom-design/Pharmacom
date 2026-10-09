
import { ClipboardEvent, FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ChevronDown, ImagePlus, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { uploadProductImage } from '@/services/storage.service';
import {
  createStockMovement,
  INVENTORY_MOVEMENT_TYPES,
  MANUAL_STOCK_ADJUSTMENT_REFERENCES
} from '@/services/inventory.service';
import { getCurrentUserId, getCurrentUserName, getAccessToken } from '@/lib/api';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import ModalShell from '@/components/ui/ModalShell';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import { products, suppliers as mockSuppliers } from '@/mocks/products';
import {
  createBrand,
  createProduct,
  createProductGroup,
  deactivateBrand,
  deleteProduct,
  getProductsCatalog,
  getActiveBrandsCatalog,
  getProductGroupsCatalog,
  getProductsCatalogPage,
  ProductBrandOption,
  ProductGroupOption,
  searchProducts,
  updateProduct
} from '@/services/products.service';
import { getSuppliers as getSuppliersCatalog } from '@/services/contacts.service';
import { Product, Supplier } from '@/types/domain';
import { formatCurrency } from '@/utils/format';
import { calculateSalesMarginPercent, calculateSalesMarginRatio } from '@/utils/profitability';

const CADENCE_LABEL_OPTIONS = ['Semanal', 'Quinzenal', 'Mensal', 'Bimestral', 'Trimestral', 'Semestral', 'Anual'];
const labelCls = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]';
const inputCls = 'w-full min-w-0 rounded-lg border border-white/12 bg-surface/70 px-4 py-3 text-sm text-[#eef3f9] placeholder:text-[#8fa0b8] transition focus:border-primary/80 focus:outline-none focus:ring-4 focus:ring-primary/25 hover:border-white/25';
const selectCls = `${inputCls} themed-select pharma-select appearance-none pr-11`;
const customValueCancelBtnCls =
  'absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md border border-white/15 bg-white/[0.04] text-[#9fb2ca] transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35';
const PRODUCTS_PAGE_SIZE = 120;
const PRODUCTS_SEARCH_LIMIT = 10;
const DEFAULT_PRODUCT_TYPES = new Set(['normal', 'composto', 'kit']);
const DEFAULT_UNIT_TYPES = new Set(['UN', 'ML', 'MG', 'CX', 'FR']);

type FormState = {
  code: string; barcode: string; name: string; description: string; brand: string; productType: string; unitType: string; isService: boolean;
  costPrice: string; salePrice: string; minimumStock: string; notes: string; isActive: boolean;
  supplierId: string; groupId: string; imageUrl: string;
  replenishmentIntervalDays: string; replenishmentCadenceLabel: string; replenishmentReminderLeadDays: string; replenishmentIsRecurring: boolean; replenishmentNotes: string;
};

const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const getTextDistance = (left: string, right: string) => {
  if (left === right) return 0;
  if (!left) return right.length;
  if (!right) return left.length;

  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  const current = Array(right.length + 1).fill(0) as number[];

  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    current[0] = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitutionCost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      current[rightIndex] = Math.min(
        current[rightIndex - 1] + 1,
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + substitutionCost
      );
    }
    for (let index = 0; index <= right.length; index += 1) {
      previous[index] = current[index];
    }
  }

  return previous[right.length];
};
const getProductSearchScore = (product: Product, rawSearch: string, brandName = '') => {
  const searchText = normalize(rawSearch);
  if (!searchText) return 1;

  const fields = [product.name, product.code, brandName].map((field) => normalize(field ?? ''));
  let bestScore = 0;

  fields.forEach((field) => {
    if (!field) return;
    if (field === searchText) bestScore = Math.max(bestScore, 140);
    if (field.startsWith(searchText)) {
      bestScore = Math.max(bestScore, 120 - Math.min(field.length - searchText.length, 30));
    }
    if (field.includes(searchText)) {
      bestScore = Math.max(bestScore, 100 - Math.min(field.indexOf(searchText), 30));
    }

    const words = field.split(/\s+/).filter(Boolean);
    if (words.some((word) => word.startsWith(searchText))) bestScore = Math.max(bestScore, 95);
    const closestWordDistance = Math.min(
      ...words.map((word) => getTextDistance(word.slice(0, Math.max(searchText.length, 1)), searchText))
    );
    const toleratedDistance = searchText.length <= 4 ? 1 : 2;
    if (Number.isFinite(closestWordDistance) && closestWordDistance <= toleratedDistance) {
      bestScore = Math.max(bestScore, 80 - closestWordDistance * 10);
    }
  });

  return bestScore;
};
const getProductCost = (product: Product) =>
  Number.isFinite(product.costPrice) ? Number(product.costPrice) : product.price * (1 - product.margin);
const parseMoney = (v: string) => (v.replace(/\D/g, '') ? Number(v.replace(/\D/g, '')) / 100 : 0);
const formatMoney = (v: string) => {
  const d = v.replace(/\D/g, '');
  if (!d) return '';
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(d) / 100);
};
const formatMoneyFromCents = (digits: string) => {
  const normalized = digits.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const cents = normalized ? Number(normalized) : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(cents / 100);
};
const getMoneyCentsDigits = (value: string) => {
  const cents = Math.round(parseMoney(value) * 100);
  return cents > 0 ? String(cents) : '';
};
const calculateMarginPercent = (costPrice: string, salePrice: string) => {
  const cost = parseMoney(costPrice);
  const sale = parseMoney(salePrice);
  return calculateSalesMarginPercent(cost, sale);
};
const formatMarginPercent = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(Number.isFinite(value) ? value : 0);
const getDescriptionPreview = (value?: string) => {
  const normalized = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '-';
  if (normalized.length <= 120) return normalized;
  return `${normalized.slice(0, 117).trimEnd()}...`;
};

const initial = (): FormState => ({
  code: '', barcode: '', name: '', description: '', brand: '', productType: '', unitType: '', isService: false,
  costPrice: 'R$ 0,00', salePrice: 'R$ 0,00', minimumStock: '', notes: '', isActive: true,
  supplierId: '', groupId: '', imageUrl: '',
  replenishmentIntervalDays: '', replenishmentCadenceLabel: '', replenishmentReminderLeadDays: '7', replenishmentIsRecurring: true, replenishmentNotes: ''
});

const ProductsPage = () => {
  const [loading, setLoading] = useState(true);
  const [refreshingProducts, setRefreshingProducts] = useState(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [hasMoreProducts, setHasMoreProducts] = useState(true);
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<Product[] | null>(null);
  const [searchingProducts, setSearchingProducts] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [list, setList] = useState<Product[]>(products);
  const [open, setOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [customProductType, setCustomProductType] = useState(false);
  const [customUnitType, setCustomUnitType] = useState(false);
  const [customBrand, setCustomBrand] = useState(false);
  const [apiBrands, setApiBrands] = useState<ProductBrandOption[]>([]);
  const [loadingBrands, setLoadingBrands] = useState(false);
  const [brandsError, setBrandsError] = useState<string | null>(null);
  const [supplierOptions, setSupplierOptions] = useState<Supplier[]>(mockSuppliers);
  const [form, setForm] = useState<FormState>(initial);
  const [apiGroups, setApiGroups] = useState<ProductGroupOption[]>([]);

  const [openGroupModal, setOpenGroupModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupSaving, setGroupSaving] = useState(false);
  const [openBrandModal, setOpenBrandModal] = useState(false);
  const [brandError, setBrandError] = useState<string | null>(null);
  const [brandSuccess, setBrandSuccess] = useState<string | null>(null);
  const [brandSaving, setBrandSaving] = useState(false);
  const [brandDeleting, setBrandDeleting] = useState(false);
  const [brandToDelete, setBrandToDelete] = useState<ProductBrandOption | null>(null);
  const [brandSearch, setBrandSearch] = useState('');
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [deletingProduct, setDeletingProduct] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const [filterBrand, setFilterBrand] = useState('');
  const [filterStock, setFilterStock] = useState<'all' | 'has' | 'none'>('all');
  const [editingProductStock, setEditingProductStock] = useState(0);
  const [stockAdjProduct, setStockAdjProduct] = useState<Product | null>(null);
  const [stockAdjQuantity, setStockAdjQuantity] = useState('');
  const [stockAdjSaving, setStockAdjSaving] = useState(false);
  const [stockAdjError, setStockAdjError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const loadingProductsRef = useRef(false);
  const hasMoreProductsRef = useRef(true);
  const nextProductsPageRef = useRef(0);
  const effectivePageSizeRef = useRef<number | null>(null);
  const loadedProductIdsRef = useRef<Set<string>>(new Set(products.map((item) => item.id)));
  const searchRequestIdRef = useRef(0);
  const listRef = useRef<Product[]>(list);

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

  const loadBrands = useCallback(async ({ force = false }: { force?: boolean } = {}) => {
    setLoadingBrands(true);
    setBrandsError(null);
    try {
      const brands = await getActiveBrandsCatalog({ force });
      setApiBrands(brands);
      return brands;
    } catch {
      setApiBrands([]);
      setBrandsError('Não foi possível carregar marcas agora.');
      return [] as ProductBrandOption[];
    } finally {
      setLoadingBrands(false);
    }
  }, []);

  const resetProductsPagination = useCallback(() => {
    hasMoreProductsRef.current = true;
    nextProductsPageRef.current = 0;
    effectivePageSizeRef.current = null;
    setHasMoreProducts(true);
  }, []);

  const loadProducts = useCallback(async ({ reset = false }: { reset?: boolean } = {}) => {
    if (loadingProductsRef.current && !reset) return;
    if (!reset && !hasMoreProductsRef.current) return;

    loadingProductsRef.current = true;
    if (reset) {
      setRefreshingProducts(true);
    } else {
      setLoadingMoreProducts(true);
    }

    try {
      const pageToLoad = reset ? 0 : nextProductsPageRef.current;
      const response = await getProductsCatalogPage({
        offset: pageToLoad * PRODUCTS_PAGE_SIZE,
        limit: PRODUCTS_PAGE_SIZE
      });

      const syncedProducts = response.items;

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
      if (received > 0 && effectivePageSizeRef.current == null) {
        effectivePageSizeRef.current = received;
      }
      const expectedPageSize = Math.min(
        PRODUCTS_PAGE_SIZE,
        effectivePageSizeRef.current ?? PRODUCTS_PAGE_SIZE
      );
      const hasMore = received >= expectedPageSize && newUniqueProducts > 0;
      hasMoreProductsRef.current = hasMore;
      nextProductsPageRef.current = pageToLoad + 1;
      setHasMoreProducts(hasMore);
      return true;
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
      return false;
    } finally {
      loadingProductsRef.current = false;
      setLoadingMoreProducts(false);
      setRefreshingProducts(false);
      setLoading(false);
    }
  }, []);

  const refreshProducts = useCallback(async () => {
    resetProductsPagination();
    return loadProducts({ reset: true });
  }, [loadProducts, resetProductsPagination]);

  useEffect(() => {
    void Promise.all([
      loadGroups(),
      loadBrands(),
      loadProducts({ reset: true }),
      loadSuppliers()
    ]);
  }, [loadGroups, loadBrands, loadProducts, loadSuppliers]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (!getAccessToken()) return;
      refreshProducts();
    }, 60000);
    const onFocus = () => {
      if (!getAccessToken()) return;
      refreshProducts();
    };

    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshProducts]);

  useEffect(() => { listRef.current = list; }, [list]);

  useEffect(() => {
    const searchText = search.trim();
    searchRequestIdRef.current += 1;
    const currentRequestId = searchRequestIdRef.current;

    if (!searchText) {
      setSearchResults(null);
      setSearchError(null);
      setSearchingProducts(false);
      return;
    }

    setSearchError(null);
    setSearchingProducts(true);

    const timeoutId = window.setTimeout(() => {
      void (async () => {
        try {
          const results = await searchProducts({
            search: searchText,
            limit: PRODUCTS_SEARCH_LIMIT
          });
          if (searchRequestIdRef.current !== currentRequestId) return;
          if (results.length > 0) {
            const localById = new Map(listRef.current.map((p) => [p.id, p]));
            const enriched = results.map((r) => localById.get(r.id) ?? r);
            setSearchResults(enriched);
            return;
          }

          const catalogResults = await getProductsCatalog({ force: true });
          if (searchRequestIdRef.current !== currentRequestId) return;
          setList(catalogResults);
          setSearchResults(null);
        } catch {
          if (searchRequestIdRef.current !== currentRequestId) return;
          setSearchResults(null);
          setSearchError('Busca remota indisponível. Exibindo correspondências locais.');
        } finally {
          if (searchRequestIdRef.current === currentRequestId) {
            setSearchingProducts(false);
          }
        }
      })();
    }, 650);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [search]);

  const refreshVisibleProducts = useCallback(async () => {
    const catalogUpdated = await refreshProducts();
    const searchText = search.trim();

    if (!searchText) {
      if (catalogUpdated) {
        toast.success('Produtos atualizados', {
          description: 'Os dados desta página foram atualizados com sucesso.'
        });
      } else {
        toast.error('Não foi possível atualizar', {
          description: 'Tente novamente em alguns instantes.'
        });
      }
      return;
    }

    const currentRequestId = searchRequestIdRef.current + 1;
    searchRequestIdRef.current = currentRequestId;
    setSearchingProducts(true);
    setSearchError(null);
    try {
      const results = await searchProducts({
        search: searchText,
        limit: PRODUCTS_SEARCH_LIMIT
      });
      if (searchRequestIdRef.current !== currentRequestId) return;
      setSearchResults(results.length > 0 ? results : null);
      toast.success('Produtos atualizados', {
        description: 'Os resultados desta busca foram atualizados com sucesso.'
      });
    } catch (error) {
      if (searchRequestIdRef.current !== currentRequestId) return;
      const message = error instanceof Error ? error.message : 'Falha ao atualizar os produtos.';
      setSearchError(message);
      toast.error('Não foi possível atualizar', { description: message });
    } finally {
      if (searchRequestIdRef.current === currentRequestId) setSearchingProducts(false);
    }
  }, [refreshProducts, search]);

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
  const brandNameById = useMemo(() => {
    const entries: Record<string, string> = {};
    apiBrands.forEach((brand) => {
      if (Number.isFinite(brand.id) && brand.id > 0) {
        entries[String(brand.id)] = brand.name;
      }
    });
    return entries;
  }, [apiBrands]);
  const brandOptions = useMemo(() => {
    const names = new Set<string>();
    apiBrands.forEach((item) => {
      const normalized = item.name.trim();
      if (normalized) names.add(normalized);
    });
    const currentBrand = form.brand.trim();
    if (currentBrand) names.add(currentBrand);
    return Array.from(names.values()).sort((a, b) =>
      a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })
    );
  }, [apiBrands, form.brand]);

  useEffect(() => {
    if (!open || form.groupId || groupOptions.length === 0) return;
    setForm((c) => ({ ...c, groupId: groupOptions[0].id }));
  }, [open, form.groupId, groupOptions]);

  useEffect(() => {
    if (!open || form.supplierId || activeSupplierOptions.length === 0) return;
    setForm((c) => ({ ...c, supplierId: activeSupplierOptions[0].id }));
  }, [open, form.supplierId, activeSupplierOptions]);

  const filtered = useMemo(() => {
    let base: Product[];

    if (searchResults) {
      base = searchResults;
    } else {
      const term = search.trim();
      if (!term) {
        base = list;
      } else {
        base = list
          .map((product) => {
            const brandName = product.brand || (product.brandId ? brandNameById[product.brandId] : '');
            return { product, score: getProductSearchScore(product, term, brandName) };
          })
          .filter((item) => item.score > 0)
          .sort((left, right) => right.score - left.score || left.product.name.localeCompare(right.product.name, 'pt-BR'))
          .map((item) => item.product);
      }
    }

    if (filterBrand) {
      base = base.filter((p) => {
        const brand = p.brand?.trim() || (p.brandId ? brandNameById[p.brandId] : '') || '';
        return normalize(brand) === normalize(filterBrand);
      });
    }

    if (filterStock === 'has') {
      base = base.filter((p) => (p.stock ?? 0) > 0);
    } else if (filterStock === 'none') {
      base = base.filter((p) => (p.stock ?? 0) <= 0);
    }

    return base;
  }, [brandNameById, filterBrand, filterStock, list, search, searchResults]);
  const computedMarginPercent = useMemo(
    () => calculateMarginPercent(form.costPrice, form.salePrice),
    [form.costPrice, form.salePrice]
  );
  const computedMarginDisplay = useMemo(
    () => formatMarginPercent(computedMarginPercent),
    [computedMarginPercent]
  );
  const filteredBrandsCatalog = useMemo(() => {
    const term = normalize(brandSearch);
    if (!term) return apiBrands;
    return apiBrands.filter((item) => normalize(item.name).includes(term));
  }, [apiBrands, brandSearch]);
  const trimmedBrandSearch = brandSearch.trim();
  const exactBrandMatch = useMemo(
    () => brandOptions.find((item) => normalize(item) === normalize(trimmedBrandSearch)) ?? null,
    [brandOptions, trimmedBrandSearch]
  );
  const canCreateBrandFromSearch = Boolean(trimmedBrandSearch);

  const closeBrandModal = () => {
    if (brandSaving || brandDeleting) return;
    setOpenBrandModal(false);
    setBrandSearch('');
    setBrandError(null);
    setBrandSuccess(null);
    setBrandToDelete(null);
  };

  const openBrandManager = () => {
    setBrandError(null);
    setBrandSuccess(null);
    setBrandSearch('');
    setOpenBrandModal(true);
    void loadBrands({ force: true });
  };

  const setField = useCallback(<K extends keyof FormState>(k: K, v: FormState[K]) => { setForm((c) => ({ ...c, [k]: v })); setError(null); }, []);
  const handleMoneyKeyDown = useCallback(
    (field: 'costPrice' | 'salePrice') => (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const currentDigits = getMoneyCentsDigits(form[field]);
      const key = event.key;

      if (/^\d$/.test(key)) {
        event.preventDefault();
        setField(field, formatMoneyFromCents(`${currentDigits}${key}`));
        return;
      }

      if (key === 'Backspace' || key === 'Delete') {
        event.preventDefault();
        setField(field, formatMoneyFromCents(currentDigits.slice(0, -1)));
        return;
      }

      const navigationKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab'];
      if (!navigationKeys.includes(key)) {
        event.preventDefault();
      }
    },
    [form, setField]
  );
  const handleMoneyPaste = useCallback(
    (field: 'costPrice' | 'salePrice') => (event: ClipboardEvent<HTMLInputElement>) => {
      event.preventDefault();
      const pastedDigits = event.clipboardData.getData('text').replace(/\D/g, '');
      if (!pastedDigits) return;
      const currentDigits = getMoneyCentsDigits(form[field]);
      setField(field, formatMoneyFromCents(`${currentDigits}${pastedDigits}`));
    },
    [form, setField]
  );
  const closeModal = () => {
    setOpen(false);
    setEditingProductId(null);
    setForm(initial());
    setError(null);
    setSaving(false);
    setCustomProductType(false);
    setCustomUnitType(false);
    setCustomBrand(false);
    setImageUploadError(null);
    setEditingProductStock(0);
  };

  const openCreateModal = () => {
    closeModal();
    setOpen(true);
  };

  const handleImageUpload = async (file: File) => {
    setUploadingImage(true);
    setImageUploadError(null);
    try {
      const url = await uploadProductImage(file);
      setField('imageUrl', url);
    } catch (err) {
      setImageUploadError(err instanceof Error ? err.message : 'Falha ao enviar imagem.');
    } finally {
      setUploadingImage(false);
    }
  };

  const openEditModal = (product: Product) => {
    const resolvedProductType = (product.productType || '').trim();
    const resolvedUnitType = (product.unitType || '').trim();
    const resolvedBrand = (product.brand || (product.brandId ? brandNameById[product.brandId] : '') || '').trim();

    setEditingProductId(product.id);
    setEditingProductStock(product.stock ?? 0);
    setOpen(true);
    setError(null);
    setSaving(false);
    setCustomProductType(
      Boolean(resolvedProductType) && !DEFAULT_PRODUCT_TYPES.has(resolvedProductType.toLowerCase())
    );
    setCustomUnitType(
      Boolean(resolvedUnitType) && !DEFAULT_UNIT_TYPES.has(resolvedUnitType.toUpperCase())
    );
    setCustomBrand(Boolean(resolvedBrand) && !brandOptions.includes(resolvedBrand));
    setForm({
      code: product.code || '',
      barcode: product.barcode || '',
      name: product.name || '',
      description: product.description || '',
      brand: resolvedBrand,
      productType: resolvedProductType,
      unitType: resolvedUnitType,
      isService: product.isService ?? false,
      costPrice: formatMoney(String(Math.round(getProductCost(product) * 100))),
      salePrice: formatMoney(String(Math.round((product.price || 0) * 100))),
      minimumStock: String(Number.isFinite(product.minimumStock) ? product.minimumStock : 0),
      notes: product.notes || '',
      isActive: product.status !== 'inativo',
      supplierId: product.supplierId || '',
      groupId: product.groupId || '',
      imageUrl: product.imageUrl || '',
      replenishmentIntervalDays:
        product.replenishmentIntervalDays != null ? String(product.replenishmentIntervalDays) : '',
      replenishmentCadenceLabel: product.replenishmentCadenceLabel ?? '',
      replenishmentReminderLeadDays:
        product.replenishmentReminderLeadDays != null ? String(product.replenishmentReminderLeadDays) : '7',
      replenishmentIsRecurring: product.replenishmentIsRecurring ?? true,
      replenishmentNotes: product.replenishmentNotes ?? ''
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
    const selectedBrandOption = apiBrands.find((brand) => normalize(brand.name) === normalize(form.brand));
    const brandId = selectedBrandOption && selectedBrandOption.id > 0 ? selectedBrandOption.id : null;

    if (!code || !name) return setError('Preencha código e nome.');
    if (!form.brand.trim()) {
      toast.error('Marca obrigatória', { description: 'Selecione ou informe a marca do produto.' });
      return;
    }
    if (!form.notes.trim()) {
      toast.error('Notas do catálogo obrigatórias', { description: 'Preencha as notas do catálogo antes de salvar.' });
      return;
    }
    if (!form.imageUrl.trim()) {
      toast.error('Imagem obrigatória', { description: 'Adicione uma imagem antes de salvar o produto.' });
      return;
    }
    if (!Number.isInteger(supplierId)) return setError('Fornecedor inválido.');
    if (!Number.isInteger(groupId)) return setError('Grupo inválido.');
    if (!editingProductId) {
      let productsForDuplicateCheck = list;
      try {
        productsForDuplicateCheck = await getProductsCatalog({ force: true });
      } catch {
        productsForDuplicateCheck = list;
      }

      const duplicateProduct = productsForDuplicateCheck.find(
        (product) => normalize(product.name) === normalize(name)
      );
      if (duplicateProduct) {
        setError(`O produto "${duplicateProduct.name}" já existe na base.`);
        return;
      }
    }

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
          description: form.description.trim() || null,
          brand: form.brand.trim() || null,
          brand_id: brandId,
          barcode: form.barcode.trim() || null,
          product_type: form.productType.trim() || null,
          unit_type: form.unitType.trim() || null,
          is_service: form.isService,
          cost_price: cost,
          sale_price: sale,
          margin_percent: computedMarginPercent,
          minimum_stock: Math.floor(min),
          supplier_id: supplierId,
          group_id: groupId,
          notes: form.notes.trim() || null,
          image_url: form.imageUrl.trim() || null,
          is_active: form.isActive,
          replenishment_interval_days: form.replenishmentIntervalDays.trim() ? Number(form.replenishmentIntervalDays) : null,
          replenishment_cadence_label: form.replenishmentCadenceLabel.trim() || null,
          replenishment_reminder_lead_days: form.replenishmentReminderLeadDays.trim() ? Number(form.replenishmentReminderLeadDays) : null,
          replenishment_is_recurring: form.replenishmentIsRecurring,
          replenishment_notes: form.replenishmentNotes.trim() || null
        });
      } else {
        await createProduct({
          code,
          name,
          description: form.description.trim() || null,
          brand: form.brand.trim() || null,
          brand_id: brandId,
          barcode: form.barcode.trim() || null,
          product_type: form.productType.trim() || null,
          unit_type: form.unitType.trim() || null,
          is_service: form.isService,
          cost_price: cost,
          sale_price: sale,
          margin_percent: computedMarginPercent,
          minimum_stock: Math.floor(min),
          supplier_id: supplierId,
          group_id: groupId,
          notes: form.notes.trim() || null,
          image_url: form.imageUrl.trim() || null,
          is_active: form.isActive,
          replenishment_interval_days: form.replenishmentIntervalDays.trim() ? Number(form.replenishmentIntervalDays) : null,
          replenishment_cadence_label: form.replenishmentCadenceLabel.trim() || null,
          replenishment_reminder_lead_days: form.replenishmentReminderLeadDays.trim() ? Number(form.replenishmentReminderLeadDays) : null,
          replenishment_is_recurring: form.replenishmentIsRecurring,
          replenishment_notes: form.replenishmentNotes.trim() || null
        });
      }
      if (editingProductId) {
        setList((current) =>
          current.map((item) =>
            item.id === editingProductId
              ? {
                  ...item,
                  code,
                  name,
                  description: form.description.trim() || undefined,
                  brand: form.brand.trim() || undefined,
                  brandId: brandId ? String(brandId) : item.brandId,
                  groupId: String(groupId),
                  groupName: groupMatch?.name || item.groupName,
                  supplierId: String(supplierId),
                  costPrice: cost,
                  price: sale,
                  margin: calculateSalesMarginRatio(cost, sale),
                  minimumStock: Math.floor(min),
                  notes: form.notes.trim() || undefined,
                  imageUrl: form.imageUrl.trim() || undefined,
                  status: form.isActive ? 'ativo' : 'inativo',
                  ...(form.replenishmentIntervalDays.trim() || form.replenishmentCadenceLabel.trim() || form.replenishmentNotes.trim()
                    ? {
                        replenishmentIntervalDays: form.replenishmentIntervalDays.trim() ? Number(form.replenishmentIntervalDays) : null,
                        replenishmentCadenceLabel: form.replenishmentCadenceLabel.trim() || null,
                        replenishmentReminderLeadDays: form.replenishmentReminderLeadDays.trim() ? Number(form.replenishmentReminderLeadDays) : null,
                        replenishmentIsRecurring: form.replenishmentIsRecurring,
                        replenishmentNotes: form.replenishmentNotes.trim() || null
                      }
                    : {})
                }
              : item
          )
        );
      } else {
        const next = list.length + 1;
        setList((c) => [{ id: `prd-${String(next).padStart(3, '0')}`, code, name, description: form.description.trim() || undefined, brand: form.brand.trim() || undefined, brandId: brandId ? String(brandId) : undefined, groupId: String(groupId), groupName: groupMatch?.name || undefined, supplierId: String(supplierId), costPrice: cost, price: sale, margin: calculateSalesMarginRatio(cost, sale), stock: 0, minimumStock: Math.floor(min), notes: form.notes.trim() || undefined, imageUrl: form.imageUrl.trim() || undefined, status: form.isActive ? 'ativo' : 'inativo' }, ...c]);
      }
      closeModal();
      resetProductsPagination();
      void Promise.all([loadGroups(), loadProducts({ reset: true })]);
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

  const onCreateBrand = async (rawName: string) => {
    if (brandSaving || brandDeleting) return;
    const name = rawName.trim();
    if (!name) return setBrandError('Informe o nome da marca.');

    setBrandSaving(true);
    setBrandError(null);
    setBrandSuccess(null);

    try {
      await createBrand({
        name,
        is_active: true
      });
      setField('brand', exactBrandMatch || name);
      setBrandSearch('');
      await loadBrands({ force: true });
      setBrandError(null);
      setBrandSuccess(`Marca ${name} salva com sucesso.`);
    } catch (err) {
      setBrandError(err instanceof Error ? err.message : 'Falha ao criar marca.');
    } finally {
      setBrandSaving(false);
    }
  };

  const onConfirmDeleteBrand = async () => {
    if (!brandToDelete || brandDeleting) return;

    setBrandDeleting(true);
    setBrandError(null);
    setBrandSuccess(null);

    try {
      await deactivateBrand(brandToDelete.id);
      if (normalize(form.brand) === normalize(brandToDelete.name)) {
        setField('brand', '');
      }
      setBrandToDelete(null);
      await loadBrands({ force: true });
    } catch (err) {
      setBrandError(err instanceof Error ? err.message : 'Falha ao remover marca.');
    } finally {
      setBrandDeleting(false);
    }
  };

  const onConfirmDeleteProduct = async () => {
    if (!productToDelete || deletingProduct) return;
    const id = Number(productToDelete.id);
    if (!Number.isFinite(id)) {
      toast.error('ID de produto inválido.');
      return;
    }
    setDeletingProduct(true);
    try {
      await deleteProduct(id);
      setList((current) => current.filter((item) => item.id !== productToDelete.id));
      setProductToDelete(null);
      toast.success('Produto excluído com sucesso.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível excluir o produto.');
    } finally {
      setDeletingProduct(false);
    }
  };

  const openStockAdj = (product: Product) => {
    setStockAdjProduct(product);
    setStockAdjQuantity(String(product.stock ?? 0));
    setStockAdjError(null);
  };

  const closeStockAdj = () => {
    if (stockAdjSaving) return;
    setStockAdjProduct(null);
    setStockAdjQuantity('');
    setStockAdjError(null);
  };

  const applyStockAdj = async () => {
    if (!stockAdjProduct || stockAdjSaving) return;
    const newQty = Number(stockAdjQuantity);
    if (!Number.isFinite(newQty) || newQty < 0) {
      setStockAdjError('Informe uma quantidade válida.');
      return;
    }
    const currentQty = stockAdjProduct.stock ?? 0;
    const delta = Math.round(newQty) - Math.round(currentQty);
    if (delta === 0) { closeStockAdj(); return; }

    const productId = Number(stockAdjProduct.id);
    if (!Number.isInteger(productId) || productId <= 0) {
      setStockAdjError('ID de produto inválido.');
      return;
    }

    const movementTypeId = delta >= 0 ? 4 : 5;
    const movementType = INVENTORY_MOVEMENT_TYPES[movementTypeId];
    const unitCost = Math.max(0, getProductCost(stockAdjProduct));
    const nextQty = Math.max(0, Math.round(currentQty) + delta);
    const movedAt = new Date().toISOString();
    const currentUserId = getCurrentUserId();
    const currentUserName = getCurrentUserName();

    setStockAdjSaving(true);
    setStockAdjError(null);
    try {
      await createStockMovement({
        productId,
        movementTypeId,
        quantity: delta,
        unitCost,
        referenceType: MANUAL_STOCK_ADJUSTMENT_REFERENCES[movementTypeId],
        notes: `${movementType.name}: saldo ${currentQty} → ${nextQty}`,
        movedAt,
        userId: currentUserId
      });
      void currentUserName;
      setList((current) =>
        current.map((item) =>
          item.id === stockAdjProduct.id ? { ...item, stock: nextQty } : item
        )
      );
      if (stockAdjProduct.id === editingProductId) {
        setEditingProductStock(nextQty);
      }
      closeStockAdj();
      resetProductsPagination();
      void loadProducts({ reset: true });
    } catch (err) {
      setStockAdjError(err instanceof Error ? err.message : 'Não foi possível ajustar o estoque.');
    } finally {
      setStockAdjSaving(false);
    }
  };

  const actionBtn = (
    <button
      type="button"
      onClick={openCreateModal}
      className="inline-flex items-center gap-2 rounded-xl border border-primary/45 bg-primary/15 px-4 py-2 text-sm font-semibold text-[#8fc8f8] transition-all duration-200 hover:-translate-y-0.5 hover:bg-primary/25"
    >
      <Plus className="h-4 w-4" />
      Adicionar produto
    </button>
  );

  if (loading) return <div className="space-y-6"><PageHeader title="Produtos" description="Controle completo do seu estoque" /><SectionCard><ListPageSkeleton loadingLabel="Carregando produtos..." /></SectionCard></div>;

  return (
    <div className="products-view space-y-5">
      <PageHeader title="Produtos" description="Controle completo do seu estoque" />
      {refreshingProducts && !loading ? (
        <div className="products-refresh-chip text-xs">Atualizando produtos...</div>
      ) : null}
      {searchingProducts ? (
        <div className="products-refresh-chip text-xs">Buscando produtos...</div>
      ) : null}
      {searchError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {searchError}
        </div>
      ) : null}
      <SectionCard padded={false}>
        <div className="border-b border-white/5 p-4">
          <FilterBar
            searchPlaceholder="Buscar por nome, código ou marca"
            searchValue={search}
            onSearchChange={setSearch}
            refreshing={refreshingProducts}
            onRefresh={() => {
              void refreshVisibleProducts();
            }}
            refreshLabel="Atualizar produtos"
            actions={actionBtn}
          >
            <div className="relative">
              <select
                className="h-10 min-w-[140px] rounded-lg border border-white/12 bg-surface/70 pl-3 pr-8 text-sm text-[#eef3f9] transition focus:border-primary/80 focus:outline-none focus:ring-4 focus:ring-primary/25 hover:border-white/25 appearance-none"
                value={filterBrand}
                onChange={(e) => setFilterBrand(e.target.value)}
                aria-label="Filtrar por marca"
              >
                <option value="">Todas as marcas</option>
                {brandOptions.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" />
            </div>
            <div className="flex gap-1">
              {(['all', 'has', 'none'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setFilterStock(v)}
                  className={`h-10 rounded-lg border px-3 text-xs font-semibold transition ${
                    filterStock === v
                      ? 'border-primary/60 bg-primary/20 text-[#8fc8f8]'
                      : 'border-white/12 bg-white/[0.03] text-[#9fb2ca] hover:border-white/25 hover:text-[#dbe7f7]'
                  }`}
                >
                  {v === 'all' ? 'Todos' : v === 'has' ? 'Tem estoque' : 'Sem estoque'}
                </button>
              ))}
            </div>
          </FilterBar>
        </div>
        <div className="products-table p-4"><DataTable data={filtered} loading={refreshingProducts || searchingProducts} stickyHeader fixedLayout maxBodyHeight="min(70dvh, 44rem)" minTableWidth="960px" scrollRegionLabel="Tabela de produtos" onReachEnd={() => { if (!search.trim() && hasMoreProducts && !loadingMoreProducts) void loadProducts(); }} columns={[
          {
            key: 'brand',
            header: 'Marca',
            width: '11rem',
            render: (row) => {
              const resolvedBrand = row.brand?.trim() || (row.brandId ? brandNameById[row.brandId] : '') || '-';
              return <span className="text-[0.98rem] text-[#dbe7f7]">{resolvedBrand}</span>;
            }
          },
          {
            key: 'name',
            header: 'Nome do Produto',
            width: '18rem',
            render: (row) => <span className="text-[1.05rem] font-semibold text-[#f2f7ff]">{row.name}</span>
          },
          {
            key: 'stock',
            header: 'Qtd em Estoque',
            width: '8rem',
            align: 'center',
            render: (row) => {
              const qty = row.stock ?? 0;
              return (
                <div className="flex items-center justify-center gap-1.5">
                  <span className={`font-semibold tabular-nums text-[1rem] ${qty > 0 ? 'text-[#f1f7ff]' : 'text-[#9fb2ca]'}`}>
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => openStockAdj(row)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-white/12 bg-white/[0.03] text-[#7a8fa8] transition hover:border-primary/45 hover:bg-primary/10 hover:text-primary"
                    aria-label={`Ajustar estoque de ${row.name}`}
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>
              );
            }
          },
          {
            key: 'costPrice',
            header: 'Custo',
            width: '9rem',
            align: 'right',
            render: (row) => <span className="tabular-nums text-[1rem] text-[#dfe9f7]">{formatCurrency(getProductCost(row))}</span>
          },
          {
            key: 'margin',
            header: 'Margem',
            width: '8rem',
            align: 'right',
            render: (row) => {
              const cost = getProductCost(row);
              const sale = row.price;
              const pct = calculateSalesMarginPercent(cost, sale);
              return (
                <span
                  className="tabular-nums text-[1rem] text-[#dfe9f7]"
                  title="Margem sobre venda: (venda − custo) ÷ venda"
                >
                  {formatMarginPercent(pct)}%
                </span>
              );
            }
          },
          {
            key: 'salePrice',
            header: 'Valor Venda',
            width: '9rem',
            align: 'right',
            render: (row) => <span className="font-semibold tabular-nums text-[1rem] text-[#f1f7ff]">{formatCurrency(row.price)}</span>
          },
          {
            key: 'actions',
            header: '',
            align: 'center',
            width: '110px',
            stickyRight: true,
            render: (row) => (
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(row)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:bg-primary/10 hover:text-primary"
                  aria-label={`Editar ${row.name}`}
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setProductToDelete(row)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-all duration-200 hover:-translate-y-0.5 hover:border-rose-400/50 hover:bg-rose-500/10 hover:text-rose-300"
                  aria-label={`Excluir ${row.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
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

      <ModalShell
        open={open}
        onClose={closeModal}
        title={editingProductId ? 'Editar produto' : 'Criar produto'}
        size="desktop-form"
        panelClassName="h-[96dvh] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <form onSubmit={onCreate} className="space-y-8">
          {error ? (
            <div
              className={`rounded-xl px-4 py-3 text-sm ${
                error.toLowerCase().includes('já existe') || error.toLowerCase().includes('ja existe')
                  ? 'border border-emerald-400/40 bg-emerald-500/10 text-emerald-100'
                  : 'border border-rose-400/40 bg-rose-500/10 text-rose-100'
              }`}
            >
              {error}
            </div>
          ) : null}

          <section className="space-y-8">
            <div className="space-y-4 border-b border-white/10 pb-6">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#e3ebf7]">Identificação</p>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2"><span className={labelCls}>Código *</span><input className={inputCls} value={form.code} onChange={(e) => setField('code', e.target.value)} placeholder="Código do produto" /></label>
                <label className="space-y-2"><span className={labelCls}>Código de barras</span><input className={inputCls} value={form.barcode} onChange={(e) => setField('barcode', e.target.value)} placeholder="Código de barras" /></label>
                <label className="space-y-2 md:col-span-2"><span className={labelCls}>Nome *</span><input className={inputCls} value={form.name} onChange={(e) => setField('name', e.target.value)} placeholder="Nome do produto" /></label>
                <label className="space-y-2 md:col-span-2">
                  <span className={labelCls}>Descrição</span>
                  <textarea
                    className={`${inputCls} min-h-[88px] resize-y`}
                    value={form.description}
                    onChange={(e) => setField('description', e.target.value)}
                    placeholder="Descrição do produto"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-4 border-b border-white/10 pb-6">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#e3ebf7]">Classificação</p>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2">
                  <span className={labelCls}>Tipo de produto</span>
                  {customProductType ? (
                    <div className="relative">
                      <input
                        className={`${inputCls} pr-12`}
                        value={form.productType}
                        onChange={(e) => setField('productType', e.target.value)}
                        placeholder="Digite o tipo"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCustomProductType(false);
                          setField('productType', '');
                        }}
                        className={customValueCancelBtnCls}
                        aria-label="Cancelar digitação de tipo e voltar para seleção"
                        title="Voltar para selecionar"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="relative">
                      <select
                        className={selectCls}
                        value={form.productType}
                        onChange={(e) => {
                          if (e.target.value === '__other__') {
                            setCustomProductType(true);
                            setField('productType', '');
                            return;
                          }
                          setField('productType', e.target.value);
                        }}
                      >
                        <option value="">Selecione</option>
                        <option value="normal">normal</option>
                        <option value="composto">composto</option>
                        <option value="kit">kit</option>
                        <option value="__other__">Outro</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" />
                    </div>
                  )}
                </label>
                <label className="space-y-2">
                  <span className={labelCls}>Unidade de medida</span>
                  {customUnitType ? (
                    <div className="relative">
                      <input
                        className={`${inputCls} pr-12`}
                        value={form.unitType}
                        onChange={(e) => setField('unitType', e.target.value)}
                        placeholder="Digite a unidade"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCustomUnitType(false);
                          setField('unitType', '');
                        }}
                        className={customValueCancelBtnCls}
                        aria-label="Cancelar digitação de unidade e voltar para seleção"
                        title="Voltar para selecionar"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="relative">
                      <select
                        className={selectCls}
                        value={form.unitType}
                        onChange={(e) => {
                          if (e.target.value === '__other__') {
                            setCustomUnitType(true);
                            setField('unitType', '');
                            return;
                          }
                          setField('unitType', e.target.value);
                        }}
                      >
                        <option value="">Selecione</option>
                        <option value="UN">UN</option>
                        <option value="ML">ML</option>
                        <option value="MG">MG</option>
                        <option value="CX">CX</option>
                        <option value="FR">FR</option>
                        <option value="__other__">Outro</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" />
                    </div>
                  )}
                </label>
                <label className="space-y-2">
                  <span className={labelCls}>Marca *</span>
                  {customBrand ? (
                    <div className="relative">
                      <input
                        className={`${inputCls} pr-12`}
                        value={form.brand}
                        onChange={(e) => setField('brand', e.target.value)}
                        placeholder="Digite a marca"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCustomBrand(false);
                          setField('brand', '');
                        }}
                        className={customValueCancelBtnCls}
                        aria-label="Cancelar digitação de marca e voltar para seleção"
                        title="Voltar para selecionar"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <select className={selectCls} value={form.brand} onChange={(e) => { if (e.target.value === '__other__') { setCustomBrand(true); setField('brand', ''); return; } setField('brand', e.target.value); }}>
                          <option value="" disabled={loadingBrands}>{loadingBrands ? 'Carregando marcas...' : 'Selecione'}</option>
                          {brandOptions.map((brand) => <option key={brand} value={brand}>{brand}</option>)}
                          <option value="__other__">Outro</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" />
                      </div>
                      <button type="button" onClick={openBrandManager} className="shrink-0 rounded-lg border border-primary/45 bg-primary/15 px-3 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-[#8fc8f8] transition hover:bg-primary/25">Nova marca</button>
                    </div>
                  )}
                  {!customBrand && !loadingBrands && !brandsError && brandOptions.length === 0 ? (
                    <p className="text-[11px] text-[#8fa0b8]">Nenhuma marca ativa retornada pela API.</p>
                  ) : null}
                  {brandsError ? (
                    <button
                      type="button"
                      onClick={() => { void loadBrands({ force: true }); }}
                      className="text-[11px] font-medium text-[#8fc8f8] transition hover:text-[#b5dcff]"
                    >
                      {brandsError} Tentar novamente.
                    </button>
                  ) : null}
                </label>
                <label className="space-y-2"><span className={labelCls}>Fornecedor *</span><div className="relative"><select className={selectCls} value={form.supplierId} onChange={(e) => setField('supplierId', e.target.value)}><option value="">Selecione</option>{activeSupplierOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" /></div></label>
                <label className="space-y-2"><span className={labelCls}>Grupo *</span><div className="flex items-center gap-2"><div className="relative flex-1"><select className={selectCls} value={form.groupId} onChange={(e) => setField('groupId', e.target.value)} disabled={groupOptions.length === 0}>{groupOptions.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" /></div><button type="button" onClick={() => setOpenGroupModal(true)} className="shrink-0 rounded-lg border border-primary/45 bg-primary/15 px-3 py-3 text-xs font-semibold uppercase tracking-[0.06em] text-[#8fc8f8] transition hover:bg-primary/25">Novo grupo</button></div></label>
              </div>
            </div>

            <div className="space-y-4 rounded-2xl border border-[#365d80] bg-[linear-gradient(165deg,rgba(36,77,112,0.26),rgba(13,23,36,0.9))] p-5">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#eff6ff]">Preços e estoque</p>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2"><span className={labelCls}>Preço de custo *</span><input className={`${inputCls} bg-primary/10 border-primary/35`} type="text" inputMode="numeric" placeholder="R$ 0,00" value={form.costPrice} onKeyDown={handleMoneyKeyDown('costPrice')} onPaste={handleMoneyPaste('costPrice')} onChange={(e) => setField('costPrice', formatMoney(e.target.value))} /></label>
                <label className="space-y-2"><span className={labelCls} title="(Venda − custo) ÷ venda, entre 0% e 100%">Margem sobre venda (%)</span><input className={`${inputCls} bg-primary/10 border-primary/35 cursor-not-allowed opacity-90`} type="text" value={`${computedMarginDisplay}%`} readOnly aria-readonly /></label>
                <label className="space-y-2"><span className={labelCls}>Preço de venda *</span><input className={`${inputCls} bg-primary/10 border-primary/35`} type="text" inputMode="numeric" placeholder="R$ 0,00" value={form.salePrice} onKeyDown={handleMoneyKeyDown('salePrice')} onPaste={handleMoneyPaste('salePrice')} onChange={(e) => setField('salePrice', formatMoney(e.target.value))} /></label>
                <label className="space-y-2"><span className={labelCls}>Estoque mínimo</span><input className={`${inputCls} bg-primary/10 border-primary/35`} type="text" placeholder="Quantidade" value={form.minimumStock} onChange={(e) => setField('minimumStock', e.target.value)} /></label>
                <div className="space-y-2">
                  <span className={labelCls}>Estoque</span>
                  <div className="relative">
                    <input
                      className={`${inputCls} bg-primary/10 border-primary/35 cursor-not-allowed opacity-90 pr-12`}
                      type="text"
                      value={editingProductStock}
                      readOnly
                      aria-readonly
                    />
                    {editingProductId && (() => {
                      const prod = list.find((p) => p.id === editingProductId);
                      return prod ? (
                        <button
                          type="button"
                          onClick={() => openStockAdj(prod)}
                          className={customValueCancelBtnCls}
                          aria-label="Ajustar estoque"
                          title="Ajustar estoque"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      ) : null;
                    })()}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-4 border-b border-white/10 pb-6">
              <div className="space-y-1">
                <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#e3ebf7]">Reposição</p>
                <p className="text-xs text-[#8fa0b8]">Intervalo padrão de recompra do produto. Base de referência para lembretes de reposição.</p>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2">
                  <span className={labelCls}>Intervalo de reposição (dias)</span>
                  <input
                    className={inputCls}
                    type="text"
                    inputMode="numeric"
                    placeholder="Ex.: 30"
                    value={form.replenishmentIntervalDays}
                    onChange={(e) => setField('replenishmentIntervalDays', e.target.value.replace(/\D/g, ''))}
                  />
                </label>
                <label className="space-y-2">
                  <span className={labelCls}>Antecedência do lembrete (dias)</span>
                  <input
                    className={inputCls}
                    type="text"
                    inputMode="numeric"
                    placeholder="7"
                    value={form.replenishmentReminderLeadDays}
                    onChange={(e) => setField('replenishmentReminderLeadDays', e.target.value.replace(/\D/g, ''))}
                  />
                </label>
                <label className="space-y-2 md:col-span-2">
                  <span className={labelCls}>Rótulo da cadência</span>
                  <div className="relative">
                    <select
                      className={selectCls}
                      value={form.replenishmentCadenceLabel}
                      onChange={(e) => setField('replenishmentCadenceLabel', e.target.value)}
                    >
                      <option value="">Selecione</option>
                      {CADENCE_LABEL_OPTIONS.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                      {form.replenishmentCadenceLabel && !CADENCE_LABEL_OPTIONS.includes(form.replenishmentCadenceLabel) && (
                        <option value={form.replenishmentCadenceLabel}>{form.replenishmentCadenceLabel}</option>
                      )}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb2ca]" />
                  </div>
                </label>
                <label className="flex items-center gap-3 md:col-span-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-white/25 bg-surface/70 text-primary focus:ring-2 focus:ring-primary/40"
                    checked={form.replenishmentIsRecurring}
                    onChange={(e) => setField('replenishmentIsRecurring', e.target.checked)}
                  />
                  <span className="text-sm font-medium text-[#dbe4f0]">Reposição recorrente</span>
                </label>
                <label className="space-y-2 md:col-span-2">
                  <span className={labelCls}>Observações da reposição</span>
                  <textarea
                    className={`${inputCls} min-h-[88px] resize-y`}
                    value={form.replenishmentNotes}
                    onChange={(e) => setField('replenishmentNotes', e.target.value)}
                    placeholder="Observações sobre a reposição do produto"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-4">
              <p className="text-sm font-semibold uppercase tracking-[0.08em] text-[#e3ebf7]">Catálogo</p>
              <div className="grid gap-4">
                <div className="space-y-2">
                  <span className={labelCls}>Imagem do produto *</span>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleImageUpload(file);
                      e.target.value = '';
                    }}
                  />
                  <div className="flex items-center gap-3">
                    {form.imageUrl ? (
                      <img
                        src={form.imageUrl}
                        alt="Prévia"
                        className="h-16 w-16 rounded-lg border border-white/15 object-cover"
                      />
                    ) : (
                      <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-white/15 bg-white/[0.03] text-[#6f8299]">
                        <ImagePlus className="h-6 w-6" />
                      </div>
                    )}
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        disabled={uploadingImage}
                        className="inline-flex items-center gap-2 rounded-lg border border-primary/45 bg-primary/15 px-4 py-2 text-sm font-semibold text-[#8fc8f8] transition hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {uploadingImage ? (
                          <><ButtonSpinner className="text-[#8fc8f8]" />Enviando...</>
                        ) : (
                          <><ImagePlus className="h-4 w-4" />{form.imageUrl ? 'Trocar imagem' : 'Adicionar imagem'}</>
                        )}
                      </button>
                      {form.imageUrl && !uploadingImage && (
                        <button
                          type="button"
                          onClick={() => setField('imageUrl', '')}
                          className="text-left text-xs text-[#9fb2ca] transition hover:text-rose-300"
                        >
                          Remover imagem
                        </button>
                      )}
                    </div>
                  </div>
                  {imageUploadError && (
                    <p className="text-xs text-rose-300">{imageUploadError}</p>
                  )}
                </div>
                <label className="space-y-2">
                  <span className={labelCls}>Notas do catálogo *</span>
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

          <div className="border-t border-white/10 pt-3"><div className="flex flex-wrap justify-end gap-3"><button type="button" onClick={closeModal} className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white">Cancelar</button><button type="submit" disabled={saving} className="inline-flex min-w-[170px] items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">{saving ? (<><ButtonSpinner className="text-background" />{editingProductId ? 'Salvando alterações...' : 'Criando produto...'}</>) : (editingProductId ? 'Salvar alterações' : 'Criar produto')}</button></div></div>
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
          <div className="flex justify-end gap-3"><button type="button" onClick={() => { if (!groupSaving) { setOpenGroupModal(false); setGroupName(''); setGroupDescription(''); setGroupError(null); } }} className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white">Cancelar</button><button type="submit" disabled={groupSaving} className="inline-flex min-w-[140px] items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60">{groupSaving ? (<><ButtonSpinner className="text-background" />Criando...</>) : 'Criar grupo'}</button></div>
        </form>
      </ModalShell>

      <ModalShell
        open={openBrandModal}
        onClose={closeBrandModal}
        title="Adicionar marcas"
        panelClassName="w-[min(860px,96vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <div className="space-y-5">
          <p className="text-sm text-[#9fb2ca]">
            Consulte a base atual antes de cadastrar uma nova marca.
          </p>
          {brandError ? (
            <div
              className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100"
            >
              {brandError}
            </div>
          ) : null}
          {brandSuccess ? (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
              {brandSuccess}
            </div>
          ) : null}

          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="flex-1 space-y-2">
                <span className={labelCls}>Buscar marca</span>
                <input
                  className={inputCls}
                  value={brandSearch}
                  onChange={(e) => setBrandSearch(e.target.value)}
                  placeholder="Digite o nome da marca"
                />
              </div>
              <button
                type="button"
                onClick={() => { void loadBrands({ force: true }); }}
                disabled={loadingBrands || brandSaving}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/20 px-4 py-2.5 text-sm font-medium text-[#d5e5f7] transition hover:border-primary/45 hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw className="h-4 w-4" />
                Atualizar lista
              </button>
            </div>
            <p className="text-xs text-[#7f91a8]">
              A busca vai filtrando as marcas existentes para evitar duplicidade.
            </p>

            {canCreateBrandFromSearch ? (
              <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-black/40 px-4 py-3 md:flex-row md:items-center md:justify-between">
                <div className="text-sm text-[#d6e2f2]">
                  <p className="font-semibold">Salvar marca no cadastro.</p>
                  <p>{trimmedBrandSearch}.</p>
                </div>
                <button
                  type="button"
                  onClick={() => { void onCreateBrand(trimmedBrandSearch); }}
                  disabled={brandSaving}
                  className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-background transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {brandSaving ? (
                    <>
                      <ButtonSpinner className="text-background" />
                      Adicionando...
                    </>
                  ) : (
                    exactBrandMatch
                      ? `Atualizar "${trimmedBrandSearch}"`
                      : `Adicionar "${trimmedBrandSearch}"`
                  )}
                </button>
              </div>
            ) : null}

            <div className="rounded-xl border border-white/10">
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-xs text-[#9fb2ca]">
                <span>Marcas cadastradas</span>
                <span>{filteredBrandsCatalog.length} resultados</span>
              </div>
              <div className="max-h-[320px] overflow-y-auto">
                {filteredBrandsCatalog.length ? (
                  filteredBrandsCatalog.map((brand, index) => (
                    <div
                      key={brand.id || brand.name}
                      className="flex items-center justify-between gap-3 border-b border-white/5 px-3 py-2 last:border-b-0"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="mr-2 text-xs text-[#6f8299]">{index + 1}.</span>
                        <span className="truncate text-sm font-medium text-[#e6eefb]">{brand.name}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setBrandToDelete(brand)}
                        disabled={brandSaving || brandDeleting || brand.id <= 0}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 text-[#9fb2ca] transition hover:border-rose-400/50 hover:bg-rose-500/10 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
                        aria-label={`Remover marca ${brand.name}`}
                        title="Remover marca"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="px-3 py-8 text-center text-sm text-[#9fb2ca]">
                    Nenhuma marca encontrada para esta busca.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={closeBrandModal}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white"
            >
              Fechar
            </button>
          </div>
        </div>
      </ModalShell>

      <ModalShell
        open={Boolean(productToDelete)}
        onClose={() => {
          if (deletingProduct) return;
          setProductToDelete(null);
        }}
        title="Confirmar exclusão"
      >
        <div className="space-y-5">
          <p className="text-sm text-text-secondary">
            Tem certeza que deseja excluir o produto{' '}
            <span className="font-semibold text-white">{productToDelete?.name}</span>?
          </p>
          <p className="text-xs text-[#9fb2ca]">
            Esta ação não pode ser desfeita.
          </p>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setProductToDelete(null)}
              disabled={deletingProduct}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => { void onConfirmDeleteProduct(); }}
              disabled={deletingProduct}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-500/90 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {deletingProduct ? (
                <>
                  <ButtonSpinner />
                  Excluindo...
                </>
              ) : (
                'Excluir produto'
              )}
            </button>
          </div>
        </div>
      </ModalShell>

      <ModalShell
        open={Boolean(stockAdjProduct)}
        onClose={closeStockAdj}
        title="Ajustar estoque"
        panelClassName="w-[min(480px,94vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        {stockAdjProduct && (() => {
          const currentQty = stockAdjProduct.stock ?? 0;
          const newQty = Number(stockAdjQuantity);
          const delta = Number.isFinite(newQty) && newQty >= 0 ? Math.round(newQty) - Math.round(currentQty) : null;
          return (
            <div className="space-y-5">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
                <p className="text-sm font-semibold text-[#eef3f9]">{stockAdjProduct.name}</p>
                <p className="mt-1 text-xs text-[#9fb2ca]">Estoque atual: <span className="font-semibold text-[#dbe7f7]">{currentQty}</span></p>
              </div>
              {stockAdjError ? (
                <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">{stockAdjError}</div>
              ) : null}
              <label className="block space-y-2">
                <span className={labelCls}>Nova quantidade</span>
                <input
                  className={inputCls}
                  type="number"
                  min="0"
                  step="1"
                  value={stockAdjQuantity}
                  onChange={(e) => {
                    setStockAdjQuantity(e.target.value);
                    setStockAdjError(null);
                  }}
                  autoFocus
                />
              </label>
              {delta !== null && delta !== 0 && (
                <div className="space-y-2">
                  <span className={labelCls}>Tipo de movimentação</span>
                  <div className={`${inputCls} flex items-center`}>
                    {INVENTORY_MOVEMENT_TYPES[delta > 0 ? 4 : 5].name}
                  </div>
                  <p className={`text-xs font-medium ${delta > 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {delta > 0 ? `+${delta}` : `${delta}`} unidade{Math.abs(delta) !== 1 ? 's' : ''}
                  </p>
                </div>
              )}
              {delta === 0 && (
                <p className="text-xs text-[#9fb2ca]">Quantidade igual ao estoque atual — nenhuma movimentação será criada.</p>
              )}
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={closeStockAdj}
                  disabled={stockAdjSaving}
                  className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => { void applyStockAdj(); }}
                  disabled={stockAdjSaving || delta === null}
                  className="inline-flex min-w-[120px] items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {stockAdjSaving ? (<><ButtonSpinner className="text-background" />Salvando...</>) : 'Salvar'}
                </button>
              </div>
            </div>
          );
        })()}
      </ModalShell>

      <ModalShell
        open={Boolean(brandToDelete)}
        onClose={() => {
          if (brandDeleting) return;
          setBrandToDelete(null);
        }}
        title="Confirmar exclusão"
      >
        <div className="space-y-5">
          <p className="text-sm text-text-secondary">
            Tem certeza que deseja remover a marca{' '}
            <span className="font-semibold text-white">{brandToDelete?.name}</span>?
          </p>
          <p className="text-xs text-[#9fb2ca]">
            A marca será inativada no banco de dados e deixará de aparecer na lista de marcas ativas.
          </p>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setBrandToDelete(null)}
              disabled={brandDeleting}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => { void onConfirmDeleteBrand(); }}
              disabled={brandDeleting}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-500/90 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {brandDeleting ? (
                <>
                  <ButtonSpinner />
                  Removendo...
                </>
              ) : (
                'Remover marca'
              )}
            </button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
};

export default ProductsPage;
