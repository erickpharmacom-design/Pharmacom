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
import clsx from 'clsx';
import { Check, ChevronDown, History, MoreHorizontal, Package, Pencil, Plus, Search, UserMinus, Users, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import FilterBar from '@/components/ui/FilterBar';
import Button from '@/components/ui/Button';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import ModalShell from '@/components/ui/ModalShell';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import { getPartnerTypeLabel } from '@/components/ui/PartnerTypeBadge';
import AthleteLeadsModal from '@/pages/athletes/AthleteLeadsModal';
import PartnerFinancialDrawer from '@/pages/athletes/PartnerFinancialDrawer';
import PartnerCyclesPanel from '@/pages/athletes/PartnerCyclesPanel';
import PartnerInfoTip from '@/pages/athletes/PartnerInfoTip';
import PartnerProfileDrawer from '@/pages/athletes/PartnerProfileDrawer';
import { useQueryClient } from '@tanstack/react-query';
import { DateField } from '@/components/ui/DateRangePicker';
import { getCurrentUserId } from '@/lib/api';
import {
  Athlete,
  AthleteLead,
  PARTNER_PROFILE_TYPES,
  PARTNER_TYPE_LABELS,
  PartnerCycle,
  PartnerProfileType,
  createPartnerWithProducts,
  deleteAthlete,
  isOrganicPartner,
  listAthleteLeads,
  listAthletes,
  listPartnerCycles,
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
import ImagePreview from '@/components/ui/ImagePreview';
import { GLASS_CARD, GLASS_CARD_INTERACTIVE, GLASS_FIELD, GLASS_INPUT, GLASS_POPOVER, MODAL_BG } from '@/styles/glass';

type SponsorshipStatus = 'expired' | 'expiring' | 'active' | 'none' | 'organic';

// O ciclo é mensal: "vence em breve" é a última semana do ciclo.
const EXPIRING_SOON_DAYS = 7;
const MAX_VISIBLE_BRANDS = 2;

// Status como texto colorido com ponto (sem borda, sem fundo).
const SPONSORSHIP_STATUS_META: Record<SponsorshipStatus, { label: string; className: string; dotClassName: string }> = {
  expired: { label: 'Vencido', className: 'text-danger', dotClassName: 'bg-danger' },
  expiring: { label: 'Vence em breve', className: 'text-warn', dotClassName: 'bg-warn' },
  active: { label: 'Em dia', className: 'text-ok', dotClassName: 'bg-ok' },
  none: { label: 'Sem vencimento', className: 'text-text-secondary', dotClassName: 'bg-text-muted' },
  organic: { label: 'Sem permuta', className: 'text-text-secondary', dotClassName: 'bg-text-muted' }
};

const SPONSORSHIP_STATUS_HELP: Record<SponsorshipStatus, string> = {
  expired: 'Passou do vencimento e o ciclo seguinte ainda não abriu. A virada do ciclo acontece toda madrugada.',
  expiring: `O ciclo atual vence nos próximos ${EXPIRING_SOON_DAYS} dias. No vencimento abre o ciclo seguinte, com o mesmo valor e nada entregue.`,
  active: `O ciclo atual está no prazo: vence em mais de ${EXPIRING_SOON_DAYS} dias.`,
  none: 'Parceiro sem data de vencimento cadastrada: não abre ciclos mensais.',
  organic: 'Site, anúncios ou afiliado que não recebe produtos: só acompanhamos as vendas que ele traz.'
};

const SponsorshipStatusText = ({ status }: { status: SponsorshipStatus }) => {
  const meta = SPONSORSHIP_STATUS_META[status];
  return (
    <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap text-[13px]', meta.className)}>
      <span className={clsx('h-1.5 w-1.5 shrink-0 rounded-full', meta.dotClassName)} aria-hidden="true" />
      {meta.label}
      <PartnerInfoTip text={SPONSORSHIP_STATUS_HELP[status]} />
    </span>
  );
};

const formatBrandsSummary = (brands: string[]) => {
  if (!brands.length) return '';
  const visible = brands.slice(0, MAX_VISIBLE_BRANDS).join(', ');
  const hidden = brands.length - MAX_VISIBLE_BRANDS;
  return hidden > 0 ? `${visible} +${hidden}` : visible;
};

const segmentClassName = (active: boolean) =>
  clsx(
    'h-8 shrink-0 whitespace-nowrap rounded-md px-3 text-[13px] transition-colors',
    active ? 'bg-white/[0.08] font-medium text-text-primary' : 'text-text-secondary hover:text-text-primary'
  );

const menuItemClassName =
  'flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-sm text-text-primary outline-none data-[highlighted]:bg-white/[0.07]';

// Desktop: colunas alinhadas sob um cabeçalho discreto. Celular: nome primeiro, status à direita.
const PARTNER_GRID =
  'lg:grid lg:grid-cols-[minmax(0,1fr)_8.5rem_7.5rem_8rem_4.5rem_5.5rem_3.5rem_2.25rem] lg:items-center lg:gap-5';

const STATUS_FILTER_OPTIONS: SelectDropdownOption[] = [
  { value: '', label: 'Todos os status' },
  { value: 'expired', label: 'Vencidos' },
  { value: 'expiring', label: `Vencendo em ${EXPIRING_SOON_DAYS} dias` },
  { value: 'active', label: 'Em dia' },
  { value: 'none', label: 'Sem vencimento' },
  { value: 'organic', label: 'Sem permuta (site, anúncios, afiliado)' }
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

// Site, anúncios e afiliado sem vencimento não têm permuta (não "vencem").
const partnerStatus = (athlete: Athlete): SponsorshipStatus =>
  isOrganicPartner(athlete.profileType) && !athlete.sponsorshipDueDate ? 'organic' : getSponsorshipStatus(athlete.sponsorshipDueDate);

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

const labelClassName = 'block text-[13px] text-text-secondary';
const inputClassName = `h-11 w-full min-w-0 px-3.5 text-sm text-text-primary placeholder:text-text-muted ${GLASS_INPUT}`;
const triggerClassName = `group relative flex min-h-11 w-full items-center px-3.5 py-2 pr-10 text-left text-sm text-text-primary outline-none ${GLASS_INPUT} focus-visible:border-primary/40 disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-primary/40`;
const menuContentClassName = `z-[10050] w-[var(--radix-dropdown-menu-trigger-width)] overflow-hidden rounded-xl p-1 outline-none ${GLASS_POPOVER}`;
const menuSearchClassName = `flex h-9 items-center gap-2 px-2.5 ${GLASS_FIELD}`;
const checkboxItemClassName =
  'flex cursor-pointer select-none items-center justify-between gap-3 rounded-md px-2.5 py-2 text-sm text-text-primary outline-none transition-colors data-[highlighted]:bg-white/[0.07] data-[state=checked]:text-primary';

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
          className={triggerClassName}
        >
          <span className={`min-w-0 flex-1 truncate leading-5 ${display ? 'text-text-primary' : 'text-text-muted'}`}>
            {loading ? 'Carregando marcas…' : display || 'Selecione uma ou mais marcas'}
          </span>
          <span className="pointer-events-none absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center">
            <ChevronDown className="h-4 w-4 text-text-secondary transition-transform duration-200 group-data-[state=open]:rotate-180" />
          </span>
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          collisionPadding={16}
          className={menuContentClassName}
        >
          <div className="p-1 pb-1.5">
            <div className={menuSearchClassName}>
              <Search className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') event.stopPropagation();
                }}
                placeholder="Buscar marca"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-text-primary outline-none placeholder:text-text-muted"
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
                className={checkboxItemClassName}
              >
                <span className="min-w-0 whitespace-normal break-words leading-5">{option.label}</span>
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                  <DropdownMenu.ItemIndicator>
                    <Check className="h-4 w-4" />
                  </DropdownMenu.ItemIndicator>
                </span>
              </DropdownMenu.CheckboxItem>
            ))}
            {filteredOptions.length === 0 && (
              <p className="px-3 py-5 text-center text-[13px] text-text-secondary">Nenhuma marca cadastrada.</p>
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
  const [preview, setPreview] = useState<{ src: string; title: string } | null>(null);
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
    <>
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
          className={triggerClassName}
        >
          <span className={`min-w-0 flex-1 truncate leading-5 ${display ? 'text-text-primary' : 'text-text-muted'}`}>
            {loading ? 'Carregando produtos…' : display || 'Selecione um ou mais produtos'}
          </span>
          <span className="pointer-events-none absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center">
            <ChevronDown className="h-4 w-4 text-text-secondary transition-transform duration-200 group-data-[state=open]:rotate-180" />
          </span>
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          collisionPadding={16}
          className={menuContentClassName}
          // A foto ampliada fica fora do menu: clicar nela não deve fechá-lo.
          onInteractOutside={(event) => {
            if ((event.target as HTMLElement | null)?.closest('[data-image-preview]')) event.preventDefault();
          }}
        >
          <div className="p-1 pb-1.5">
            <div className={menuSearchClassName}>
              <Search className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
              <input
                ref={searchRef}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') event.stopPropagation();
                }}
                placeholder="Buscar produto"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-text-primary outline-none placeholder:text-text-muted"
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
                className={checkboxItemClassName}
              >
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  {product.imageUrl ? (
                    // Clicar na foto amplia; não marca o produto (o resto da linha marca).
                    <button
                      type="button"
                      onPointerDown={(event) => event.stopPropagation()}
                      onPointerUp={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setPreview({ src: product.imageUrl, title: product.productName || product.shortName });
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                      className="shrink-0 rounded-lg transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/60"
                      title="Ver foto"
                      aria-label={`Ver foto de ${product.productName || product.shortName}`}
                    >
                      <img
                        src={product.imageUrl}
                        alt=""
                        loading="lazy"
                        className="h-10 w-10 rounded-lg bg-white/[0.04] object-contain"
                      />
                    </button>
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-text-muted" aria-hidden="true">
                      <Package className="h-4 w-4" strokeWidth={1.6} />
                    </span>
                  )}
                  <span className="min-w-0 whitespace-normal break-words leading-5">
                    <span className="block font-medium">{product.productName || product.shortName}</span>
                    <span className="block text-[12.5px] text-text-secondary">{product.brandName}</span>
                  </span>
                </span>
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full">
                  <DropdownMenu.ItemIndicator>
                    <Check className="h-4 w-4" />
                  </DropdownMenu.ItemIndicator>
                </span>
              </DropdownMenu.CheckboxItem>
            ))}
            {filteredProducts.length === 0 && (
              <p className="px-3 py-5 text-center text-[13px] text-text-secondary">Nenhum produto disponível para as marcas selecionadas.</p>
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    <ImagePreview src={preview?.src ?? null} title={preview?.title} onClose={() => setPreview(null)} />
    </>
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
      className={`h-9 w-16 px-2 text-center text-sm tabular-nums text-text-primary ${GLASS_INPUT}`}
      aria-label={`Quantidade de ${product.productName || product.shortName}`}
    />
  );
};

const ProductQuantityList = ({ entries, onQuantityChange }: ProductQuantityListProps) => {
  if (!entries.length) return null;

  return (
    <ul>
      {entries.map(({ product, quantity }) => (
        <li key={product.productId} className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2.5 last:border-b-0">
          <div className="min-w-0">
            <p className="truncate text-sm text-text-primary">{product.productName || product.shortName}</p>
            <p className="text-[12.5px] text-text-secondary">
              {product.brandName} · <span className="tabular-nums">{product.stockQuantity}</span> em estoque
            </p>
          </div>
          <label className="flex shrink-0 items-center gap-2 text-[13px] text-text-secondary">
            Qtd.
            <ProductQuantityInput product={product} quantity={quantity} onQuantityChange={onQuantityChange} />
          </label>
        </li>
      ))}
    </ul>
  );
};

interface PartnerRowMenuProps {
  partner: Athlete;
  onEdit: (partner: Athlete) => void;
  onLeads: (partner: Athlete) => void;
  onFinancial: (partner: Athlete) => void;
  onProfile: (partner: Athlete) => void;
  onDeactivate: (partner: Athlete) => void;
}

const PartnerRowMenu = ({ partner, onProfile, onEdit, onLeads, onFinancial, onDeactivate }: PartnerRowMenuProps) => (
  <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <button
        type="button"
        onClick={(event) => event.stopPropagation()}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary data-[state=open]:bg-white/[0.06] data-[state=open]:text-text-primary"
        aria-label={`Ações de ${partner.name}`}
      >
        <MoreHorizontal className="h-[18px] w-[18px]" />
      </button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align="end"
        sideOffset={4}
        onClick={(event) => event.stopPropagation()}
        className={`z-50 min-w-[11rem] rounded-xl p-1 ${GLASS_POPOVER}`}
      >
        <DropdownMenu.Item className={menuItemClassName} onSelect={() => onProfile(partner)}>
          <History className="h-4 w-4 text-text-secondary" /> Ficha e histórico
        </DropdownMenu.Item>
        <DropdownMenu.Item className={menuItemClassName} onSelect={() => onEdit(partner)}>
          <Pencil className="h-4 w-4 text-text-secondary" /> Editar
        </DropdownMenu.Item>
        <DropdownMenu.Item className={menuItemClassName} onSelect={() => onLeads(partner)}>
          <Users className="h-4 w-4 text-text-secondary" /> Leads
        </DropdownMenu.Item>
        <DropdownMenu.Item className={menuItemClassName} onSelect={() => onFinancial(partner)}>
          <Wallet className="h-4 w-4 text-text-secondary" /> Financeiro
        </DropdownMenu.Item>
        <DropdownMenu.Separator className="my-1 h-px bg-line" />
        <DropdownMenu.Item
          className={clsx(menuItemClassName, 'text-danger data-[highlighted]:bg-danger/10')}
          onSelect={() => onDeactivate(partner)}
        >
          <UserMinus className="h-4 w-4" /> Desativar
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
);

const PartnerListSkeleton = () => (
  <div className="space-y-2" aria-busy="true" aria-label="Carregando parceiros">
    {Array.from({ length: 6 }, (_, index) => (
      <div key={index} className={`flex items-center gap-3 px-4 py-4 ${GLASS_CARD}`}>
        <span className="flex flex-1 flex-col gap-2">
          <span className="h-3.5 w-1/2 animate-pulse rounded bg-white/[0.06]" />
          <span className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
        </span>
        <span className="h-3.5 w-20 animate-pulse rounded bg-white/[0.05]" />
      </div>
    ))}
  </div>
);

const AthletesPage = () => {
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  // Ciclo atual da permuta (vira todo mês no vencimento) e vendas de cada parceiro.
  const [cycles, setCycles] = useState<Map<string, PartnerCycle>>(new Map());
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
  // Ficha do parceiro (mês atual e histórico): é o que abre ao clicar na linha.
  const [profilePartner, setProfilePartner] = useState<Athlete | null>(null);

  const [selectedAthleteForPayments, setSelectedAthleteForPayments] = useState<Athlete | null>(null);
  const queryClient = useQueryClient();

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
      const [response, cycleMap] = await Promise.all([listAthletes(), listPartnerCycles().catch(() => null)]);
      setAthletes(response);
      if (cycleMap) setCycles(cycleMap);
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

  // Permutas do ciclo atual: quanto já foi entregue (produtos + dinheiro) do que foi combinado.
  const cycleTotals = useMemo(
    () =>
      athletes.reduce(
        (sum, athlete) => {
          const cycle = cycles.get(athlete.id);
          if (!cycle || isOrganicPartner(athlete.profileType) && !cycle.total) return sum;
          return { paid: sum.paid + cycle.paidProducts + cycle.paidCash, total: sum.total + cycle.total };
        },
        { paid: 0, total: 0 }
      ),
    [athletes, cycles]
  );

  const partnerTypeCounts = useMemo(() => {
    const counts = Object.fromEntries(PARTNER_PROFILE_TYPES.map((type) => [type, 0])) as Record<PartnerProfileType, number>;
    athletes.forEach((athlete) => {
      counts[athlete.profileType] += 1;
    });
    return counts;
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

      if (statusFilter && partnerStatus(athlete) !== statusFilter) {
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

  const organicForm = isOrganicPartner(formState.profileType);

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

    const totalBarterCost = parseMoney(formState.totalBarterCost);
    // Site, anúncios e afiliado podem não ter permuta: sem produtos, valor nem datas.
    const withoutBarter = isOrganicPartner(formState.profileType) && totalBarterCost <= 0 && !formState.productIds.length;

    if (!withoutBarter && !editingAthlete && !formState.productIds.length) {
      setFormError('Selecione ao menos um produto para entregar ao parceiro.');
      return;
    }

    if (!withoutBarter && totalBarterCost <= 0) {
      setFormError('Informe o custo total da permuta.');
      return;
    }

    if (!editingAthlete && selectedProductsCost > totalBarterCost) {
      setFormError('O custo dos produtos selecionados não pode ser maior que o custo total da permuta.');
      return;
    }

    if (!withoutBarter && !formState.productReceivedDate) {
      setFormError('Informe a data de retirada dos produtos.');
      return;
    }

    if (!withoutBarter && !formState.sponsorshipDueDate) {
      setFormError('Informe a data de vencimento do patrocínio.');
      return;
    }

    if (!withoutBarter && formState.sponsorshipDueDate < formState.productReceivedDate) {
      setFormError('A data de vencimento não pode ser anterior à data de retirada dos produtos.');
      return;
    }

    setSavingAthlete(true);
    setFormError(null);

    const payload = {
      name: trimmedName,
      profileType: formState.profileType,
      brands: formState.brands,
      totalBarterCost: withoutBarter ? 0 : totalBarterCost,
      productReceivedDate: withoutBarter ? '' : formState.productReceivedDate,
      sponsorshipDueDate: withoutBarter ? '' : formState.sponsorshipDueDate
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
    <Button variant="primary" onClick={openCreateEditor} className="w-full sm:w-auto">
      <Plus className="h-4 w-4" />
      Novo parceiro
    </Button>
  );

  const pageDescription = 'Atletas, influenciadores, anúncios, site e afiliados: permutas de produtos e vendas geradas.';

  const openDeactivate = (row: Athlete) => {
    setDeleteError(null);
    setAthleteToDelete(row);
  };

  const kpis = (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
      <div className={`min-w-0 px-5 py-4 ${GLASS_CARD}`}>
        <dt className="text-[13px] text-text-secondary">Parceiros ativos</dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">{athletes.length}</dd>
      </div>
      <div className={`min-w-0 px-5 py-4 sm:order-last ${GLASS_CARD}`}>
        <dt className="text-[13px] text-text-secondary">Leads captados</dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">{athleteLeads.length}</dd>
      </div>
      <div className={`col-span-2 min-w-0 px-5 py-4 sm:col-span-1 ${GLASS_CARD}`}>
        <dt className="flex items-center gap-1.5 text-[13px] text-text-secondary">
          Permutas no ciclo atual
          <PartnerInfoTip text="Quanto já foi entregue (produtos + dinheiro) nos ciclos atuais de todos os parceiros, e o total combinado para esses ciclos." />
        </dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">{formatCurrency(cycleTotals.paid)}</dd>
        <dd className="text-[12.5px] tabular-nums text-text-muted">entregue de {formatCurrency(cycleTotals.total)} combinado</dd>
      </div>
    </dl>
  );

  if (loading) {
    return (
      <div className="space-y-8">
        <PageHeader title="Parceiros" description={pageDescription} action={pageAction} />
        <PartnerListSkeleton />
      </div>
    );
  }

  const profileTypeItems: Array<{ value: '' | PartnerProfileType; label: string; count: number }> = [
    { value: '', label: 'Todos', count: athletes.length },
    ...PARTNER_PROFILE_TYPES.map((type) => ({ value: type, label: PARTNER_TYPE_LABELS[type].plural, count: partnerTypeCounts[type] }))
  ];

  return (
    <div className="athletes-view space-y-8">
      <PageHeader title="Parceiros" description={pageDescription} action={pageAction} />

      {leadsError ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{leadsError}</p> : null}

      <PartnerCyclesPanel
        onOpenPartner={(partnerId) => {
          const partner = athletes.find((athlete) => athlete.id === partnerId);
          if (partner) setSelectedAthleteForPayments(partner);
        }}
      />

      {kpis}

      <section className="space-y-4" aria-label="Lista de parceiros">
        <div className="space-y-3">
          <FilterBar
            searchPlaceholder="Buscar parceiro ou marca"
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            refreshing={refreshing}
            onRefresh={() => {
              void refreshAthletes();
            }}
            refreshLabel="Atualizar parceiros"
          >
            <div className="min-w-0 flex-1 sm:w-52 sm:flex-none">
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
            <div className="w-full sm:w-52">
              <SelectDropdown
                value={statusFilter}
                options={STATUS_FILTER_OPTIONS}
                onChange={setStatusFilter}
                placeholder="Status do patrocínio"
                ariaLabel="Filtrar por status do patrocínio"
              />
            </div>
          </FilterBar>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div
              className="-mx-1 flex max-w-full items-center gap-1 overflow-x-auto px-1"
              role="radiogroup"
              aria-label="Filtrar por tipo de parceiro"
            >
              {profileTypeItems.map((item) => (
                <button
                  key={item.value || 'all'}
                  type="button"
                  role="radio"
                  aria-checked={profileTypeFilter === item.value}
                  onClick={() => setProfileTypeFilter(item.value)}
                  className={segmentClassName(profileTypeFilter === item.value)}
                >
                  {item.label}
                  <span className="ml-1.5 tabular-nums text-text-muted">{item.count}</span>
                </button>
              ))}
            </div>
            <p className="text-[13px] text-text-secondary" aria-live="polite">
              {refreshing
                ? 'Atualizando parceiros…'
                : athletes.length
                  ? `Mostrando ${filteredAthletes.length} de ${athletes.length} parceiros`
                  : null}
            </p>
          </div>

          {listError ? <p className="text-sm text-danger">{listError}</p> : null}
        </div>

        {refreshing && !filteredAthletes.length ? (
          <PartnerListSkeleton />
        ) : filteredAthletes.length ? (
          <div className={clsx('min-w-0 transition-opacity', refreshing && 'opacity-60')} aria-busy={refreshing}>
            <div
              className={clsx('hidden px-4 pb-2.5 text-[12.5px] text-text-secondary', PARTNER_GRID)}
              role="presentation"
            >
              <span>Parceiro</span>
              <span>Vencimento</span>
              <span className="inline-flex items-center justify-end gap-1">
                Permuta do ciclo
                <PartnerInfoTip text="Quanto já foi entregue ao parceiro (produtos + dinheiro) no ciclo atual, do valor combinado por mês." />
              </span>
              <span className="inline-flex items-center justify-end gap-1">
                Vendas no mês
                <PartnerInfoTip text="Vendas pagas dos clientes trazidos pelo parceiro no mês dele (do início ao vencimento do ciclo atual), contando recompras. Embaixo, o período e o total de vendas desde que virou parceiro." />
              </span>
              <span className="inline-flex items-center justify-end gap-1">
                Pedidos
                <PartnerInfoTip text="Quantidade de vendas pagas do parceiro no ciclo atual." />
              </span>
              <span className="inline-flex items-center justify-end gap-1">
                Retorno
                <PartnerInfoTip text="Resultado ÷ permuta entregue no ciclo. Resultado = vendas do ciclo − custo dos produtos vendidos − permuta entregue. Verde: o parceiro se paga; vermelho: prejuízo. Aparece depois de registrar a entrega." />
              </span>
              <span className="text-right">Leads</span>
              <span />
            </div>

            <ul className="space-y-2">
              {filteredAthletes.map((row) => {
                const status = partnerStatus(row);
                const cycle = cycles.get(row.id);
                const cyclePaid = (cycle?.paidProducts ?? 0) + (cycle?.paidCash ?? 0);
                // Com ciclo: vendas do ciclo atual (o total geral fica embaixo). Sem ciclo (site etc.): total.
                const hasCycle = Boolean(cycle?.agreementId) && status !== 'organic';
                const totalSales = cycle?.salesAmount ?? row.salesGenerated;
                const salesAmount = hasCycle ? cycle!.cycleSalesAmount : totalSales;
                const salesCount = hasCycle ? cycle!.cycleSalesCount : cycle?.salesCount ?? row.ordersGenerated;
                // Mesma conta do Resultado por parceiro: vendas − CMV − entregue; retorno = resultado ÷ entregue.
                const cycleResult = hasCycle ? cycle!.cycleSalesAmount - cycle!.cycleSalesCmv - cyclePaid : 0;
                const cycleReturn = hasCycle && cyclePaid > 0 ? (cycleResult / cyclePaid) * 100 : null;
                const leadsCount = leadCountByAthleteId.get(row.id) ?? 0;
                const brandsSummary = formatBrandsSummary(row.brands);

                return (
                  <li
                    key={row.id}
                    onClick={() => setProfilePartner(row)}
                    className={clsx(
                      'flex cursor-pointer flex-wrap items-start gap-x-3 gap-y-1.5 px-4 py-3.5',
                      GLASS_CARD_INTERACTIVE,
                      PARTNER_GRID
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setProfilePartner(row);
                        }}
                        className="block max-w-full truncate text-left text-[15px] font-medium text-text-primary"
                        title={row.name}
                      >
                        {row.name}
                      </button>
                      <p className="mt-0.5 truncate text-[13px] text-text-secondary" title={row.brands.join(', ')}>
                        {getPartnerTypeLabel(row.profileType)}
                        {brandsSummary ? <span className="text-text-muted"> · {brandsSummary}</span> : null}
                      </p>
                    </div>

                    {/* Celular: números do parceiro numa linha discreta, com a largura toda. */}
                    <p className="order-last basis-full text-[12.5px] tabular-nums text-text-muted lg:hidden">
                      {formatCurrency(salesAmount)} em vendas{hasCycle ? ' no mês' : ''}
                      {cycleReturn !== null ? ` · retorno ${Math.round(cycleReturn).toLocaleString('pt-BR')}%` : ''} · {salesCount}{' '}
                      {salesCount === 1 ? 'pedido' : 'pedidos'} · {leadsCount} {leadsCount === 1 ? 'lead' : 'leads'}
                    </p>

                    {/* Celular: status e vencimento à direita. */}
                    <div className="flex shrink-0 flex-col items-end gap-1 lg:hidden">
                      <SponsorshipStatusText status={status} />
                      {row.sponsorshipDueDate ? (
                        <span className="text-[12.5px] tabular-nums text-text-secondary">
                          {formatDateDisplay(row.sponsorshipDueDate)}
                        </span>
                      ) : null}
                    </div>

                    <div className="hidden min-w-0 flex-col gap-0.5 lg:flex">
                      {row.sponsorshipDueDate ? (
                        <span className="text-sm tabular-nums text-text-primary">{formatDateDisplay(row.sponsorshipDueDate)}</span>
                      ) : null}
                      <SponsorshipStatusText status={status} />
                    </div>
                    <span className="hidden text-right text-sm tabular-nums lg:block">
                      {status === 'organic' || !cycle?.total ? (
                        <span className="text-text-muted">—</span>
                      ) : (
                        <>
                          <span className="block text-text-primary">{formatCurrency(cyclePaid)}</span>
                          <span className="block text-[12px] text-text-muted">de {formatCurrency(cycle.total)}</span>
                        </>
                      )}
                    </span>
                    <span className="hidden text-right tabular-nums lg:block">
                      <span className="block text-[15px] font-medium text-text-primary">{formatCurrency(salesAmount)}</span>
                      {hasCycle && (
                        <>
                          {cycle?.startsAt && cycle.endsAt && (
                            <span className="block text-[11.5px] text-text-muted">
                              {formatDateDisplay(cycle.startsAt).slice(0, 5)} a {formatDateDisplay(cycle.endsAt).slice(0, 5)}
                            </span>
                          )}
                          <span className="block whitespace-nowrap text-[11.5px] text-text-muted">desde o início {formatCurrency(totalSales)}</span>
                        </>
                      )}
                    </span>
                    <span className="hidden text-right text-sm tabular-nums text-text-secondary lg:block">{salesCount}</span>
                    <span className="hidden text-right tabular-nums lg:block">
                      {cycleReturn === null ? (
                        <span className="text-sm text-text-muted" title={hasCycle ? 'Aparece quando a permuta do ciclo for entregue' : undefined}>—</span>
                      ) : (
                        <>
                          <span className={clsx('block text-sm font-medium', cycleReturn >= 0 ? 'text-ok' : 'text-danger')}>
                            {Math.round(cycleReturn).toLocaleString('pt-BR')}%
                          </span>
                          <span className={clsx('block text-[12px]', cycleResult >= 0 ? 'text-text-muted' : 'text-danger')}>{formatCurrency(cycleResult)}</span>
                        </>
                      )}
                    </span>
                    <span className="hidden text-right text-sm tabular-nums text-text-secondary lg:block">{leadsCount}</span>

                    <div className="-mr-1.5 -mt-1 flex justify-end lg:m-0">
                      <PartnerRowMenu
                        partner={row}
                        onProfile={setProfilePartner}
                        onEdit={openEditEditor}
                        onLeads={setSelectedAthleteForLeads}
                        onFinancial={setSelectedAthleteForPayments}
                        onDeactivate={openDeactivate}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          <div className={`py-12 text-center ${GLASS_CARD}`}>
            <p className="text-[15px] font-medium text-text-primary">
              {athletes.length ? 'Nenhum parceiro encontrado' : 'Nenhum parceiro cadastrado'}
            </p>
            <p className="mt-1 text-sm text-text-secondary">
              {athletes.length
                ? 'Ajuste a busca ou os filtros aplicados.'
                : 'Cadastre um parceiro (atleta, influenciador, anúncios, site ou afiliado) para começar.'}
            </p>
          </div>
        )}
      </section>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditor}
        title={editingAthlete ? 'Editar parceiro' : 'Novo parceiro patrocinado'}
        panelClassName={`w-[min(760px,96vw)] lg:w-[min(1000px,94vw)] ${MODAL_BG}`}
      >
        <form onSubmit={handleFormSubmit} className="space-y-6">
          <p className="text-sm text-text-secondary">
            Cadastre um parceiro (atleta, influenciador, anúncios, site ou afiliado) e as marcas entregues em permuta.
          </p>

          {formError ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{formError}</p> : null}

          <div className="space-y-2">
            <span className={labelClassName}>Tipo de parceiro</span>
            {editingAthlete ? (
              <p className="text-sm text-text-primary">{getPartnerTypeLabel(formState.profileType)}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Tipo de parceiro">
                {PARTNER_PROFILE_TYPES.map((type) => ({ value: type, label: PARTNER_TYPE_LABELS[type].label })).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={formState.profileType === option.value}
                    onClick={() => updateFormField('profileType', option.value)}
                    className={segmentClassName(formState.profileType === option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className={labelClassName}>Nome do parceiro</span>
              <input
                className={inputClassName}
                value={formState.name}
                onChange={(event) => updateFormField('name', event.target.value)}
                placeholder="Ex.: João Silva"
              />
            </label>

            <label className="space-y-1.5">
              <span className={labelClassName}>Marcas do produto entregue</span>
              <BrandMultiSelect
                value={formState.brands}
                options={brandOptions}
                onChange={(value) => updateFormField('brands', value)}
                loading={brandsLoading}
              />
            </label>

            {!editingAthlete && formState.brands.length ? (
              <div className="space-y-1.5 sm:col-span-2">
                <span className={labelClassName}>Produtos que o parceiro receberá{organicForm ? ' (opcional)' : ''}</span>
                <ProductMultiSelect
                  value={formState.productIds}
                  products={productsForSelectedBrands}
                  onChange={updateSelectedProductIds}
                  loading={productsLoading}
                />
                {productsError ? (
                  <p className="text-[13px] text-danger">{productsError}</p>
                ) : selectedProducts.length ? (
                  <>
                    <ProductQuantityList entries={selectedProductEntries} onQuantityChange={updateProductQuantity} />
                    <p className="text-[13px] text-text-secondary">
                      {selectedProducts.length} {selectedProducts.length === 1 ? 'produto selecionado' : 'produtos selecionados'}
                      {' · '}custo: <span className="tabular-nums">{formatCurrency(selectedProductsCost)}</span>
                    </p>
                  </>
                ) : (
                  <p className="text-[13px] text-text-muted">São exibidos somente os produtos das marcas selecionadas.</p>
                )}
              </div>
            ) : null}

            {editingAthlete ? (
              <div className="space-y-1.5 sm:col-span-2">
                <span className={labelClassName}>Produtos entregues</span>
                {deliveredProductsLoading ? (
                  <p className="text-sm text-text-secondary">Carregando produtos entregues…</p>
                ) : deliveredProductsError ? (
                  <p className="text-sm text-danger">{deliveredProductsError}</p>
                ) : deliveredProducts.length ? (
                  <ul className={`px-3 ${GLASS_CARD}`}>
                    {deliveredProducts.map((product) => (
                      <li
                        key={`${product.paymentId}-${product.itemId}`}
                        className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2 text-sm last:border-b-0"
                      >
                        <span className="min-w-0 truncate text-text-primary">
                          {product.productName || product.shortName}
                          <span className="text-text-secondary"> · {product.brandName}</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-text-secondary">Qtd. {product.quantity}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-text-secondary">Nenhum produto entregue foi registrado para este parceiro.</p>
                )}
                <p className="text-[13px] text-text-muted">Os itens acima já foram registrados e não serão baixados novamente.</p>
              </div>
            ) : null}

            {editingAthlete && formState.brands.length ? (
              <div className="space-y-1.5 sm:col-span-2">
                <span className={labelClassName}>Adicionar produtos</span>
                <ProductMultiSelect
                  value={formState.productIds}
                  products={productsForSelectedBrands}
                  onChange={updateSelectedProductIds}
                  loading={productsLoading}
                />
                {productsError ? (
                  <p className="text-[13px] text-danger">{productsError}</p>
                ) : selectedProducts.length ? (
                  <>
                    <ProductQuantityList entries={selectedProductEntries} onQuantityChange={updateProductQuantity} />
                    <p className="text-[13px] text-text-secondary">
                      {selectedProducts.length} {selectedProducts.length === 1 ? 'novo produto selecionado' : 'novos produtos selecionados'}
                      {' · '}custo: <span className="tabular-nums">{formatCurrency(selectedProductsCost)}</span>
                    </p>
                  </>
                ) : (
                  <p className="text-[13px] text-text-muted">Selecione os novos produtos que deverão ser entregues ao parceiro.</p>
                )}
              </div>
            ) : null}

            <label className="space-y-1.5">
              <span className={labelClassName}>{organicForm ? 'Custo da permuta por mês (opcional)' : 'Custo da permuta por mês'}</span>
              <input
                className={clsx(inputClassName, 'tabular-nums')}
                type="text"
                inputMode="numeric"
                value={formState.totalBarterCost}
                onKeyDown={handleMoneyKeyDown}
                onPaste={handleMoneyPaste}
                onChange={(event) => updateFormField('totalBarterCost', formatMoney(event.target.value))}
                placeholder="R$ 0,00"
              />
            </label>

            <div className="grid gap-x-4 gap-y-5 sm:col-span-2 sm:grid-cols-2">
              <p className="text-[12.5px] text-text-muted sm:col-span-2">
                {organicForm
                  ? 'Site, anúncios e afiliado não precisam de permuta: deixe em branco se não recebem produtos.'
                  : 'Todo mês, no vencimento, abre um ciclo novo com o mesmo valor e vencimento um mês depois.'}
              </p>
              <label className="space-y-1.5">
                <span className={labelClassName}>Data de retirada dos produtos{organicForm ? ' (opcional)' : ''}</span>
                <DateField
                  value={formState.productReceivedDate}
                  onChange={handleProductReceivedDateChange}
                />
              </label>

              <label className="space-y-1.5">
                <span className={labelClassName}>Vencimento do patrocínio{organicForm ? ' (opcional)' : ''}</span>
                <DateField
                  value={formState.sponsorshipDueDate}
                  onChange={handleSponsorshipDueDateChange}
                  min={formState.productReceivedDate || undefined}
                />
              </label>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-white/[0.06] pt-4 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={closeEditor} className="w-full sm:w-auto">
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingAthlete} className="w-full sm:w-auto sm:min-w-[160px]">
              {savingAthlete ? (
                <Fragment>
                  <ButtonSpinner />
                  {editingAthlete ? 'Salvando…' : 'Adicionando…'}
                </Fragment>
              ) : editingAthlete ? (
                'Salvar alterações'
              ) : (
                'Adicionar parceiro'
              )}
            </Button>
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
        panelClassName={`w-[min(520px,94vw)] ${MODAL_BG}`}
      >
        <div className="space-y-5">
          {deleteError ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{deleteError}</p> : null}

          <div className="space-y-2 text-sm text-text-primary">
            <p>
              Deseja realmente desativar o parceiro{' '}
              <span className="font-semibold">{athleteToDelete?.name}</span>?
            </p>
            <p className="text-text-secondary">
              Ele deixará de aparecer na listagem de parceiros ativos, mas o registro não será apagado permanentemente.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              onClick={() => {
                setAthleteToDelete(null);
                setDeleteError(null);
              }}
              disabled={deletingAthlete}
              className="w-full sm:w-auto"
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void handleDeleteAthlete();
              }}
              disabled={deletingAthlete}
              className="w-full bg-danger/10 sm:w-auto sm:min-w-[170px]"
            >
              {deletingAthlete ? (
                <Fragment>
                  <ButtonSpinner />
                  Desativando…
                </Fragment>
              ) : (
                'Desativar parceiro'
              )}
            </Button>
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

      <PartnerProfileDrawer
        partner={profilePartner}
        leadsCount={profilePartner ? leadCountByAthleteId.get(profilePartner.id) ?? 0 : 0}
        onClose={() => setProfilePartner(null)}
        onEdit={(partner) => {
          setProfilePartner(null);
          openEditEditor(partner);
        }}
        onPay={(partner) => {
          setProfilePartner(null);
          setSelectedAthleteForPayments(partner);
        }}
        onLeads={(partner) => {
          setProfilePartner(null);
          setSelectedAthleteForLeads(partner);
        }}
      />

      <PartnerFinancialDrawer
        partner={selectedAthleteForPayments}
        onClose={() => {
          setSelectedAthleteForPayments(null);
          // Uma entrega registrada no financeiro muda o ciclo: atualiza as permutas e a lista.
          void queryClient.invalidateQueries({ queryKey: ['partners', 'cycles-by-period'] });
          void queryClient.invalidateQueries({ queryKey: ['partners', 'history'] });
          void loadAthletes();
        }}
      />
    </div>
  );
};

export default AthletesPage;
