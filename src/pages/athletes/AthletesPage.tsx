import {
  ClipboardEvent,
  Fragment,
  KeyboardEvent,
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Banknote, Check, ChevronDown, Pencil, Plus, Search, Trophy, Users, Wallet, X } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import SearchInput from '@/components/ui/SearchInput';
import RefreshButton from '@/components/ui/RefreshButton';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import DataTable from '@/components/ui/DataTable';
import ModalShell from '@/components/ui/ModalShell';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import ColorTag from '@/components/ui/ColorTag';
import Tooltip from '@/components/ui/Tooltip';
import Tabs from '@/components/ui/Tabs';
import PartnerTypeBadge from '@/components/ui/PartnerTypeBadge';
import AthleteLeadsModal from '@/pages/athletes/AthleteLeadsModal';
import PartnerFinancialDrawer from '@/pages/athletes/PartnerFinancialDrawer';
import { DateField } from '@/components/ui/DateRangePicker';
import { getCurrentUserId } from '@/lib/api';
import {
  Athlete,
  AthleteLead,
  PartnerProfileType,
  createPartnerWithProducts,
  deleteAthlete,
  listAthleteLeads,
  listAthletes,
  updatePartnerWithProducts
} from '@/services/athletes.service';
import { getActiveBrandsCatalog } from '@/services/products.service';
import {
  getPartnerFinancialSummary,
  getPartnerPaymentHistory,
  getPartnerPaymentProducts,
  selectCurrentPartnerAgreement,
  type PartnerPaymentHistoryProductItem,
  type PartnerPaymentProduct
} from '@/services/partnerPayments.service';
import { formatCurrency, isoToDateInputBR } from '@/utils/format';

type SponsorshipStatus = 'expired' | 'expiring' | 'active' | 'none';

const EXPIRING_SOON_DAYS = 30;
const MAX_VISIBLE_BRANDS = 2;

const SPONSORSHIP_STATUS_META: Record<SponsorshipStatus, { label: string; className: string }> = {
  expired: { label: 'Vencido', className: 'border-rose-400/30 bg-rose-500/10 text-rose-200' },
  expiring: {
    label: 'Vence em breve',
    className: 'border-amber-400/30 bg-amber-500/10 text-amber-200'
  },
  active: { label: 'Em dia', className: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200' },
  none: { label: 'Sem vencimento', className: 'border-white/15 bg-white/[0.04] text-[#8fa0b8]' }
};

const STATUS_FILTER_OPTIONS: SelectDropdownOption[] = [
  { value: '', label: 'Todos os status' },
  { value: 'expired', label: 'Vencidos' },
  { value: 'expiring', label: `Vencendo em ${EXPIRING_SOON_DAYS} dias` },
  { value: 'active', label: 'Em dia' },
  { value: 'none', label: 'Sem vencimento' }
];

const getSponsorshipStatus = (dueDate: string | null): SponsorshipStatus => {
  if (!dueDate) return 'none';
  const due = new Date(`${dueDate}T00:00:00`);
  if (Number.isNaN(due.getTime())) return 'none';

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.floor((due.getTime() - today.getTime()) / 86_400_000);

  if (diffDays < 0) return 'expired';
  if (diffDays <= EXPIRING_SOON_DAYS) return 'expiring';
  return 'active';
};

type AthleteFormState = {
  name: string;
  profileType: PartnerProfileType;
  brands: string[];
  productIds: string[];
  productQuantities: Record<string, number>;
  totalBarterCost: string;
  productReceivedDate: string;
  sponsorshipDueDate: string;
};

const labelClassName =
  'text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]';
const inputClassName =
  'w-full min-w-0 rounded-lg border border-white/12 bg-surface/70 px-4 py-3 text-sm text-[#eef3f9] placeholder:text-[#8fa0b8] transition focus:border-primary/80 focus:outline-none focus:ring-4 focus:ring-primary/25 hover:border-white/25';

const emptyAthleteForm: AthleteFormState = {
  name: '',
  profileType: 'athlete',
  brands: [],
  productIds: [],
  productQuantities: {},
  totalBarterCost: '',
  productReceivedDate: '',
  sponsorshipDueDate: ''
};

/**
 * Soma 1 mês de calendário respeitando o tamanho do mês de destino
 * (ex.: 31/jan -> 28 ou 29/fev, nunca uma data inválida).
 */
const addOneCalendarMonth = (iso: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return '';

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const daysInNextMonth = new Date(year, month + 1, 0).getDate();
  const next = new Date(year, month, Math.min(day, daysInNextMonth));

  const pad = (value: number) => String(value).padStart(2, '0');
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
};

const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim();

const parseMoney = (value: string) =>
  value.replace(/\D/g, '') ? Number(value.replace(/\D/g, '')) / 100 : 0;

const formatMoney = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number(digits) / 100);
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

const formatDateDisplay = (value: string | null) => {
  if (!value) return '-';
  return isoToDateInputBR(value);
};

const toAthleteFormState = (athlete?: Athlete | null): AthleteFormState => ({
  name: athlete?.name ?? '',
  profileType: athlete?.profileType ?? 'athlete',
  brands: athlete?.brands ?? [],
  productIds: [],
  productQuantities: {},
  totalBarterCost: athlete ? formatMoney(String(Math.round(athlete.totalBarterCost * 100))) : '',
  // Retirada e vencimento vêm exclusivamente do acordo financeiro vigente
  // (starts_at/ends_at, nunca created_at/updated_at nem o campo de
  // vencimento da listagem) assim que ele carrega, no efeito de
  // getPartnerFinancialSummary abaixo.
  productReceivedDate: '',
  sponsorshipDueDate: ''
});

interface BrandMultiSelectProps {
  value: string[];
  options: { value: string; label: string }[];
  onChange: (value: string[]) => void;
  loading?: boolean;
}

const BrandMultiSelect = ({ value, options, onChange, loading = false }: BrandMultiSelectProps) => {
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  const filteredOptions = useMemo(() => {
    const term = normalizeSearchText(search.trim());
    if (!term) return options;
    return options.filter((option) => normalizeSearchText(option.label).includes(term));
  }, [options, search]);

  const toggleBrand = (brand: string) => {
    onChange(value.includes(brand) ? value.filter((item) => item !== brand) : [...value, brand]);
  };

  const display = value.join(', ');

  return (
    <DropdownMenu.Root
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          setSearch('');
          return;
        }
        window.setTimeout(() => searchRef.current?.focus(), 0);
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          disabled={loading}
          className="group relative flex min-h-11 w-full items-center rounded-xl border border-white/10 bg-[#0d1724] px-3.5 py-2.5 pr-11 text-left text-sm text-[#edf5ff] outline-none transition hover:border-white/20 disabled:cursor-not-allowed disabled:opacity-55 data-[state=open]:border-primary/60 data-[state=open]:ring-4 data-[state=open]:ring-primary/15"
        >
          <span className={`min-w-0 flex-1 truncate leading-5 ${display ? 'text-[#edf5ff]' : 'text-[#70839a]'}`}>
            {loading ? 'Carregando marcas...' : display || 'Selecione uma ou mais marcas'}
          </span>
          <span className="pointer-events-none absolute right-3.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center">
            <ChevronDown className="h-4 w-4 text-[#6f879f] transition-transform duration-200 group-data-[state=open]:rotate-180 group-data-[state=open]:text-primary" />
          </span>
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          className="z-[10050] w-[var(--radix-dropdown-menu-trigger-width)] overflow-hidden rounded-xl border border-[#294158] bg-[#0b1622] p-1.5 shadow-2xl shadow-black/70 outline-none"
        >
          <div className="p-1 pb-1.5">
            <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#08121d] px-2.5 py-2 focus-within:border-primary/45">
              <Search className="h-3.5 w-3.5 shrink-0 text-[#6f879f]" />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') event.stopPropagation();
                }}
                placeholder="Buscar marca"
                className="min-w-0 flex-1 bg-transparent text-xs text-[#edf5ff] outline-none placeholder:text-[#60758b]"
              />
            </div>
          </div>

          <div className="max-h-52 overflow-y-auto p-0.5">
            {filteredOptions.map((option) => (
              <DropdownMenu.CheckboxItem
                key={option.value}
                checked={value.includes(option.value)}
                onCheckedChange={() => toggleBrand(option.value)}
                onSelect={(event) => event.preventDefault()}
                className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm text-[#b9c8d8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white data-[state=checked]:bg-primary/[0.12] data-[state=checked]:text-[#9dd3fa]"
              >
                <span className="min-w-0 whitespace-normal break-words font-medium leading-5">{option.label}</span>
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                  <DropdownMenu.ItemIndicator>
                    <Check className="h-4 w-4" />
                  </DropdownMenu.ItemIndicator>
                </span>
              </DropdownMenu.CheckboxItem>
            ))}
            {filteredOptions.length === 0 && (
              <p className="px-3 py-5 text-center text-xs text-[#7890a8]">Nenhuma marca cadastrada.</p>
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

type DeliveredPartnerProduct = PartnerPaymentHistoryProductItem & { paymentId: string };

interface ProductMultiSelectProps {
  value: string[];
  products: PartnerPaymentProduct[];
  onChange: (value: string[]) => void;
  loading?: boolean;
}

const ProductMultiSelect = ({ value, products, onChange, loading = false }: ProductMultiSelectProps) => {
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  const filteredProducts = useMemo(() => {
    const term = normalizeSearchText(search.trim());
    if (!term) return products;
    return products.filter((product) =>
      normalizeSearchText(`${product.productName} ${product.shortName}`).includes(term)
    );
  }, [products, search]);

  const selectedProducts = products.filter((product) => value.includes(product.productId));
  const display = selectedProducts
    .map((product) => `${product.productName || product.shortName} · ${product.brandName}`)
    .join(', ');

  const toggleProduct = (productId: string) => {
    onChange(value.includes(productId) ? value.filter((item) => item !== productId) : [...value, productId]);
  };

  return (
    <DropdownMenu.Root
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          setSearch('');
          return;
        }
        window.setTimeout(() => searchRef.current?.focus(), 0);
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          disabled={loading}
          className="group relative flex min-h-11 w-full items-center rounded-xl border border-white/10 bg-[#0d1724] px-3.5 py-2.5 pr-11 text-left text-sm text-[#edf5ff] outline-none transition hover:border-white/20 disabled:cursor-not-allowed disabled:opacity-55 data-[state=open]:border-primary/60 data-[state=open]:ring-4 data-[state=open]:ring-primary/15"
        >
          <span className={`min-w-0 flex-1 truncate leading-5 ${display ? 'text-[#edf5ff]' : 'text-[#70839a]'}`}>
            {loading ? 'Carregando produtos...' : display || 'Selecione um ou mais produtos'}
          </span>
          <span className="pointer-events-none absolute right-3.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center">
            <ChevronDown className="h-4 w-4 text-[#6f879f] transition-transform duration-200 group-data-[state=open]:rotate-180 group-data-[state=open]:text-primary" />
          </span>
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          collisionPadding={16}
          className="z-[10050] w-[var(--radix-dropdown-menu-trigger-width)] overflow-hidden rounded-xl border border-[#294158] bg-[#0b1622] p-1.5 shadow-2xl shadow-black/70 outline-none"
        >
          <div className="p-1 pb-1.5">
            <div className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#08121d] px-2.5 py-2 focus-within:border-primary/45">
              <Search className="h-3.5 w-3.5 shrink-0 text-[#6f879f]" />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') event.stopPropagation();
                }}
                placeholder="Buscar produto"
                className="min-w-0 flex-1 bg-transparent text-xs text-[#edf5ff] outline-none placeholder:text-[#60758b]"
              />
            </div>
          </div>

          <div className="max-h-52 overflow-y-auto p-0.5">
            {filteredProducts.map((product) => (
              <DropdownMenu.CheckboxItem
                key={product.productId}
                checked={value.includes(product.productId)}
                onCheckedChange={() => toggleProduct(product.productId)}
                onSelect={(event) => event.preventDefault()}
                className="flex cursor-pointer select-none items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm text-[#b9c8d8] outline-none transition data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white data-[state=checked]:bg-primary/[0.12] data-[state=checked]:text-[#9dd3fa]"
              >
                <span className="min-w-0 whitespace-normal break-words leading-5">
                  <span className="block font-medium">{product.productName || product.shortName}</span>
                  <span className="block text-xs text-[#7890a8]">{product.brandName}</span>
                </span>
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                  <DropdownMenu.ItemIndicator>
                    <Check className="h-4 w-4" />
                  </DropdownMenu.ItemIndicator>
                </span>
              </DropdownMenu.CheckboxItem>
            ))}
            {filteredProducts.length === 0 && (
              <p className="px-3 py-5 text-center text-xs text-[#7890a8]">Nenhum produto disponível para as marcas selecionadas.</p>
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

interface ProductQuantityListProps {
  entries: Array<{ product: PartnerPaymentProduct; quantity: number }>;
  onQuantityChange: (product: PartnerPaymentProduct, quantity: number) => void;
}

interface ProductQuantityInputProps {
  product: PartnerPaymentProduct;
  quantity: number;
  onQuantityChange: (product: PartnerPaymentProduct, quantity: number) => void;
}

const ProductQuantityInput = ({ product, quantity, onQuantityChange }: ProductQuantityInputProps) => {
  const [draftQuantity, setDraftQuantity] = useState(String(quantity));
  const maxQuantity = Math.max(1, Math.floor(product.stockQuantity));

  useEffect(() => {
    setDraftQuantity(String(quantity));
  }, [quantity]);

  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={draftQuantity}
      onChange={(event) => {
        const digits = event.target.value.replace(/\D/g, '');
        if (!digits) {
          setDraftQuantity('');
          return;
        }

        const nextQuantity = Math.max(1, Math.min(Number(digits), maxQuantity));
        setDraftQuantity(String(nextQuantity));
        onQuantityChange(product, nextQuantity);
      }}
      onBlur={() => {
        if (!draftQuantity) setDraftQuantity(String(quantity));
      }}
      className="h-8 w-16 rounded-lg border border-white/15 bg-[#0d1724] px-2 text-center text-sm text-white outline-none transition focus:border-primary/70 focus:ring-2 focus:ring-primary/20"
      aria-label={`Quantidade de ${product.productName || product.shortName}`}
    />
  );
};

const ProductQuantityList = ({ entries, onQuantityChange }: ProductQuantityListProps) => {
  if (!entries.length) return null;

  return (
    <div className="space-y-2 rounded-xl border border-white/[0.08] bg-black/[0.12] p-2.5">
      {entries.map(({ product, quantity }) => (
        <div key={product.productId} className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-[#dce9f7]">{product.productName || product.shortName}</p>
            <p className="text-[11px] text-[#7890a8]">{product.brandName} · Estoque: {product.stockQuantity}</p>
          </div>
          <label className="flex shrink-0 items-center gap-2 text-xs text-[#9fb2ca]">
            Qtd.
            <ProductQuantityInput product={product} quantity={quantity} onQuantityChange={onQuantityChange} />
          </label>
        </div>
      ))}
    </div>
  );
};

const AthletesPage = () => {
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [profileTypeFilter, setProfileTypeFilter] = useState<'' | PartnerProfileType>('');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingAthlete, setEditingAthlete] = useState<Athlete | null>(null);
  const [formState, setFormState] = useState<AthleteFormState>(emptyAthleteForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingAthlete, setSavingAthlete] = useState(false);
  const [dueDateEditedManually, setDueDateEditedManually] = useState(false);

  const [athleteToDelete, setAthleteToDelete] = useState<Athlete | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingAthlete, setDeletingAthlete] = useState(false);

  const [brandOptions, setBrandOptions] = useState<{ value: string; label: string }[]>([]);
  const [brandsLoading, setBrandsLoading] = useState(true);
  const [paymentProducts, setPaymentProducts] = useState<PartnerPaymentProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [deliveredProducts, setDeliveredProducts] = useState<DeliveredPartnerProduct[]>([]);
  const [deliveredProductsLoading, setDeliveredProductsLoading] = useState(false);
  const [deliveredProductsError, setDeliveredProductsError] = useState<string | null>(null);

  const [athleteLeads, setAthleteLeads] = useState<AthleteLead[]>([]);
  const [leadsError, setLeadsError] = useState<string | null>(null);
  const [selectedAthleteForLeads, setSelectedAthleteForLeads] = useState<Athlete | null>(null);

  const [selectedAthleteForPayments, setSelectedAthleteForPayments] = useState<Athlete | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const brands = await getActiveBrandsCatalog();
        if (cancelled) return;
        setBrandOptions(brands.map((brand) => ({ value: brand.name, label: brand.name })));
      } catch {
        if (!cancelled) setBrandOptions([]);
      } finally {
        if (!cancelled) setBrandsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isEditorOpen || formState.brands.length === 0) {
      setPaymentProducts([]);
      setProductsError(null);
      setProductsLoading(false);
      return;
    }

    let cancelled = false;
    setProductsLoading(true);
    setProductsError(null);

    void getPartnerPaymentProducts()
      .then((products) => {
        if (!cancelled) setPaymentProducts(products);
      })
      .catch((error) => {
        if (!cancelled) {
          setPaymentProducts([]);
          setProductsError(error instanceof Error ? error.message : 'Não foi possível carregar os produtos.');
        }
      })
      .finally(() => {
        if (!cancelled) setProductsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isEditorOpen, editingAthlete, formState.brands.length]);

  useEffect(() => {
    if (!isEditorOpen || !editingAthlete) {
      setDeliveredProducts([]);
      setDeliveredProductsError(null);
      setDeliveredProductsLoading(false);
      return;
    }

    let cancelled = false;
    setDeliveredProductsLoading(true);
    setDeliveredProductsError(null);

    void getPartnerFinancialSummary(editingAthlete.id)
      .then(async ({ agreements }) => {
        const histories = await Promise.all(
          agreements.map(async (agreement) => ({
            agreementId: agreement.agreementId,
            payments: await getPartnerPaymentHistory(editingAthlete.id, agreement.agreementId)
          }))
        );
        if (cancelled) return;

        const items = histories.flatMap(({ payments }) =>
          payments.flatMap((payment) =>
            (payment.product?.items ?? []).map((item) => ({ ...item, paymentId: payment.paymentId }))
          )
        );
        setDeliveredProducts(items);

        const currentAgreement = selectCurrentPartnerAgreement(agreements);
        if (currentAgreement) {
          setFormState((current) => ({
            ...current,
            productReceivedDate: currentAgreement.startsAt ?? current.productReceivedDate,
            sponsorshipDueDate: currentAgreement.endsAt ?? current.sponsorshipDueDate
          }));
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setDeliveredProducts([]);
          setDeliveredProductsError(
            error instanceof Error ? error.message : 'Não foi possível carregar os produtos entregues.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setDeliveredProductsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isEditorOpen, editingAthlete]);

  const loadAthletes = useCallback(async () => {
    setListError(null);
    setRefreshing(true);

    try {
      const response = await listAthletes();
      setAthletes(response);
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Não foi possível carregar os parceiros agora.';
      setListError(message);
      return false;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadAthleteLeads = useCallback(async () => {
    try {
      const response = await listAthleteLeads();
      setAthleteLeads(response);
      setLeadsError(null);
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Não foi possível carregar os leads dos parceiros agora.';
      setLeadsError(message);
      return false;
    }
  }, []);

  const refreshAthletes = useCallback(async () => {
    const [athletesUpdated, leadsUpdated] = await Promise.all([loadAthletes(), loadAthleteLeads()]);
    if (athletesUpdated && leadsUpdated) {
      toast.success('Parceiros atualizados', {
        description: 'Os dados desta página foram atualizados com sucesso.'
      });
    } else {
      toast.error('Não foi possível atualizar', {
        description: 'Tente novamente em alguns instantes.'
      });
    }
  }, [loadAthletes, loadAthleteLeads]);

  useEffect(() => {
    void loadAthletes();
    void loadAthleteLeads();
  }, [loadAthletes, loadAthleteLeads]);

  const leadCountByAthleteId = useMemo(() => {
    const counts = new Map<string, number>();
    athleteLeads.forEach((lead) => {
      if (!lead.isActive) return;
      counts.set(lead.athleteId, (counts.get(lead.athleteId) ?? 0) + 1);
    });
    return counts;
  }, [athleteLeads]);

  const totalBarterCostSum = useMemo(
    () => athletes.reduce((sum, athlete) => sum + athlete.totalBarterCost, 0),
    [athletes]
  );

  const partnerTypeCounts = useMemo(() => {
    let athleteCount = 0;
    let influencerCount = 0;
    athletes.forEach((athlete) => {
      if (athlete.profileType === 'influencer') influencerCount += 1;
      else athleteCount += 1;
    });
    return { athleteCount, influencerCount };
  }, [athletes]);

  const brandFilterOptions = useMemo<SelectDropdownOption[]>(
    () => [{ value: '', label: 'Todas as marcas' }, ...brandOptions],
    [brandOptions]
  );

  const productsForSelectedBrands = useMemo(() => {
    const selectedBrands = new Set(formState.brands.map(normalizeSearchText));
    return paymentProducts.filter(
      (product) =>
        product.isAvailable &&
        product.stockQuantity > 0 &&
        selectedBrands.has(normalizeSearchText(product.brandName))
    );
  }, [formState.brands, paymentProducts]);

  const selectedProducts = useMemo(() => {
    const productById = new Map(paymentProducts.map((product) => [product.productId, product]));
    return formState.productIds
      .map((productId) => productById.get(productId))
      .filter((product): product is PartnerPaymentProduct => Boolean(product));
  }, [formState.productIds, paymentProducts]);

  const selectedProductEntries = useMemo(
    () =>
      selectedProducts.map((product) => ({
        product,
        quantity: Math.max(1, Math.min(formState.productQuantities[product.productId] ?? 1, product.stockQuantity))
      })),
    [formState.productQuantities, selectedProducts]
  );

  const selectedProductsCost = useMemo(
    () => selectedProductEntries.reduce((sum, entry) => sum + entry.product.costPrice * entry.quantity, 0),
    [selectedProductEntries]
  );

  useEffect(() => {
    if (editingAthlete) return;

    setFormState((current) => {
      const totalBarterCost = selectedProductsCost > 0
        ? formatMoneyFromCents(String(Math.round(selectedProductsCost * 100)))
        : '';
      if (current.totalBarterCost === totalBarterCost) return current;
      return { ...current, totalBarterCost };
    });
  }, [editingAthlete, selectedProductsCost]);

  const filteredAthletes = useMemo(() => {
    const term = normalizeSearchText(searchQuery);

    return athletes.filter((athlete) => {
      if (term) {
        const haystacks = [athlete.name, ...athlete.brands].map(normalizeSearchText);
        if (!haystacks.some((value) => value.includes(term))) return false;
      }

      if (brandFilter && !athlete.brands.includes(brandFilter)) return false;

      if (statusFilter && getSponsorshipStatus(athlete.sponsorshipDueDate) !== statusFilter) {
        return false;
      }

      if (profileTypeFilter && athlete.profileType !== profileTypeFilter) return false;

      return true;
    });
  }, [athletes, searchQuery, brandFilter, statusFilter, profileTypeFilter]);

  const resetEditor = () => {
    setEditingAthlete(null);
    setFormState(emptyAthleteForm);
    setFormError(null);
    setDueDateEditedManually(false);
  };

  const openCreateEditor = () => {
    resetEditor();
    setIsEditorOpen(true);
  };

  const openEditEditor = (athlete: Athlete) => {
    setEditingAthlete(athlete);
    setFormState(toAthleteFormState(athlete));
    setFormError(null);
    setDueDateEditedManually(false);
    setIsEditorOpen(true);
  };

  const closeEditor = () => {
    if (savingAthlete) return;
    setIsEditorOpen(false);
    resetEditor();
  };

  const updateFormField = <K extends keyof AthleteFormState>(field: K, value: AthleteFormState[K]) => {
    setFormState((current) => {
      if (field !== 'brands') return { ...current, [field]: value };

      const selectedBrands = new Set((value as string[]).map(normalizeSearchText));
      const allowedProductIds = new Set(
        paymentProducts
          .filter((product) => selectedBrands.has(normalizeSearchText(product.brandName)))
          .map((product) => product.productId)
      );
      return {
        ...current,
        brands: value as string[],
        productIds: current.productIds.filter((productId) => allowedProductIds.has(productId)),
        productQuantities: Object.fromEntries(
          Object.entries(current.productQuantities).filter(([productId]) => allowedProductIds.has(productId))
        )
      };
    });
    setFormError(null);
  };

  const updateSelectedProductIds = (productIds: string[]) => {
    setFormState((current) => ({
      ...current,
      productIds,
      productQuantities: Object.fromEntries(
        productIds.map((productId) => [productId, current.productQuantities[productId] ?? 1])
      )
    }));
    setFormError(null);
  };

  const updateProductQuantity = (product: PartnerPaymentProduct, quantity: number) => {
    const maxQuantity = Math.max(1, Math.floor(product.stockQuantity));
    const nextQuantity = Math.max(1, Math.min(Math.floor(quantity) || 1, maxQuantity));
    setFormState((current) => ({
      ...current,
      productQuantities: { ...current.productQuantities, [product.productId]: nextQuantity }
    }));
    setFormError(null);
  };

  const handleProductReceivedDateChange = (iso: string) => {
    setFormState((current) => {
      const next = { ...current, productReceivedDate: iso };
      // Sugestão de +1 mês só na criação, e só enquanto o usuário não tiver
      // escolhido o vencimento manualmente — a automação ajuda, não sobrescreve.
      if (!editingAthlete && iso && !dueDateEditedManually) {
        next.sponsorshipDueDate = addOneCalendarMonth(iso);
      }
      return next;
    });
    setFormError(null);
  };

  const handleSponsorshipDueDateChange = (iso: string) => {
    setDueDateEditedManually(true);
    updateFormField('sponsorshipDueDate', iso);
  };

  const handleMoneyKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const currentDigits = getMoneyCentsDigits(formState.totalBarterCost);
      const key = event.key;

      if (/^\d$/.test(key)) {
        event.preventDefault();
        updateFormField('totalBarterCost', formatMoneyFromCents(`${currentDigits}${key}`));
        return;
      }

      if (key === 'Backspace' || key === 'Delete') {
        event.preventDefault();
        updateFormField('totalBarterCost', formatMoneyFromCents(currentDigits.slice(0, -1)));
        return;
      }

      const navigationKeys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab'];
      if (!navigationKeys.includes(key)) {
        event.preventDefault();
      }
    },
    [formState]
  );

  const handleMoneyPaste = useCallback(
    (event: ClipboardEvent<HTMLInputElement>) => {
      event.preventDefault();
      const pastedDigits = event.clipboardData.getData('text').replace(/\D/g, '');
      if (!pastedDigits) return;
      const currentDigits = getMoneyCentsDigits(formState.totalBarterCost);
      updateFormField('totalBarterCost', formatMoneyFromCents(`${currentDigits}${pastedDigits}`));
    },
    [formState]
  );

  const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingAthlete) return;

    const trimmedName = formState.name.trim();
    if (!trimmedName) {
      setFormError('Informe o nome do parceiro.');
      return;
    }

    if (!formState.brands.length) {
      setFormError('Selecione ao menos uma marca.');
      return;
    }

    if (productsError && formState.productIds.length) {
      setFormError('Não foi possível carregar os produtos das marcas selecionadas. Tente novamente.');
      return;
    }

    if (!editingAthlete && !formState.productIds.length) {
      setFormError('Selecione ao menos um produto para entregar ao parceiro.');
      return;
    }

    const totalBarterCost = parseMoney(formState.totalBarterCost);
    if (totalBarterCost <= 0) {
      setFormError('Informe o custo total da permuta.');
      return;
    }

    if (!editingAthlete && selectedProductsCost > totalBarterCost) {
      setFormError('O custo dos produtos selecionados não pode ser maior que o custo total da permuta.');
      return;
    }

    if (!formState.productReceivedDate) {
      setFormError('Informe a data de retirada dos produtos.');
      return;
    }

    if (!formState.sponsorshipDueDate) {
      setFormError('Informe a data de vencimento do patrocínio.');
      return;
    }

    if (formState.sponsorshipDueDate < formState.productReceivedDate) {
      setFormError('A data de vencimento não pode ser anterior à data de retirada dos produtos.');
      return;
    }

    setSavingAthlete(true);
    setFormError(null);

    const payload = {
      name: trimmedName,
      profileType: formState.profileType,
      brands: formState.brands,
      totalBarterCost,
      productReceivedDate: formState.productReceivedDate,
      sponsorshipDueDate: formState.sponsorshipDueDate
    };
    try {
      if (editingAthlete) {
        await updatePartnerWithProducts({
          ...payload,
          partnerId: editingAthlete.id,
          newItems: selectedProductEntries.map(({ product, quantity }) => ({ productId: product.productId, quantity })),
          userId: getCurrentUserId()
        });
      } else {
        await createPartnerWithProducts({
          ...payload,
          items: selectedProductEntries.map(({ product, quantity }) => ({ productId: product.productId, quantity })),
          userId: getCurrentUserId()
        });
      }

      await loadAthletes();
      toast.success(editingAthlete ? 'Parceiro atualizado' : 'Parceiro cadastrado', {
        description: editingAthlete
          ? `Parceiro ${trimmedName} atualizado com sucesso.`
          : `Parceiro ${trimmedName} adicionado com sucesso.`
      });
      setIsEditorOpen(false);
      resetEditor();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : editingAthlete
            ? 'Falha ao atualizar parceiro.'
            : 'Falha ao adicionar parceiro.'
      );
    } finally {
      setSavingAthlete(false);
    }
  };

  const handleDeleteAthlete = async () => {
    if (!athleteToDelete || deletingAthlete) return;

    setDeletingAthlete(true);
    setDeleteError(null);

    try {
      await deleteAthlete(athleteToDelete.id);
      await loadAthletes();
      toast.success('Parceiro desativado', {
        description: `Parceiro ${athleteToDelete.name} desativado com sucesso.`
      });
      setAthleteToDelete(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Falha ao desativar parceiro.');
    } finally {
      setDeletingAthlete(false);
    }
  };

  const pageAction = (
    <button
      type="button"
      onClick={openCreateEditor}
      className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark"
    >
      <Plus className="h-4 w-4" />
      Novo parceiro
    </button>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Parceiros"
          description="Gerencie atletas e influenciadores patrocinados, permutas de produtos e vendas geradas."
          action={pageAction}
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando parceiros..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="athletes-view space-y-5">
      <PageHeader
        title="Parceiros"
        description="Gerencie atletas e influenciadores patrocinados, permutas de produtos e vendas geradas."
        action={pageAction}
      />

      {leadsError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {leadsError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="athletes-kpi-tile flex items-center gap-3 px-4 py-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Trophy className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7d92ac]">Parceiros ativos</p>
                <p className="mt-0.5 text-lg font-bold text-white tabular-nums">{athletes.length}</p>
              </div>
            </div>
            <div className="athletes-kpi-tile flex items-center gap-3 px-4 py-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Banknote className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7d92ac]">Custo total em permutas</p>
                <p className="mt-0.5 text-lg font-bold text-white tabular-nums">{formatCurrency(totalBarterCostSum)}</p>
              </div>
            </div>
            <div className="athletes-kpi-tile flex items-center gap-3 px-4 py-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Users className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7d92ac]">Leads captados</p>
                <p className="mt-0.5 text-lg font-bold text-white tabular-nums">{athleteLeads.length}</p>
              </div>
            </div>
          </div>

          {refreshing ? (
            <div className="text-xs text-text-secondary">Atualizando parceiros...</div>
          ) : null}
          {listError ? (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {listError}
            </div>
          ) : null}

          <SectionCard className="metallic-border overflow-hidden">
        <div
          className="technical-grid pointer-events-none absolute inset-0 opacity-[0.35] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]"
          aria-hidden="true"
        />
        <div className="mb-3 max-w-full overflow-x-auto overscroll-x-contain">
          <Tabs
            value={profileTypeFilter}
            onChange={(value) => setProfileTypeFilter(value as '' | PartnerProfileType)}
            dense
            items={[
              { value: '', label: 'Todos', count: athletes.length },
              { value: 'athlete', label: 'Atletas', count: partnerTypeCounts.athleteCount },
              { value: 'influencer', label: 'Influenciadores', count: partnerTypeCounts.influencerCount }
            ]}
          />
        </div>

        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <SearchInput
              placeholder="Pesquisar parceiro ou marca..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <div className="w-full sm:w-56">
              <SelectDropdown
                value={brandFilter}
                options={brandFilterOptions}
                onChange={setBrandFilter}
                placeholder="Marca"
                ariaLabel="Filtrar por marca"
                loading={brandsLoading}
                searchable
                searchPlaceholder="Buscar marca"
              />
            </div>
            <div className="w-full sm:w-56">
              <SelectDropdown
                value={statusFilter}
                options={STATUS_FILTER_OPTIONS}
                onChange={setStatusFilter}
                placeholder="Status do patrocínio"
                ariaLabel="Filtrar por status do patrocínio"
              />
            </div>
          </div>
          <RefreshButton
            loading={refreshing}
            onClick={() => {
              void refreshAthletes();
            }}
            label="Atualizar parceiros"
          />
        </div>

        {refreshing || filteredAthletes.length ? (
          <div className="athletes-table">
            <DataTable
              data={filteredAthletes}
              loading={refreshing}
              stickyHeader
              fixedLayout
              maxBodyHeight="min(70dvh, 44rem)"
              minTableWidth="1165px"
              scrollRegionLabel="Tabela de parceiros"
              columns={[
                {
                  key: 'name',
                  header: 'Parceiro',
                  width: '11.5rem',
                  render: (row) => (
                    <span className="block truncate text-[1rem] font-semibold text-[#f2f7ff]" title={row.name}>
                      {row.name}
                    </span>
                  )
                },
                {
                  key: 'profileType',
                  header: 'Tipo',
                  width: '7.5rem',
                  align: 'center',
                  render: (row) => <PartnerTypeBadge profileType={row.profileType} />
                },
                {
                  key: 'brands',
                  header: 'Marcas entregues',
                  width: '14.5rem',
                  align: 'center',
                  render: (row) => {
                    if (!row.brands.length) {
                      return <span className="text-[0.95rem] text-[#cad7e8]">-</span>;
                    }

                    const visibleBrands = row.brands.slice(0, MAX_VISIBLE_BRANDS);
                    const hiddenBrands = row.brands.slice(MAX_VISIBLE_BRANDS);

                    return (
                      <div className="flex w-full items-center justify-center gap-1.5">
                        {visibleBrands.map((brand) => (
                          <ColorTag key={brand} label={brand} className="min-w-0 shrink truncate" />
                        ))}
                        {hiddenBrands.length ? (
                          <Tooltip content={hiddenBrands.join(', ')}>
                            <span className="inline-flex shrink-0 cursor-default items-center rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium leading-none text-[#b9c8d8]">
                              +{hiddenBrands.length}
                            </span>
                          </Tooltip>
                        ) : null}
                      </div>
                    );
                  }
                },
                {
                  key: 'totalBarterCost',
                  header: 'Custo da permuta',
                  width: '9.5rem',
                  align: 'center',
                  render: (row) => (
                    <span className="text-[0.95rem] font-medium text-[#dbe7f7] tabular-nums">
                      {formatCurrency(row.totalBarterCost)}
                    </span>
                  )
                },
                {
                  key: 'sponsorshipDueDate',
                  header: 'Vencimento',
                  width: '9rem',
                  align: 'center',
                  render: (row) => {
                    const status = getSponsorshipStatus(row.sponsorshipDueDate);
                    const meta = SPONSORSHIP_STATUS_META[status];
                    return (
                      <div className="flex flex-col items-center gap-1">
                        <span className="text-[0.95rem] text-[#dbe7f7]">
                          {formatDateDisplay(row.sponsorshipDueDate)}
                        </span>
                        <span
                          className={`inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                    );
                  }
                },
                {
                  key: 'salesGenerated',
                  header: 'Vendas geradas',
                  width: '9.5rem',
                  align: 'center',
                  render: (row) => (
                    <span className="text-[0.95rem] font-medium text-emerald-200 tabular-nums">
                      {formatCurrency(row.salesGenerated)}
                    </span>
                  )
                },
                {
                  key: 'ordersGenerated',
                  header: 'Pedidos',
                  width: '6rem',
                  align: 'center',
                  render: (row) => (
                    <span className="text-[0.95rem] text-[#dbe7f7] tabular-nums">{row.ordersGenerated}</span>
                  )
                },
                {
                  key: 'leadsCount',
                  header: 'Leads',
                  width: '4.5rem',
                  align: 'center',
                  render: (row) => (
                    <span className="text-[0.95rem] text-[#dbe7f7] tabular-nums">
                      {leadCountByAthleteId.get(row.id) ?? 0}
                    </span>
                  )
                },
                {
                  key: 'actions',
                  header: 'Ações',
                  width: '132px',
                  align: 'right',
                  render: (row) => (
                    <div className="flex items-center justify-end gap-1.5">
                      <Tooltip content="Editar parceiro">
                        <button
                          type="button"
                          onClick={() => openEditEditor(row)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-primary/60 hover:bg-primary/12 hover:text-primary"
                          aria-label={`Editar ${row.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      </Tooltip>
                      <Tooltip content="Leads">
                        <button
                          type="button"
                          onClick={() => setSelectedAthleteForLeads(row)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-primary/60 hover:bg-primary/12 hover:text-primary"
                          aria-label={`Ver leads de ${row.name}`}
                        >
                          <Users className="h-4 w-4" />
                        </button>
                      </Tooltip>
                      <Tooltip content="Financeiro">
                        <button
                          type="button"
                          onClick={() => setSelectedAthleteForPayments(row)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-primary/60 hover:bg-primary/12 hover:text-primary"
                          aria-label={`Ver financeiro de ${row.name}`}
                        >
                          <Wallet className="h-4 w-4" />
                        </button>
                      </Tooltip>
                      <Tooltip content="Desativar parceiro">
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setAthleteToDelete(row);
                          }}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-rose-400/70 hover:bg-rose-500/10 hover:text-rose-300"
                          aria-label={`Desativar ${row.name}`}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </Tooltip>
                    </div>
                  )
                }
              ]}
            />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              <Trophy className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-[#eef5ff]">
                {athletes.length ? 'Nenhum parceiro encontrado' : 'Nenhum parceiro cadastrado'}
              </p>
              <p className="text-sm text-[#8fa0b8]">
                {athletes.length
                  ? 'Ajuste a busca ou os filtros aplicados.'
                  : 'Cadastre um atleta ou influenciador patrocinado para começar.'}
              </p>
            </div>
          </div>
        )}

        {!refreshing && athletes.length ? (
          <p className="mt-4 text-xs text-text-secondary">
            Mostrando {filteredAthletes.length} de {athletes.length} parceiros.
          </p>
        ) : null}
      </SectionCard>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditor}
        title={editingAthlete ? 'Editar parceiro' : 'Novo parceiro patrocinado'}
        panelClassName="w-[min(760px,96vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <form onSubmit={handleFormSubmit} className="space-y-6">
          <p className="text-sm text-[#9fb2ca]">
            Cadastre um parceiro patrocinado (atleta ou influenciador) e as marcas entregues em permuta.
          </p>

          {formError ? (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {formError}
            </div>
          ) : null}

          <div className="space-y-2">
            <span className={labelClassName}>Tipo de parceiro</span>
            {editingAthlete ? (
              <div className="flex items-center gap-2">
                <PartnerTypeBadge profileType={formState.profileType} />
              </div>
            ) : (
              <div className="max-w-full overflow-x-auto overscroll-x-contain">
                <Tabs
                  value={formState.profileType}
                  onChange={(value) => updateFormField('profileType', value as PartnerProfileType)}
                  dense
                  items={[
                    { value: 'athlete', label: 'Atleta' },
                    { value: 'influencer', label: 'Influenciador' }
                  ]}
                />
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-2">
              <span className={labelClassName}>Nome do parceiro</span>
              <input
                className={inputClassName}
                value={formState.name}
                onChange={(event) => updateFormField('name', event.target.value)}
                placeholder="Ex: João Silva"
              />
            </label>

            <label className="space-y-2">
              <span className={labelClassName}>Marca(s) do produto entregue</span>
              <BrandMultiSelect
                value={formState.brands}
                options={brandOptions}
                onChange={(value) => updateFormField('brands', value)}
                loading={brandsLoading}
              />
            </label>

            {!editingAthlete && formState.brands.length ? (
              <div className="space-y-2 sm:col-span-2">
                <span className={labelClassName}>Produto(s) que o parceiro receberá</span>
                <ProductMultiSelect
                  value={formState.productIds}
                  products={productsForSelectedBrands}
                  onChange={updateSelectedProductIds}
                  loading={productsLoading}
                />
                {productsError ? (
                  <p className="text-xs text-rose-200">{productsError}</p>
                ) : selectedProducts.length ? (
                  <>
                    <ProductQuantityList entries={selectedProductEntries} onQuantityChange={updateProductQuantity} />
                    <p className="text-xs text-[#8fa0b8]">
                      {selectedProducts.length} {selectedProducts.length === 1 ? 'produto selecionado' : 'produtos selecionados'}
                      {' · '}custo: {formatCurrency(selectedProductsCost)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#8fa0b8]">São exibidos somente os produtos das marcas selecionadas.</p>
                )}
              </div>
            ) : null}

            {editingAthlete ? (
              <div className="space-y-2 sm:col-span-2">
                <span className={labelClassName}>Produtos entregues</span>
                <div className="min-h-11 rounded-xl border border-white/10 bg-[#0d1724] px-3.5 py-2.5">
                  {deliveredProductsLoading ? (
                    <p className="text-sm text-[#70839a]">Carregando produtos entregues...</p>
                  ) : deliveredProductsError ? (
                    <p className="text-sm text-rose-200">{deliveredProductsError}</p>
                  ) : deliveredProducts.length ? (
                    <div className="flex flex-wrap gap-2">
                      {deliveredProducts.map((product) => (
                        <span
                          key={`${product.paymentId}-${product.itemId}`}
                          className="inline-flex max-w-full items-center rounded-lg border border-primary/25 bg-primary/[0.08] px-2.5 py-1.5 text-xs text-[#d7ecff]"
                        >
                          <span className="truncate">
                            {product.productName || product.shortName} · {product.brandName} · Qtd. {product.quantity}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-[#70839a]">Nenhum produto entregue foi registrado para este parceiro.</p>
                  )}
                </div>
                <p className="text-xs text-[#8fa0b8]">Os itens acima já foram registrados e não serão baixados novamente.</p>
              </div>
            ) : null}

            {editingAthlete && formState.brands.length ? (
              <div className="space-y-2 sm:col-span-2">
                <span className={labelClassName}>Adicionar produto(s)</span>
                <ProductMultiSelect
                  value={formState.productIds}
                  products={productsForSelectedBrands}
                  onChange={updateSelectedProductIds}
                  loading={productsLoading}
                />
                {productsError ? (
                  <p className="text-xs text-rose-200">{productsError}</p>
                ) : selectedProducts.length ? (
                  <>
                    <ProductQuantityList entries={selectedProductEntries} onQuantityChange={updateProductQuantity} />
                    <p className="text-xs text-[#8fa0b8]">
                      {selectedProducts.length} {selectedProducts.length === 1 ? 'novo produto selecionado' : 'novos produtos selecionados'}
                      {' · '}custo: {formatCurrency(selectedProductsCost)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#8fa0b8]">Selecione os novos produtos que deverão ser entregues ao parceiro.</p>
                )}
              </div>
            ) : null}

            <label className="space-y-2">
              <span className={labelClassName}>Custo total da permuta (R$)</span>
              <input
                className={inputClassName}
                type="text"
                inputMode="numeric"
                value={formState.totalBarterCost}
                onKeyDown={handleMoneyKeyDown}
                onPaste={handleMoneyPaste}
                onChange={(event) => updateFormField('totalBarterCost', formatMoney(event.target.value))}
                placeholder="R$ 0,00"
              />
            </label>

            <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
              <label className="space-y-2">
                <span className={labelClassName}>Data de retirada dos produtos</span>
                <DateField
                  value={formState.productReceivedDate}
                  onChange={handleProductReceivedDateChange}
                />
              </label>

              <label className="space-y-2">
                <span className={labelClassName}>Data de vencimento do patrocínio</span>
                <DateField
                  value={formState.sponsorshipDueDate}
                  onChange={handleSponsorshipDueDateChange}
                  min={formState.productReceivedDate || undefined}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-white/10 pt-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={closeEditor}
              className="w-full rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white sm:w-auto"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingAthlete}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[160px]"
            >
              {savingAthlete ? (
                <Fragment>
                  <ButtonSpinner className="text-background" />
                  {editingAthlete ? 'Salvando...' : 'Adicionando...'}
                </Fragment>
              ) : editingAthlete ? (
                'Salvar alterações'
              ) : (
                'Adicionar'
              )}
            </button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(athleteToDelete)}
        onClose={() => {
          if (deletingAthlete) return;
          setAthleteToDelete(null);
          setDeleteError(null);
        }}
        title="Desativar parceiro"
        panelClassName="w-[min(520px,94vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <div className="space-y-5">
          {deleteError ? (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {deleteError}
            </div>
          ) : null}

          <div className="space-y-2 text-sm text-[#d8e5f4]">
            <p>
              Deseja realmente desativar o parceiro{' '}
              <span className="font-semibold text-white">{athleteToDelete?.name}</span>?
            </p>
            <p className="text-[#9fb2ca]">
              Ele deixará de aparecer na listagem de parceiros ativos, mas o registro não será apagado permanentemente.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setAthleteToDelete(null);
                setDeleteError(null);
              }}
              disabled={deletingAthlete}
              className="w-full rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                void handleDeleteAthlete();
              }}
              disabled={deletingAthlete}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(244,63,94,0.28)] transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[170px]"
            >
              {deletingAthlete ? (
                <Fragment>
                  <ButtonSpinner className="text-white" />
                  Desativando...
                </Fragment>
              ) : (
                'Desativar parceiro'
              )}
            </button>
          </div>
        </div>
      </ModalShell>

      <AthleteLeadsModal
        athlete={selectedAthleteForLeads}
        leads={athleteLeads}
        onClose={() => setSelectedAthleteForLeads(null)}
        onMutated={async () => {
          await loadAthleteLeads();
        }}
      />

      <PartnerFinancialDrawer
        partner={selectedAthleteForPayments}
        onClose={() => setSelectedAthleteForPayments(null)}
      />
    </div>
  );
};

export default AthletesPage;
