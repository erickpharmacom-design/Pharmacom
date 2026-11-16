import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Minus,
  Package,
  Percent,
  Phone,
  Plus,
  ReceiptText,
  Search,
  Send,
  Shield,
  Tag,
  Truck,
  User,
  X,
  type LucideIcon
} from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import ModalShell from '@/components/ui/ModalShell';
import Button from '@/components/ui/Button';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import RefreshButton from '@/components/ui/RefreshButton';
import PhoneNumberField, {
  DEFAULT_PHONE_COUNTRY,
  formatPhoneDisplay,
  getPhoneFieldFeedback,
  phoneFieldValueToDigits,
  type PhoneFieldValue
} from '@/components/ui/PhoneNumberField';
import ManualSaleDialog from '@/pages/catalog/ManualSaleDialog';
import {
  getAllClients,
  getMetaProducts,
  sendCatalogToClient,
  sendManualCatalog,
  type CatalogClient,
  type MetaProduct
} from '@/services/catalog.service';
import CarrierPicker from '@/components/orders/CarrierPicker';
import { useStateCarriers } from '@/hooks/useStateCarriers';
import { suggestCarrier, type Carrier } from '@/utils/carrier';
import { computeCartQuote, INSURANCE_PERCENT } from '@/utils/cartQuote';
import { getShippingRate } from '@/services/shipping.service';
import { GLASS_CARD, GLASS_DIVIDER, GLASS_FIELD } from '@/styles/glass';
import Select from '@/components/ui/Select';

const parsePriceBRL = (price: string): string => {
  const num = parseFloat(price);
  if (!Number.isFinite(num)) return price;
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(num);
};

const formatBRL = (value: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

const UFS = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA',
  'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'
];

const formatFixedDisplay = (digits: string): string => {
  if (!digits) return '';
  const num = parseInt(digits, 10) / 100;
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num);
};

// Rodapé do modal sempre visível: compensa o padding da área de rolagem do ModalShell
// (o ! na margem vence o margin-bottom: 0 que o space-y do pai aplica).
const STICKY_FOOTER =
  'sticky bottom-[calc(-1.25rem-env(safe-area-inset-bottom))] z-10 -mx-5 !mb-[calc(-1.25rem-env(safe-area-inset-bottom))] border-t border-line bg-background px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 sm:-bottom-6 sm:-mx-6 sm:!-mb-6 sm:px-6 sm:pb-6';

const Thumb = ({ src, size = 'md' }: { src?: string; size?: 'sm' | 'md' }) => {
  const box = size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  return src ? (
    <img src={src} alt="" loading="lazy" className={`${box} shrink-0 rounded-lg bg-white/[0.04] object-contain`} />
  ) : (
    <span className={`flex ${box} shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-text-muted`} aria-hidden="true">
      <Package className="h-4 w-4" strokeWidth={1.6} />
    </span>
  );
};

const SelectMark = ({ selected }: { selected: boolean }) => (
  <span
    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition-colors ${
      selected ? 'bg-primary text-background' : 'ring-1 ring-inset ring-white/20 group-hover:ring-white/40'
    }`}
    aria-hidden="true"
  >
    {selected && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
  </span>
);

const QuantityStepper = ({
  value,
  label,
  onDecrease,
  onIncrease,
  decreaseDisabled = false,
  increaseDisabled = false
}: {
  value: number;
  label: string;
  onDecrease: () => void;
  onIncrease: () => void;
  decreaseDisabled?: boolean;
  increaseDisabled?: boolean;
}) => (
  <div className="flex shrink-0 items-center rounded-lg bg-white/[0.045]">
    <button
      type="button"
      onClick={onDecrease}
      disabled={decreaseDisabled}
      className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35"
      aria-label={`Diminuir quantidade de ${label}`}
    >
      <Minus className="h-3.5 w-3.5" />
    </button>
    <span className="w-6 text-center text-sm font-medium tabular-nums text-text-primary">{value}</span>
    <button
      type="button"
      onClick={onIncrease}
      disabled={increaseDisabled}
      className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35"
      aria-label={`Aumentar quantidade de ${label}`}
    >
      <Plus className="h-3.5 w-3.5" />
    </button>
  </div>
);

const ToggleRow = ({
  icon: Icon,
  title,
  description,
  checked,
  onToggle,
  last = false
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  last?: boolean;
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={onToggle}
    className={`flex w-full items-center gap-3 py-3 text-left ${last ? '' : `border-b ${GLASS_DIVIDER}`}`}
  >
    <Icon className={`h-5 w-5 shrink-0 ${checked ? 'text-primary' : 'text-text-secondary'}`} aria-hidden="true" />
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-medium text-text-primary">{title}</span>
      <span className="block text-[12.5px] text-text-secondary">{description}</span>
    </span>
    <span className={`h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors ${checked ? 'bg-primary' : 'bg-white/15'}`} aria-hidden="true">
      <span className={`block h-4 w-4 rounded-full bg-[#fff] transition-transform ${checked ? 'translate-x-4' : ''}`} />
    </span>
  </button>
);

const QuoteLine = ({
  label,
  value,
  hint,
  accent = false
}: {
  label: string;
  value: number | null;
  hint?: string;
  accent?: boolean;
}) => (
  <div className="flex items-baseline justify-between gap-3">
    <span className="min-w-0 truncate text-text-secondary">
      {label}
      {hint && <span className="ml-1.5 text-[12px] text-text-muted">· {hint}</span>}
    </span>
    <span className={`shrink-0 tabular-nums ${accent ? 'text-primary' : 'text-text-primary'}`}>
      {value === null ? '—' : value < 0 ? `−${formatBRL(-value)}` : formatBRL(value)}
    </span>
  </div>
);

const RowsSkeleton = ({ label }: { label: string }) => (
  <div className="space-y-2" aria-busy="true" aria-label={label}>
    {Array.from({ length: 6 }, (_, index) => (
      <div key={index} className="flex items-center gap-4 rounded-xl border border-white/[0.06] bg-white/[0.025] px-4 py-3">
        <span className="h-5 w-5 animate-pulse rounded-md bg-white/[0.05]" />
        <span className="h-10 w-10 animate-pulse rounded-lg bg-white/[0.05]" />
        <span className="flex flex-1 flex-col gap-2">
          <span className="h-3.5 w-1/2 animate-pulse rounded bg-white/[0.06]" />
          <span className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
        </span>
      </div>
    ))}
  </div>
);

const CatalogSendPage = () => {
  const [loading, setLoading] = useState(true);
  const [products, setProducts] = useState<MetaProduct[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [selectedItems, setSelectedItems] = useState<Map<number, MetaProduct>>(new Map());

  const [modalOpen, setModalOpen] = useState(false);
  const [manualSaleOpen, setManualSaleOpen] = useState(false);
  const [sendMode, setSendMode] = useState<'standard' | 'manual'>('standard');
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [clientMode, setClientMode] = useState<'search' | 'phone'>('search');
  const [clientSearch, setClientSearch] = useState('');
  const [clients, setClients] = useState<CatalogClient[]>([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [selectedClient, setSelectedClient] = useState<CatalogClient | null>(null);
  // Só a escolha feita pelo usuário é guardada; sem ela, a etiqueta segue a transportadora do estado de entrega.
  const [carrierOverride, setCarrierOverride] = useState<Carrier | null>(null);
  // Telefone digitado: o destino do frete é informado à mão.
  const [manualUf, setManualUf] = useState('');
  const [manualCity, setManualCity] = useState('');
  const clientState =
    clientMode === 'search' ? (selectedClient?.state ?? '').trim().toUpperCase() : manualUf;
  const clientCity = (clientMode === 'search' ? selectedClient?.city ?? '' : manualCity).trim();
  const { map: configuredCarriers } = useStateCarriers();
  const suggestedCarrier = suggestCarrier(clientState, configuredCarriers);

  useEffect(() => {
    setCarrierOverride(null);
  }, [selectedClient, clientMode]);

  // Frete da tabela (tela Envios) para a cidade do cliente; sem a cidade nela, o do estado.
  useEffect(() => {
    if (!modalOpen || !/^[A-Z]{2}$/.test(clientState)) {
      setShippingRate(null);
      setLoadingShipping(false);
      return;
    }
    let cancelled = false;
    setLoadingShipping(true);
    const timer = window.setTimeout(() => {
      getShippingRate(clientState, clientCity)
        .then((rate) => {
          if (!cancelled) setShippingRate(rate ? { value: rate.shippingValue, source: rate.source } : null);
        })
        .catch(() => {
          if (!cancelled) setShippingRate(null);
        })
        .finally(() => {
          if (!cancelled) setLoadingShipping(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [modalOpen, clientState, clientCity]);
  const [manualPhone, setManualPhone] = useState<PhoneFieldValue>({
    country: DEFAULT_PHONE_COUNTRY,
    nationalNumber: ''
  });
  const [includeInsurance, setIncludeInsurance] = useState(false);
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('fixed');
  const [discountValue, setDiscountValue] = useState('');
  const [freeShipping, setFreeShipping] = useState(false);
  const [freeInsurance, setFreeInsurance] = useState(false);
  const [shippingRate, setShippingRate] = useState<{ value: number; source: 'city' | 'state' } | null>(null);
  const [loadingShipping, setLoadingShipping] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const searchIdRef = useRef(0);
  const isMountedRef = useRef(false);

  useEffect(() => {
    void (async () => {
      try {
        const data = await getMetaProducts();
        setProducts(data);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Falha ao carregar produtos.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!isMountedRef.current) {
      isMountedRef.current = true;
      return;
    }
    searchIdRef.current += 1;
    const id = searchIdRef.current;
    const term = search.trim();
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const data = await getMetaProducts(term || undefined);
        if (searchIdRef.current === id) setProducts(data);
      } catch {
      } finally {
        if (searchIdRef.current === id) setSearching(false);
      }
    }, term ? 500 : 0);
    return () => window.clearTimeout(timer);
  }, [search]);

  const refreshCatalog = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setLoadError(null);

    try {
      const data = await getMetaProducts(search.trim() || undefined);
      setProducts(data);
      toast.success('Catálogo atualizado', {
        description: 'Os produtos desta página foram atualizados com sucesso.'
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao atualizar o catálogo.';
      setLoadError(message);
      toast.error('Não foi possível atualizar', { description: message });
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, search]);

  const toggleSelect = useCallback((product: MetaProduct) => {
    const id = product.product_id;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setSelectedItems((prev) => {
      const next = new Map(prev);
      if (next.has(id)) next.delete(id);
      else next.set(id, product);
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
    setSelectedItems(new Map());
  }, []);

  const selectedProducts = Array.from(selectedItems.values());
  // Uma unidade de cada; a quantidade é escolhida na hora de enviar.
  const selectedSubtotal = selectedProducts.reduce((total, p) => {
    const price = parseFloat(p.price);
    return total + (Number.isFinite(price) ? price : 0);
  }, 0);

  const openModal = useCallback(async (mode: 'standard' | 'manual' = 'manual') => {
    setSendMode(mode);
    setQuantities(() => {
      const next: Record<number, number> = {};
      for (const id of selected) next[id] = 1;
      return next;
    });
    setModalOpen(true);
    setSendError(null);
    setSelectedClient(null);
    setClientSearch('');
    setManualPhone({ country: DEFAULT_PHONE_COUNTRY, nationalNumber: '' });
    setIncludeInsurance(true);
    setCarrierOverride(null);
    setDiscountEnabled(false);
    setDiscountType('fixed');
    setDiscountValue('');
    setFreeShipping(false);
    setFreeInsurance(false);
    setManualUf('');
    setManualCity('');
    setClientMode('search');
    setLoadingClients(true);
    try {
      const data = await getAllClients();
      setClients(data);
    } catch {
      setClients([]);
    } finally {
      setLoadingClients(false);
    }
  }, []);

  const filteredClients = clients.filter((c) => {
    const term = clientSearch.trim().toLowerCase();
    if (!term) return true;
    return (
      c.full_name.toLowerCase().includes(term) || c.phone.includes(term)
    );
  });

  const changeQuantity = useCallback((id: number, delta: number) => {
    setQuantities((prev) => {
      const current = prev[id] ?? 1;
      const next = Math.max(1, current + delta);
      return { ...prev, [id]: next };
    });
  }, []);

  const parsedDiscount = (() => {
    if (!discountEnabled) return null;
    const num =
      discountType === 'fixed'
        ? parseInt(discountValue || '0', 10) / 100
        : parseFloat(discountValue.replace(',', '.'));
    return Number.isFinite(num) && num > 0 ? { type: discountType, value: num } : null;
  })();
  const cartSubtotal = selectedProducts.reduce((total, p) => {
    const price = parseFloat(p.price);
    const quantity = sendMode === 'manual' ? quantities[p.product_id] ?? 1 : 1;
    return total + (Number.isFinite(price) ? price * quantity : 0);
  }, 0);
  const quote = computeCartQuote({
    subtotal: cartSubtotal,
    shipping: shippingRate?.value ?? null,
    includeInsurance,
    freeShipping,
    freeInsurance,
    discount: parsedDiscount
  });

  const handleSend = async () => {
    if (sending) return;
    const productIds = Array.from(selected);
    let phone = '';

    if (clientMode === 'search') {
      if (!selectedClient) {
        setSendError('Selecione um cliente da lista.');
        return;
      }
      phone = selectedClient.phone;
    } else {
      const digits = phoneFieldValueToDigits(manualPhone);
      if (!digits) {
        setSendError('Informe um telefone válido para o país selecionado.');
        return;
      }
      phone = digits;
    }

    let discount: { type: 'percentage' | 'fixed'; value: number } | undefined;
    if (discountEnabled) {
      const num =
        discountType === 'fixed'
          ? parseInt(discountValue || '0', 10) / 100
          : parseFloat(discountValue.replace(',', '.'));
      if (!Number.isFinite(num) || num <= 0) {
        setSendError('Informe um valor de desconto válido (maior que zero).');
        return;
      }
      if (discountType === 'percentage' && num >= 100) {
        setSendError('O desconto percentual deve ser menor que 100%.');
        return;
      }
      discount = { type: discountType, value: num };
    }
    if (quote.missingShipping) {
      setSendError(
        clientMode === 'phone'
          ? 'Para dar frete grátis, informe o estado e a cidade do cliente.'
          : 'Sem o frete da cidade do cliente não dá para calcular o frete grátis.'
      );
      return;
    }
    // Frete/seguro grátis: o WhatsApp não tem esses campos, então vão embutidos num desconto fixo.
    if (freeShipping || freeInsurance) discount = quote.sentDiscount ?? undefined;
    const sendInsurance = includeInsurance || freeInsurance;

    setSending(true);
    setSendError(null);
    try {
      if (sendMode === 'manual') {
        await sendManualCatalog(
          productIds.map((id) => ({ id, quantity: quantities[id] ?? 1 })),
          phone,
          {
            includeInsurance: sendInsurance,
            discount,
            sendProductsToClient: true,
          },
          carrierOverride
        );
      } else {
        await sendCatalogToClient(productIds, phone, sendInsurance, discount, carrierOverride);
      }
      toast.success('Catálogo enviado com sucesso!', {
        description: `${productIds.length} produto${productIds.length !== 1 ? 's' : ''} enviado${productIds.length !== 1 ? 's' : ''} ao cliente.`
      });
      setModalOpen(false);
      clearSelection();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Falha ao enviar catálogo.');
    } finally {
      setSending(false);
    }
  };

  const pluralS = (count: number) => (count !== 1 ? 's' : '');

  const header = (
    <PageHeader
      title="Enviar catálogo"
      description="Selecione produtos do catálogo Meta e envie ao cliente pelo WhatsApp."
    />
  );

  if (loading) {
    return (
      <div className="space-y-6">
        {header}
        <RowsSkeleton label="Carregando catálogo" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      {header}

      {loadError && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{loadError}</p>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8">
        {/* Lista de produtos */}
        <div className="min-w-0 space-y-3">
          <div className="flex min-w-0 items-center gap-2">
            <label className={`group flex h-12 min-w-0 flex-1 items-center gap-3 px-4 ${GLASS_FIELD}`}>
              <Search className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-focus-within:text-primary" aria-hidden="true" />
              <input
                className="min-w-0 flex-1 bg-transparent text-[15px] text-text-primary outline-none placeholder:text-text-muted"
                placeholder="Buscar produtos..."
                aria-label="Buscar produto por nome"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {searching && <ButtonSpinner className="text-text-secondary" />}
              {search && !searching && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="-mr-1 flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:text-text-primary"
                  aria-label="Limpar busca"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </label>
            <RefreshButton
              loading={refreshing}
              onClick={() => {
                void refreshCatalog();
              }}
              label="Atualizar catálogo"
            />
          </div>
          <p className="px-1 text-[13px] text-text-secondary" aria-live="polite">
            {searching
              ? 'Buscando produtos…'
              : refreshing
                ? 'Atualizando catálogo…'
                : `${products.length} produto${pluralS(products.length)}${
                    selected.size > 0 ? ` · ${selected.size} selecionado${pluralS(selected.size)}` : ''
                  }`}
          </p>

          {refreshing ? (
            <RowsSkeleton label="Atualizando produtos do catálogo" />
          ) : products.length === 0 ? (
            <p className="rounded-xl border border-white/[0.06] bg-white/[0.025] py-12 text-center text-sm text-text-secondary">
              Nenhum produto encontrado. Ajuste a busca.
            </p>
          ) : (
            <ul className="space-y-2">
              {products.map((product) => {
                const isSelected = selected.has(product.product_id);
                const outOfStock = product.stock <= 0;
                return (
                  <li key={product.product_id}>
                    <button
                      type="button"
                      onClick={() => toggleSelect(product)}
                      aria-pressed={isSelected}
                      className={`group flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60 sm:gap-4 sm:px-4 ${
                        isSelected
                          ? 'border-primary/30 bg-primary/[0.06] backdrop-blur-md'
                          : 'border-white/[0.06] bg-white/[0.025] backdrop-blur-md hover:border-white/[0.12] hover:bg-white/[0.04]'
                      }`}
                    >
                      <SelectMark selected={isSelected} />
                      <Thumb src={product.image_link} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-medium text-text-primary">{product.title}</p>
                        <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[13px] text-text-secondary">
                          {product.brand ? <span className="truncate">{product.brand}</span> : null}
                          <span className="shrink-0 tabular-nums text-text-muted">#{product.product_id}</span>
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-0.5">
                        <span className="text-[15px] font-semibold tabular-nums text-text-primary">
                          {parsePriceBRL(product.price)}
                        </span>
                        <span className={`text-[13px] tabular-nums ${outOfStock ? 'text-danger' : 'text-text-secondary'}`}>
                          {outOfStock ? 'Sem estoque' : `${product.stock} em estoque`}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Seleção fixa ao lado — só no desktop */}
        <aside
          className="sticky top-6 hidden rounded-2xl border border-white/[0.06] bg-white/[0.025] backdrop-blur-md p-5 lg:block"
          aria-label="Produtos selecionados"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-text-primary">Selecionados</h2>
            <span
              className={`flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-[13px] font-semibold tabular-nums ${
                selected.size > 0 ? 'bg-primary/15 text-primary' : 'bg-white/[0.06] text-text-secondary'
              }`}
            >
              {selected.size}
            </span>
          </div>

          {selected.size === 0 ? (
            <p className="py-6 text-[13px] text-text-secondary">
              Clique nos produtos para adicioná-los ao envio.
            </p>
          ) : (
            <>
              <ul className="mt-3 max-h-[24rem] overflow-y-auto">
                {selectedProducts.map((p) => (
                  <li key={p.product_id} className="flex items-center gap-2.5 border-b border-white/[0.06] py-3">
                    <Thumb src={p.image_link} size="sm" />
                    <span className="line-clamp-2 min-w-0 flex-1 text-[13px] text-text-primary">{p.title}</span>
                    <button
                      type="button"
                      onClick={() => toggleSelect(p)}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
                      aria-label={`Remover ${p.title}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>

              <div className="flex items-baseline justify-between gap-3 pt-4">
                <span className="text-[13px] text-text-secondary">Subtotal</span>
                <span className="text-lg font-semibold tabular-nums text-text-primary">{formatBRL(selectedSubtotal)}</span>
              </div>

              {manualSaleOpen ? null : (
                <div className="mt-4 flex flex-col gap-2">
                  <Button variant="primary" onClick={() => void openModal('manual')} className="w-full">
                    <Send className="h-4 w-4" />
                    Enviar ao cliente
                  </Button>
                  <Button variant="secondary" onClick={() => setManualSaleOpen(true)} className="w-full">
                    <ReceiptText className="h-4 w-4" />
                    Registrar venda manual
                  </Button>
                  <Button variant="ghost" size="sm" onClick={clearSelection} className="w-full">
                    Limpar seleção
                  </Button>
                </div>
              )}
            </>
          )}
        </aside>
      </div>

      {/* Barra fixa no celular, logo acima da navegação inferior (MobileBottomNav: 3.5rem + borda). */}
      {selected.size > 0 && !manualSaleOpen ? (
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] z-40 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-text-primary">
                <span className="tabular-nums">{selected.size}</span> selecionado{pluralS(selected.size)}
              </p>
              <button
                type="button"
                onClick={clearSelection}
                className="text-[12.5px] text-text-secondary transition-colors hover:text-text-primary"
              >
                Limpar seleção
              </button>
            </div>
            <Button
              variant="secondary"
              iconOnly
              onClick={() => setManualSaleOpen(true)}
              aria-label="Registrar venda manual"
              title="Registrar venda manual"
            >
              <ReceiptText className="h-4 w-4" />
            </Button>
            <Button variant="primary" onClick={() => void openModal('manual')}>
              <Send className="h-4 w-4" />
              Enviar ao cliente
            </Button>
          </div>
        </div>
      ) : null}

      {/* Confirmação de envio */}
      <ModalShell
        open={modalOpen}
        onClose={() => {
          if (!sending) setModalOpen(false);
        }}
        title="Enviar catálogo ao cliente"
        panelClassName="w-full bg-background sm:w-[min(620px,96vw)] lg:w-[min(860px,94vw)]"
      >
        <div className="space-y-7">
          {/* Produtos selecionados */}
          <section className="space-y-2">
            <h4 className="text-[13px] text-text-secondary">
              Produtos selecionados <span className="tabular-nums">({selectedProducts.length})</span>
            </h4>
            <ul className={`max-h-[240px] overflow-y-auto px-3 ${GLASS_CARD}`}>
              {selectedProducts.map((p) => (
                <li key={p.product_id} className={`flex items-center gap-3 border-b ${GLASS_DIVIDER} py-2.5 last:border-b-0`}>
                  <Thumb src={p.image_link} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-text-primary">{p.title}</p>
                    <p className="truncate text-[12.5px] text-text-secondary">
                      {p.brand} · <span className="tabular-nums">{parsePriceBRL(p.price)}</span>
                    </p>
                  </div>
                  {sendMode === 'manual' && (
                    <QuantityStepper
                      value={quantities[p.product_id] ?? 1}
                      label={p.title}
                      onDecrease={() => changeQuantity(p.product_id, -1)}
                      onIncrease={() => changeQuantity(p.product_id, 1)}
                      decreaseDisabled={(quantities[p.product_id] ?? 1) <= 1}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>

          {/* Destinatário */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-[15px] font-semibold text-text-primary">Destinatário</h4>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Como informar o destinatário">
                {([
                  { mode: 'search' as const, label: 'Buscar cliente', icon: User },
                  { mode: 'phone' as const, label: 'Digitar telefone', icon: Phone }
                ]).map(({ mode, label, icon: Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={clientMode === mode}
                    onClick={() => {
                      setClientMode(mode);
                      setSelectedClient(null);
                      setSendError(null);
                    }}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors ${
                      clientMode === mode
                        ? 'bg-white/[0.08] font-medium text-text-primary'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {clientMode === 'search' && (
              <div className="space-y-2">
                {!selectedClient && (
                  <label className={`group flex h-11 items-center gap-2.5 px-3.5 ${GLASS_FIELD}`}>
                    <Search className="h-4 w-4 shrink-0 text-text-secondary transition-colors group-focus-within:text-primary" aria-hidden="true" />
                    <input
                      className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
                      placeholder="Buscar por nome ou telefone"
                      aria-label="Buscar cliente por nome ou telefone"
                      value={clientSearch}
                      onChange={(e) => setClientSearch(e.target.value)}
                    />
                    {loadingClients && <ButtonSpinner className="text-text-secondary" />}
                    {clientSearch && (
                      <button
                        type="button"
                        onClick={() => setClientSearch('')}
                        className="-mr-1 flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:text-text-primary"
                        aria-label="Limpar busca de cliente"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </label>
                )}

                {selectedClient ? (
                  <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/[0.06] px-3.5 py-2.5 backdrop-blur-md">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
                      {selectedClient.full_name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-text-primary">{selectedClient.full_name}</p>
                      <p className="text-[12.5px] tabular-nums text-text-secondary">
                        {formatPhoneDisplay(selectedClient.phone)}
                      </p>
                    </div>
                    <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => setSelectedClient(null)}
                      aria-label="Remover cliente selecionado"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <div className={`max-h-[240px] overflow-y-auto px-2 ${GLASS_CARD}`}>
                    {filteredClients.length === 0 ? (
                      <p className="py-6 text-center text-sm text-text-secondary">
                        {loadingClients ? 'Carregando clientes…' : 'Nenhum cliente encontrado.'}
                      </p>
                    ) : (
                      <ul>
                        {filteredClients.slice(0, 50).map((client) => (
                          <li key={client.client_id} className={`border-b ${GLASS_DIVIDER} last:border-b-0`}>
                            <button
                              type="button"
                              onClick={() => setSelectedClient(client)}
                              className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-xs font-semibold text-text-secondary">
                                {client.full_name.charAt(0).toUpperCase()}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm text-text-primary">{client.full_name}</span>
                                <span className="block text-[12.5px] tabular-nums text-text-secondary">
                                  {formatPhoneDisplay(client.phone)}
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {clientMode === 'phone' && (
              <div className="space-y-2">
                <p className="text-[13px] text-text-secondary" aria-live="polite">
                  {getPhoneFieldFeedback(manualPhone)}
                </p>
                <PhoneNumberField
                  value={manualPhone}
                  onChange={(value) => { setManualPhone(value); setSendError(null); }}
                />
                <div className="flex gap-2">
                  <label className={`flex h-11 w-24 shrink-0 items-center px-2 ${GLASS_FIELD}`}>
                    <Select
                      className="w-full bg-transparent text-sm text-text-primary outline-none"
                      aria-label="Estado do cliente"
                      value={manualUf}
                      onChange={(e) => { setManualUf(e.target.value); setSendError(null); }}
                    >
                      <option value="" className="bg-background">UF</option>
                      {UFS.map((uf) => (
                        <option key={uf} value={uf} className="bg-background">{uf}</option>
                      ))}
                    </Select>
                  </label>
                  <label className={`flex h-11 min-w-0 flex-1 items-center px-3.5 ${GLASS_FIELD}`}>
                    <input
                      className="min-w-0 flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
                      placeholder="Cidade (para calcular o frete)"
                      aria-label="Cidade do cliente"
                      value={manualCity}
                      onChange={(e) => { setManualCity(e.target.value); setSendError(null); }}
                    />
                  </label>
                </div>
              </div>
            )}
          </section>

          {/* Opções adicionais */}
          <section className="space-y-3">
            <h4 className="text-[15px] font-semibold text-text-primary">Opções adicionais</h4>
            <div className={`px-4 ${GLASS_CARD}`}>
            <div className={`border-b ${GLASS_DIVIDER} py-3`}>
              <CarrierPicker
                selected={carrierOverride ?? suggestedCarrier}
                suggested={suggestedCarrier}
                state={clientState}
                onSelect={(carrier) => { setCarrierOverride(carrier); setSendError(null); }}
                emptyHint="Sem estado do cliente: sem escolha, vale a transportadora do estado de entrega."
              />
            </div>
            <div>
              <ToggleRow
                icon={Shield}
                title="Incluir seguro"
                description="Cliente deseja adicionar seguro ao pedido"
                checked={includeInsurance || freeInsurance}
                onToggle={() => {
                  const next = !(includeInsurance || freeInsurance);
                  setIncludeInsurance(next);
                  if (!next) setFreeInsurance(false);
                }}
              />
              <ToggleRow
                icon={Shield}
                title="Seguro grátis"
                description="O seguro vai no pedido e o valor dele entra no desconto"
                checked={freeInsurance}
                onToggle={() => {
                  setFreeInsurance((v) => !v);
                  setIncludeInsurance(true);
                  setSendError(null);
                }}
              />
              <ToggleRow
                icon={Truck}
                title="Frete grátis"
                description="O valor do frete da cidade do cliente entra no desconto"
                checked={freeShipping}
                onToggle={() => { setFreeShipping((v) => !v); setSendError(null); }}
              />
              <ToggleRow
                icon={Tag}
                title="Aplicar desconto"
                description="Percentual ou valor fixo sobre os produtos"
                checked={discountEnabled}
                onToggle={() => { setDiscountEnabled((v) => !v); setSendError(null); }}
                last={!discountEnabled}
              />

              {discountEnabled && (
                <div className="space-y-2 pb-4 pl-8 pt-3">
                  <div className="flex items-center gap-1" role="radiogroup" aria-label="Tipo de desconto">
                    {([
                      { type: 'fixed' as const, label: 'Valor fixo' },
                      { type: 'percentage' as const, label: 'Percentual' }
                    ]).map(({ type, label }) => (
                      <button
                        key={type}
                        type="button"
                        role="radio"
                        aria-checked={discountType === type}
                        onClick={() => { setDiscountType(type); setDiscountValue(''); setSendError(null); }}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors ${
                          discountType === type
                            ? 'bg-white/[0.08] font-medium text-text-primary'
                            : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {type === 'fixed' ? <span className="text-xs font-semibold">R$</span> : <Percent className="h-3.5 w-3.5" />}
                        {label}
                      </button>
                    ))}
                  </div>

                  <label className={`flex h-11 items-center gap-2 px-3.5 sm:max-w-xs ${GLASS_FIELD}`}>
                    {discountType === 'percentage' ? (
                      <Percent className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
                    ) : (
                      <span className="shrink-0 text-sm text-text-secondary">R$</span>
                    )}
                    <input
                      className="min-w-0 flex-1 bg-transparent text-sm tabular-nums text-text-primary outline-none placeholder:text-text-muted"
                      type="text"
                      inputMode="decimal"
                      aria-label="Valor do desconto"
                      placeholder={discountType === 'percentage' ? 'Ex.: 10' : '0,00'}
                      value={discountType === 'fixed' ? formatFixedDisplay(discountValue) : discountValue}
                      onChange={(e) => {
                        if (discountType === 'fixed') {
                          setDiscountValue(e.target.value.replace(/\D/g, ''));
                        } else {
                          setDiscountValue(e.target.value);
                        }
                        setSendError(null);
                      }}
                    />
                    {discountValue && (
                      <button
                        type="button"
                        onClick={() => setDiscountValue('')}
                        className="-mr-1 flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:text-text-primary"
                        aria-label="Limpar desconto"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </label>
                  <p className="text-[12.5px] text-text-secondary">
                    {discountType === 'percentage'
                      ? 'Informe o percentual de desconto (ex.: 10 para 10%).'
                      : 'Informe o valor fixo a descontar em reais (ex.: 25,00).'}
                  </p>
                </div>
              )}
            </div>
            </div>
          </section>

          {/* Calculadora: o que o checkout do WhatsApp vai cobrar */}
          <section className="space-y-3">
            <h4 className="text-[15px] font-semibold text-text-primary">Resumo do pedido</h4>
            <div className={`space-y-1.5 px-4 py-3.5 text-sm ${GLASS_CARD}`}>
              <QuoteLine label="Produtos" value={quote.subtotal} />
              <QuoteLine
                label={`Frete${clientState ? ` (${clientCity ? `${clientCity}/` : ''}${clientState})` : ''}`}
                value={quote.shipping}
                hint={
                  loadingShipping
                    ? 'Calculando…'
                    : quote.shipping === null
                      ? clientMode === 'phone' ? 'Informe UF e cidade' : 'Selecione o cliente'
                      : shippingRate?.source === 'state' ? 'valor do estado' : undefined
                }
              />
              {quote.insurance > 0 && <QuoteLine label={`Seguro (${INSURANCE_PERCENT}%)`} value={quote.insurance} />}
              {quote.sellerDiscount > 0 && <QuoteLine label="Desconto do vendedor" value={-quote.sellerDiscount} />}
              {quote.freeShippingDiscount > 0 && <QuoteLine label="Frete grátis" value={-quote.freeShippingDiscount} accent />}
              {quote.freeInsuranceDiscount > 0 && <QuoteLine label="Seguro grátis" value={-quote.freeInsuranceDiscount} accent />}
              <div className={`!mt-2.5 flex items-baseline justify-between border-t ${GLASS_DIVIDER} pt-2.5`}>
                <span className="font-medium text-text-primary">Cliente paga no PIX</span>
                <span className="text-base font-semibold tabular-nums text-text-primary">{formatBRL(quote.totalPix)}</span>
              </div>
              {(freeShipping || freeInsurance) && quote.sentDiscount && (
                <p className="text-[12.5px] text-text-secondary">
                  Vai para o WhatsApp como desconto de{' '}
                  <span className="font-medium tabular-nums text-text-primary">{formatBRL(quote.sentDiscount.value)}</span>.
                </p>
              )}
              <p className="text-[12.5px] text-text-secondary">
                No cartão o checkout não aplica desconto nem seguro: {formatBRL(quote.totalCard)}.
                {' '}Valores estimados pelo preço do catálogo e pelo endereço {clientMode === 'phone' ? 'informado' : 'cadastrado'}.
              </p>
            </div>
          </section>

          {sendError && (
            <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">{sendError}</p>
          )}

          <div className={`${STICKY_FOOTER} flex items-center gap-2 sm:justify-end`}>
            <Button variant="ghost" onClick={() => setModalOpen(false)} disabled={sending}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSend()}
              disabled={sending}
              className="flex-1 sm:min-w-[150px] sm:flex-none"
            >
              {sending ? (
                <>
                  <ButtonSpinner />
                  Enviando…
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Enviar catálogo
                </>
              )}
            </Button>
          </div>
        </div>
      </ModalShell>

      <ManualSaleDialog
        open={manualSaleOpen}
        products={selectedProducts}
        onClose={() => setManualSaleOpen(false)}
        onComplete={() => {
          setManualSaleOpen(false);
          clearSelection();
          (async () => {
            try {
              const data = await getMetaProducts();
              setProducts(data);
            } catch (err) {
              setLoadError(err instanceof Error ? err.message : 'Falha ao recarregar produtos.');
            }
          })();
        }}
      />
    </div>
  );
};

export default CatalogSendPage;
