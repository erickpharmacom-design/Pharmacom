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
import { Check, ChevronDown, Pencil, Plus, Search, Trophy, X } from 'lucide-react';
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
import { DateField } from '@/components/ui/DateRangePicker';
import {
  Athlete,
  createAthlete,
  deleteAthlete,
  listAthletes,
  updateAthlete
} from '@/services/athletes.service';
import { getActiveBrandsCatalog } from '@/services/products.service';
import { formatCurrency, isoToDateInputBR } from '@/utils/format';

type SponsorshipStatus = 'expired' | 'expiring' | 'active' | 'none';

const EXPIRING_SOON_DAYS = 30;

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
  brands: string[];
  totalBarterCost: string;
  sponsorshipDueDate: string;
};

const labelClassName =
  'text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]';
const inputClassName =
  'w-full min-w-0 rounded-lg border border-white/12 bg-surface/70 px-4 py-3 text-sm text-[#eef3f9] placeholder:text-[#8fa0b8] transition focus:border-primary/80 focus:outline-none focus:ring-4 focus:ring-primary/25 hover:border-white/25';

const emptyAthleteForm: AthleteFormState = {
  name: '',
  brands: [],
  totalBarterCost: '',
  sponsorshipDueDate: ''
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
  brands: athlete?.brands ?? [],
  totalBarterCost: athlete ? formatMoney(String(Math.round(athlete.totalBarterCost * 100))) : '',
  sponsorshipDueDate: athlete?.sponsorshipDueDate ?? ''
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

const AthletesPage = () => {
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [brandFilter, setBrandFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingAthlete, setEditingAthlete] = useState<Athlete | null>(null);
  const [formState, setFormState] = useState<AthleteFormState>(emptyAthleteForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingAthlete, setSavingAthlete] = useState(false);

  const [athleteToDelete, setAthleteToDelete] = useState<Athlete | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingAthlete, setDeletingAthlete] = useState(false);

  const [brandOptions, setBrandOptions] = useState<{ value: string; label: string }[]>([]);
  const [brandsLoading, setBrandsLoading] = useState(true);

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

  const loadAthletes = useCallback(async () => {
    setListError(null);
    setRefreshing(true);

    try {
      const response = await listAthletes();
      setAthletes(response);
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Não foi possível carregar os atletas agora.';
      setListError(message);
      return false;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const refreshAthletes = useCallback(async () => {
    const updated = await loadAthletes();
    if (updated) {
      toast.success('Atletas atualizados', {
        description: 'Os dados desta página foram atualizados com sucesso.'
      });
    } else {
      toast.error('Não foi possível atualizar', {
        description: 'Tente novamente em alguns instantes.'
      });
    }
  }, [loadAthletes]);

  useEffect(() => {
    void loadAthletes();
  }, [loadAthletes]);

  const brandFilterOptions = useMemo<SelectDropdownOption[]>(
    () => [{ value: '', label: 'Todas as marcas' }, ...brandOptions],
    [brandOptions]
  );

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

      return true;
    });
  }, [athletes, searchQuery, brandFilter, statusFilter]);

  const resetEditor = () => {
    setEditingAthlete(null);
    setFormState(emptyAthleteForm);
    setFormError(null);
  };

  const openCreateEditor = () => {
    resetEditor();
    setIsEditorOpen(true);
  };

  const openEditEditor = (athlete: Athlete) => {
    setEditingAthlete(athlete);
    setFormState(toAthleteFormState(athlete));
    setFormError(null);
    setIsEditorOpen(true);
  };

  const closeEditor = () => {
    if (savingAthlete) return;
    setIsEditorOpen(false);
    resetEditor();
  };

  const updateFormField = <K extends keyof AthleteFormState>(field: K, value: AthleteFormState[K]) => {
    setFormState((current) => ({ ...current, [field]: value }));
    setFormError(null);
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
      setFormError('Informe o nome do atleta.');
      return;
    }

    if (!formState.brands.length) {
      setFormError('Selecione ao menos uma marca.');
      return;
    }

    const totalBarterCost = parseMoney(formState.totalBarterCost);
    if (totalBarterCost <= 0) {
      setFormError('Informe o custo total da permuta.');
      return;
    }

    if (!formState.sponsorshipDueDate) {
      setFormError('Informe a data de vencimento do patrocínio.');
      return;
    }

    setSavingAthlete(true);
    setFormError(null);

    const payload = {
      name: trimmedName,
      brands: formState.brands,
      totalBarterCost,
      sponsorshipDueDate: formState.sponsorshipDueDate
    };

    try {
      if (editingAthlete) {
        await updateAthlete(editingAthlete.id, payload);
      } else {
        await createAthlete(payload);
      }

      await loadAthletes();
      toast.success(editingAthlete ? 'Atleta atualizado' : 'Atleta cadastrado', {
        description: editingAthlete
          ? `Atleta ${trimmedName} atualizado com sucesso.`
          : `Atleta ${trimmedName} adicionado com sucesso.`
      });
      setIsEditorOpen(false);
      resetEditor();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : editingAthlete
            ? 'Falha ao atualizar atleta.'
            : 'Falha ao adicionar atleta.'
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
      toast.success('Atleta removido', {
        description: `Atleta ${athleteToDelete.name} removido com sucesso.`
      });
      setAthleteToDelete(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Falha ao remover atleta.');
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
      Novo atleta
    </button>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Atletas"
          description="Gerencie atletas patrocinados, permutas de produtos e vendas geradas."
          action={pageAction}
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando atletas..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Atletas"
        description="Gerencie atletas patrocinados, permutas de produtos e vendas geradas."
        action={pageAction}
      />

      {refreshing ? (
        <div className="text-xs text-text-secondary">Atualizando atletas...</div>
      ) : null}
      {listError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {listError}
        </div>
      ) : null}

      <SectionCard>
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <SearchInput
              placeholder="Pesquisar atleta ou marca..."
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
            label="Atualizar atletas"
          />
        </div>

        {refreshing || filteredAthletes.length ? (
            <DataTable
              data={filteredAthletes}
              loading={refreshing}
              stickyHeader
              fixedLayout
              maxBodyHeight="min(70dvh, 44rem)"
              minTableWidth="1100px"
              scrollRegionLabel="Tabela de atletas"
              columns={[
                {
                  key: 'name',
                  header: 'Atleta',
                  width: '13rem',
                  render: (row) => (
                    <span className="block text-[1rem] font-semibold text-[#f2f7ff]">
                      {row.name}
                    </span>
                  )
                },
                {
                  key: 'brands',
                  header: 'Marcas entregues',
                  width: '16rem',
                  render: (row) => (
                    <span className="text-[0.95rem] text-[#cad7e8]">
                      {row.brands.length ? row.brands.join(', ') : '-'}
                    </span>
                  )
                },
                {
                  key: 'totalBarterCost',
                  header: 'Custo da permuta',
                  width: '10rem',
                  align: 'right',
                  render: (row) => (
                    <span className="text-[0.95rem] text-[#dbe7f7]">
                      {formatCurrency(row.totalBarterCost)}
                    </span>
                  )
                },
                {
                  key: 'sponsorshipDueDate',
                  header: 'Vencimento',
                  width: '9.5rem',
                  render: (row) => {
                    const status = getSponsorshipStatus(row.sponsorshipDueDate);
                    const meta = SPONSORSHIP_STATUS_META[status];
                    return (
                      <div className="flex flex-col gap-1">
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
                  width: '10rem',
                  align: 'right',
                  render: (row) => (
                    <span className="text-[0.95rem] font-medium text-emerald-200">
                      {formatCurrency(row.salesGenerated)}
                    </span>
                  )
                },
                {
                  key: 'ordersGenerated',
                  header: 'Pedidos',
                  width: '7rem',
                  align: 'right',
                  render: (row) => (
                    <span className="text-[0.95rem] text-[#dbe7f7]">{row.ordersGenerated}</span>
                  )
                },
                {
                  key: 'actions',
                  header: 'Ações',
                  width: '104px',
                  align: 'right',
                  render: (row) => (
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openEditEditor(row)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-primary/60 hover:bg-primary/12 hover:text-primary"
                        aria-label={`Editar ${row.name}`}
                        title="Editar atleta"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setAthleteToDelete(row);
                        }}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-rose-400/70 hover:bg-rose-500/10 hover:text-rose-300"
                        aria-label={`Remover ${row.name}`}
                        title="Remover atleta"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )
                }
              ]}
            />
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              <Trophy className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-[#eef5ff]">
                {athletes.length ? 'Nenhum atleta encontrado' : 'Nenhum atleta cadastrado'}
              </p>
              <p className="text-sm text-[#8fa0b8]">
                {athletes.length
                  ? 'Ajuste a busca ou os filtros aplicados.'
                  : 'Cadastre um atleta patrocinado para começar.'}
              </p>
            </div>
          </div>
        )}

        {!refreshing && athletes.length ? (
          <p className="mt-4 text-xs text-text-secondary">
            Mostrando {filteredAthletes.length} de {athletes.length} atletas.
          </p>
        ) : null}
      </SectionCard>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditor}
        title={editingAthlete ? 'Editar atleta' : 'Novo atleta patrocinado'}
        panelClassName="w-[min(760px,96vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <form onSubmit={handleFormSubmit} className="space-y-6">
          <p className="text-sm text-[#9fb2ca]">
            Cadastre um atleta patrocinado e as marcas entregues em permuta.
          </p>

          {formError ? (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {formError}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-2">
              <span className={labelClassName}>Nome do atleta</span>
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

            <label className="space-y-2">
              <span className={labelClassName}>Data de vencimento do patrocínio</span>
              <DateField
                value={formState.sponsorshipDueDate}
                onChange={(iso) => updateFormField('sponsorshipDueDate', iso)}
              />
            </label>
          </div>

          <div className="flex justify-end gap-3 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={closeEditor}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingAthlete}
              className="inline-flex min-w-[160px] items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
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
        title="Remover atleta"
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
              Tem certeza que deseja remover o atleta{' '}
              <span className="font-semibold text-white">{athleteToDelete?.name}</span>?
            </p>
            <p className="text-[#9fb2ca]">
              Os dados de permuta deste atleta serão removidos permanentemente.
            </p>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setAthleteToDelete(null);
                setDeleteError(null);
              }}
              disabled={deletingAthlete}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                void handleDeleteAthlete();
              }}
              disabled={deletingAthlete}
              className="inline-flex min-w-[170px] items-center justify-center gap-2 rounded-lg bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(244,63,94,0.28)] transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deletingAthlete ? (
                <Fragment>
                  <ButtonSpinner className="text-white" />
                  Removendo...
                </Fragment>
              ) : (
                'Remover atleta'
              )}
            </button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
};

export default AthletesPage;
