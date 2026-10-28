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
  ShoppingCart,
  Tag,
  User,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import ModalShell from '@/components/ui/ModalShell';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import RefreshButton from '@/components/ui/RefreshButton';
import SectionCard from '@/components/ui/SectionCard';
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

const parsePriceBRL = (price: string): string => {
  const num = parseFloat(price);
  if (!Number.isFinite(num)) return price;
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(num);
};

const formatFixedDisplay = (digits: string): string => {
  if (!digits) return '';
  const num = parseInt(digits, 10) / 100;
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num);
};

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
  // Só a escolha feita pelo usuário é guardada; sem ela, a etiqueta segue a regra pelo endereço de entrega.
  const [carrierOverride, setCarrierOverride] = useState<Carrier | null>(null);
  const clientState = clientMode === 'search' ? (selectedClient?.state ?? '').trim().toUpperCase() : '';
  const { map: configuredCarriers } = useStateCarriers();
  const suggestedCarrier = suggestCarrier(clientState, configuredCarriers);

  useEffect(() => {
    setCarrierOverride(null);
  }, [selectedClient, clientMode]);
  const [manualPhone, setManualPhone] = useState<PhoneFieldValue>({
    country: DEFAULT_PHONE_COUNTRY,
    nationalNumber: ''
  });
  const [includeInsurance, setIncludeInsurance] = useState(false);
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('fixed');
  const [discountValue, setDiscountValue] = useState('');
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

    setSending(true);
    setSendError(null);
    try {
      if (sendMode === 'manual') {
        await sendManualCatalog(
          productIds.map((id) => ({ id, quantity: quantities[id] ?? 1 })),
          phone,
          {
            includeInsurance,
            discount,
            sendProductsToClient: true,
          },
          carrierOverride
        );
      } else {
        await sendCatalogToClient(productIds, phone, includeInsurance, discount, carrierOverride);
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

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Enviar Catálogo"
          description="Selecione produtos do catálogo Meta e envie ao cliente via WhatsApp"
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando catálogo..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 lg:pb-0">
      <PageHeader
        title="Enviar Catálogo"
        description="Selecione produtos do catálogo Meta e envie ao cliente via WhatsApp"
      />

      {loadError && (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {loadError}
        </div>
      )}

      <div className="flex gap-6 items-start">
        {/* Product grid */}
        <div className="min-w-0 flex-1">
          <div className="mb-4 flex items-center gap-2">
            <div className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 transition-colors focus-within:border-primary/45 focus-within:bg-white/[0.06]">
              <Search className="h-4 w-4 shrink-0 text-text-secondary/90 transition-colors group-focus-within:text-primary" />
              <input
                className="min-w-0 flex-1 bg-transparent text-sm text-[#eef5ff] outline-none placeholder:text-text-secondary/75"
                placeholder="Buscar produto por nome..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {searching && <ButtonSpinner className="text-text-secondary" />}
              {search && !searching && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="text-text-secondary transition-colors hover:text-white"
                  aria-label="Limpar busca"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <RefreshButton
              loading={refreshing}
              onClick={() => {
                void refreshCatalog();
              }}
              label="Atualizar catálogo"
            />
          </div>

          {refreshing ? (
            <div
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
              aria-label="Atualizando produtos do catálogo"
              aria-busy="true"
            >
              {Array.from({ length: 8 }, (_, index) => (
                <div
                  key={`catalog-loading-${index}`}
                  className="animate-pulse rounded-2xl border border-white/10 bg-white/[0.025] p-3"
                  aria-hidden="true"
                >
                  <div className="aspect-square rounded-xl bg-white/[0.07]" />
                  <div className="mt-3 h-3.5 w-4/5 rounded-full bg-white/[0.08]" />
                  <div className="mt-2 h-3 w-2/5 rounded-full bg-white/[0.06]" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="py-16 text-center text-sm text-text-secondary">
              Nenhum produto encontrado.
            </div>
          ) : (
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 xl:grid-cols-4">
              {products.map((product) => {
                const isSelected = selected.has(product.product_id);
                return (
                  <button
                    key={product.product_id}
                    type="button"
                    onClick={() => toggleSelect(product)}
                    className={`group relative flex flex-col rounded-2xl border p-3 text-left transition-all duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
                      isSelected
                        ? 'border-primary/55 bg-primary/[0.07] shadow-[0_0_0_1px_rgba(63,169,245,0.25),0_4px_20px_rgba(63,169,245,0.1)]'
                        : 'border-white/10 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.045]'
                    }`}
                  >
                    {/* Selection indicator */}
                    <div
                      className={`absolute right-2.5 top-2.5 z-10 flex h-6 w-6 items-center justify-center rounded-full border transition-all duration-200 ${
                        isSelected
                          ? 'border-primary bg-primary shadow-[0_0_10px_rgba(63,169,245,0.45)] scale-100'
                          : 'border-white/20 bg-white/[0.05] scale-90 opacity-60 group-hover:opacity-100'
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5 text-background" strokeWidth={3} />}
                    </div>

                    {/* Product image */}
                    <div className="mb-3 aspect-square w-full overflow-hidden rounded-xl bg-white/[0.04]">
                      {product.image_link ? (
                        <img
                          src={product.image_link}
                          alt={product.title}
                          className="h-full w-full object-contain p-1.5 transition-transform duration-300 group-hover:scale-105"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[#6f8299]">
                          <Package className="h-8 w-8" />
                        </div>
                      )}
                    </div>

                    {/* Info */}
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <p className="truncate text-xs font-medium text-[#9fb2ca]">
                          {product.brand}
                        </p>
                        <span className="shrink-0 text-[10px] tabular-nums text-[#3a5a78]">
                          #{product.product_id}
                        </span>
                      </div>
                      <p className="line-clamp-2 text-sm font-semibold leading-snug text-[#eef3f9]">
                        {product.title}
                      </p>
                      <p className="mt-1 text-sm font-bold tabular-nums text-primary/90">
                        {parsePriceBRL(product.price)}
                      </p>
                      <div
                        className={`mt-0.5 text-[11px] font-medium ${
                          product.stock > 0 ? 'text-emerald-400' : 'text-[#9fb2ca]'
                        }`}
                      >
                        {product.stock > 0
                          ? `${product.stock} em estoque`
                          : 'Sem estoque'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky cart sidebar — desktop only */}
        <div className="hidden w-72 shrink-0 lg:block">
          <div className="sticky top-6 rounded-2xl border border-white/10 bg-[rgba(13,21,35,0.88)] p-5 backdrop-blur-xl">
            <div className="mb-4 flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-primary" />
              <span className="text-sm font-semibold text-[#e3ebf7]">Selecionados</span>
              {selected.size > 0 && (
                <span className="ml-auto flex h-6 min-w-[1.5rem] items-center justify-center rounded-full bg-primary/20 px-2 text-xs font-bold text-primary">
                  {selected.size}
                </span>
              )}
            </div>

            {selected.size === 0 ? (
              <p className="py-8 text-center text-xs text-text-secondary">
                Clique nos produtos para adicioná-los ao envio.
              </p>
            ) : (
              <>
                <ul className="mb-4 max-h-[22rem] space-y-2 overflow-y-auto">
                  {selectedProducts.map((p) => (
                    <li
                      key={p.product_id}
                      className="flex items-center gap-2 rounded-xl border border-white/8 bg-white/[0.03] px-2.5 py-2"
                    >
                      {p.image_link ? (
                        <img
                          src={p.image_link}
                          alt={p.title}
                          className="h-8 w-8 shrink-0 rounded-lg object-contain"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-[#6f8299]">
                          <Package className="h-4 w-4" />
                        </div>
                      )}
                      <span className="line-clamp-2 min-w-0 flex-1 text-xs font-medium text-[#dbe7f7]">
                        {p.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleSelect(p)}
                        className="shrink-0 text-text-secondary transition-colors hover:text-rose-300"
                        aria-label={`Remover ${p.title}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>

                {manualSaleOpen ? null : (
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => void openModal('manual')}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.3)] transition hover:bg-primary-dark"
                    >
                      <Send className="h-4 w-4" />
                      Enviar ao cliente
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualSaleOpen(true)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-primary/35 bg-primary/[0.06] px-4 py-3 text-sm font-semibold text-[#9fd5fb] transition hover:border-primary/60 hover:bg-primary/[0.11]"
                    >
                      <ReceiptText className="h-4 w-4" />
                      Registrar venda manual
                    </button>
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="w-full rounded-xl border border-white/10 px-4 py-2 text-xs font-medium text-text-secondary transition hover:border-white/20 hover:text-white"
                    >
                      Limpar seleção
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Mobile floating cart bar */}
      {selected.size > 0 && !manualSaleOpen ? (
        <div className="fixed inset-x-0 bottom-0 z-50 flex items-center gap-3 border-t border-white/15 bg-[rgba(10,17,28,0.97)] px-4 py-3 backdrop-blur-xl lg:hidden">
          <div className="flex items-center gap-2 text-sm text-[#e3ebf7]">
            <ShoppingCart className="h-4 w-4 text-primary" />
            <span className="font-bold text-primary">{selected.size}</span>
            <span className="text-text-secondary">
              produto{selected.size !== 1 ? 's' : ''} selecionado{selected.size !== 1 ? 's' : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={clearSelection}
            className="ml-auto text-xs text-text-secondary transition-colors hover:text-white"
          >
            Limpar
          </button>
          <button
            type="button"
            onClick={() => setManualSaleOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-primary/35 bg-primary/[0.07] px-3 py-2.5 text-sm font-semibold text-primary"
            aria-label="Registrar venda manual"
          >
            <ReceiptText className="h-4 w-4" />
            <span className="hidden sm:inline">Venda manual</span>
          </button>
          <button
            type="button"
            onClick={() => void openModal('manual')}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background"
          >
            <Send className="h-4 w-4" />
            Enviar ao cliente
          </button>
        </div>
      ) : null}

      {/* Send confirmation modal */}
      <ModalShell
        open={modalOpen}
        onClose={() => {
          if (!sending) setModalOpen(false);
        }}
        title="Enviar catálogo ao cliente"
        panelClassName="w-[min(620px,96vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <div className="space-y-5">
          {/* Selected products */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">
              Produtos selecionados ({selectedProducts.length})
            </p>
            <div className="max-h-[160px] overflow-y-auto rounded-xl border border-white/10 bg-white/[0.02]">
              {selectedProducts.map((p, i) => (
                <div
                  key={p.product_id}
                  className={`flex items-center gap-3 px-3 py-2.5 ${
                    i < selectedProducts.length - 1 ? 'border-b border-white/5' : ''
                  }`}
                >
                  {p.image_link ? (
                    <img
                      src={p.image_link}
                      alt={p.title}
                      className="h-9 w-9 shrink-0 rounded-lg object-contain"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-[#6f8299]">
                      <Package className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#dbe7f7]">{p.title}</p>
                    <p className="text-xs text-text-secondary">
                      {p.brand} · {parsePriceBRL(p.price)}
                    </p>
                  </div>
                  {sendMode === 'manual' && (
                    <div className="flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.03] p-0.5">
                      <button
                        type="button"
                        onClick={() => changeQuantity(p.product_id, -1)}
                        disabled={(quantities[p.product_id] ?? 1) <= 1}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition hover:bg-white/[0.06] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                        aria-label={`Diminuir quantidade de ${p.title}`}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-7 text-center text-sm font-semibold tabular-nums text-[#eef3f9]">
                        {quantities[p.product_id] ?? 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => changeQuantity(p.product_id, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition hover:bg-white/[0.06] hover:text-white"
                        aria-label={`Aumentar quantidade de ${p.title}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Recipient */}
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">
              Destinatário
            </p>

            {/* Mode toggle */}
            <div className="flex gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
              <button
                type="button"
                onClick={() => {
                  setClientMode('search');
                  setSelectedClient(null);
                  setSendError(null);
                }}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition ${
                  clientMode === 'search'
                    ? 'bg-primary/20 text-primary shadow-sm'
                    : 'text-text-secondary hover:text-white'
                }`}
              >
                <User className="h-4 w-4" />
                Buscar cliente
              </button>
              <button
                type="button"
                onClick={() => {
                  setClientMode('phone');
                  setSelectedClient(null);
                  setSendError(null);
                }}
                className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-medium transition ${
                  clientMode === 'phone'
                    ? 'bg-primary/20 text-primary shadow-sm'
                    : 'text-text-secondary hover:text-white'
                }`}
              >
                <Phone className="h-4 w-4" />
                Digitar telefone
              </button>
            </div>

            {clientMode === 'search' && (
              <div className="space-y-2">
                {!selectedClient && (
                  <div className="group flex items-center gap-2 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2.5 transition-colors focus-within:border-primary/45">
                    <Search className="h-4 w-4 shrink-0 text-text-secondary/90 transition-colors group-focus-within:text-primary" />
                    <input
                      className="min-w-0 flex-1 bg-transparent text-sm text-[#eef5ff] outline-none placeholder:text-text-secondary/75"
                      placeholder="Buscar por nome ou telefone..."
                      value={clientSearch}
                      onChange={(e) => setClientSearch(e.target.value)}
                    />
                    {loadingClients && <ButtonSpinner className="text-text-secondary" />}
                    {clientSearch && (
                      <button
                        type="button"
                        onClick={() => setClientSearch('')}
                        className="text-text-secondary transition-colors hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {selectedClient ? (
                  <div className="flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/[0.08] px-4 py-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20 text-sm font-bold text-primary">
                      {selectedClient.full_name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#eef3f9]">
                        {selectedClient.full_name}
                      </p>
                      <p className="text-xs text-text-secondary">{formatPhoneDisplay(selectedClient.phone)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedClient(null)}
                      className="shrink-0 text-text-secondary transition-colors hover:text-rose-300"
                      aria-label="Remover cliente selecionado"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="max-h-[180px] overflow-y-auto rounded-xl border border-white/10">
                    {filteredClients.length === 0 ? (
                      <p className="px-4 py-8 text-center text-sm text-text-secondary">
                        {loadingClients ? 'Carregando clientes...' : 'Nenhum cliente encontrado.'}
                      </p>
                    ) : (
                      filteredClients.slice(0, 50).map((client, i, arr) => (
                        <button
                          key={client.client_id}
                          type="button"
                          onClick={() => setSelectedClient(client)}
                          className={`flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.05] ${
                            i < arr.length - 1 ? 'border-b border-white/5' : ''
                          }`}
                        >
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-xs font-semibold text-[#9fb2ca]">
                            {client.full_name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-[#dbe7f7]">
                              {client.full_name}
                            </p>
                            <p className="text-xs text-text-secondary">{formatPhoneDisplay(client.phone)}</p>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {clientMode === 'phone' && (
              <div className="space-y-2">
                <p className="text-xs text-[#8fa5bb]" aria-live="polite">
                  {getPhoneFieldFeedback(manualPhone)}
                </p>
                <PhoneNumberField
                  value={manualPhone}
                  onChange={(value) => { setManualPhone(value); setSendError(null); }}
                />
              </div>
            )}
          </div>

          {/* Additional options */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">
              Opções adicionais
            </p>

            {/* Transportadora: a regra do estado já vem marcada; trocar guarda a escolha até o pagamento */}
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
              <CarrierPicker
                selected={carrierOverride ?? suggestedCarrier}
                suggested={suggestedCarrier}
                state={clientState}
                onSelect={(carrier) => { setCarrierOverride(carrier); setSendError(null); }}
                emptyHint="Sem estado do cliente: sem escolha, vale a regra pelo endereço de entrega."
              />
            </div>

            {/* Insurance toggle */}
            <button
              type="button"
              onClick={() => setIncludeInsurance((v) => !v)}
              className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition-all ${
                includeInsurance
                  ? 'border-emerald-400/50 bg-emerald-500/[0.09]'
                  : 'border-white/10 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.04]'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                  includeInsurance ? 'bg-emerald-500/20 text-emerald-400' : 'bg-white/[0.05] text-[#6f8299]'
                }`}
              >
                <Shield className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-semibold ${includeInsurance ? 'text-emerald-200' : 'text-[#dbe7f7]'}`}>
                  Incluir seguro
                </p>
                <p className="text-xs text-text-secondary">
                  Cliente deseja adicionar seguro ao pedido
                </p>
              </div>
              <div
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                  includeInsurance ? 'bg-emerald-500' : 'bg-white/15'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    includeInsurance ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </div>
            </button>

            {/* Discount toggle */}
            <button
              type="button"
              onClick={() => { setDiscountEnabled((v) => !v); setSendError(null); }}
              className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition-all ${
                discountEnabled
                  ? 'border-violet-400/50 bg-violet-500/[0.09]'
                  : 'border-white/10 bg-white/[0.025] hover:border-white/20 hover:bg-white/[0.04]'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                  discountEnabled ? 'bg-violet-500/20 text-violet-400' : 'bg-white/[0.05] text-[#6f8299]'
                }`}
              >
                <Tag className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-semibold ${discountEnabled ? 'text-violet-200' : 'text-[#dbe7f7]'}`}>
                  Aplicar desconto
                </p>
                <p className="text-xs text-text-secondary">
                  Percentual ou valor fixo sobre os produtos
                </p>
              </div>
              <div
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                  discountEnabled ? 'bg-violet-500' : 'bg-white/15'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    discountEnabled ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </div>
            </button>

            {/* Discount config panel */}
            {discountEnabled && (
              <div className="rounded-xl border border-violet-400/25 bg-violet-500/[0.06] p-4 space-y-3">
                {/* Type selector */}
                <div className="flex gap-1 rounded-lg border border-white/10 bg-white/[0.03] p-1">
                  <button
                    type="button"
                    onClick={() => { setDiscountType('fixed'); setDiscountValue(''); setSendError(null); }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-2 text-sm font-medium transition ${
                      discountType === 'fixed'
                        ? 'bg-violet-500/25 text-violet-300 shadow-sm'
                        : 'text-text-secondary hover:text-white'
                    }`}
                  >
                    <span className="text-xs font-bold">R$</span>
                    Valor fixo
                  </button>
                  <button
                    type="button"
                    onClick={() => { setDiscountType('percentage'); setDiscountValue(''); setSendError(null); }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-2 text-sm font-medium transition ${
                      discountType === 'percentage'
                        ? 'bg-violet-500/25 text-violet-300 shadow-sm'
                        : 'text-text-secondary hover:text-white'
                    }`}
                  >
                    <Percent className="h-3.5 w-3.5" />
                    Percentual
                  </button>
                </div>

                {/* Value input */}
                <div className="flex items-center gap-2 rounded-lg border border-white/12 bg-surface/70 px-4 py-3 transition focus-within:border-violet-400/60 focus-within:ring-4 focus-within:ring-violet-500/20">
                  {discountType === 'percentage' ? (
                    <Percent className="h-4 w-4 shrink-0 text-violet-400" />
                  ) : (
                    <span className="shrink-0 text-sm font-semibold text-violet-400">R$</span>
                  )}
                  <input
                    className="min-w-0 flex-1 bg-transparent text-sm text-[#eef3f9] outline-none placeholder:text-[#8fa0b8]"
                    type="text"
                    inputMode="decimal"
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
                      className="text-text-secondary transition-colors hover:text-white"
                      aria-label="Limpar desconto"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="text-xs text-text-secondary">
                  {discountType === 'percentage'
                    ? 'Informe o percentual de desconto (ex.: 10 para 10%).'
                    : 'Informe o valor fixo a descontar em reais (ex.: 25,00).'}
                </p>

              </div>
            )}
          </div>

          {sendError && (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {sendError}
            </div>
          )}

          <div className="flex justify-end gap-3 border-t border-white/8 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={sending}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={sending}
              className="inline-flex min-w-[150px] items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
            >
              {sending ? (
                <>
                  <ButtonSpinner className="text-background" />
                  Enviando...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Enviar catálogo
                </>
              )}
            </button>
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
