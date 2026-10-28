import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import SearchInput from '@/components/ui/SearchInput';
import ModalShell from '@/components/ui/ModalShell';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import RefreshButton from '@/components/ui/RefreshButton';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import { GLASS_CARD, GLASS_CARD_INTERACTIVE, GLASS_DIVIDER, GLASS_INPUT, GLASS_POPOVER, MODAL_BG } from '@/styles/glass';
import {
  CepAddressResult,
  createOrUpdateSupplier,
  findSupplierByDocument,
  getAddressByCep,
  getSuppliers,
  inactivateSupplier
} from '@/services/contacts.service';
import { Supplier } from '@/types/domain';
import {
  formatCnpjBR,
  formatPhoneBR,
  formatPhoneInput,
  getPhoneInputFeedback,
  formatZipCodeBR,
  getZipCodeDigits,
  isValidCnpjBR,
  isValidZipCodeBR,
  isValidPhoneWithCountryCodeBR
} from '@/utils/format';

interface SupplierFormState {
  contactTypeId: number;
  companyName: string;
  tradeName: string;
  document: string;
  email: string;
  phone: string;
  contactName: string;
  contactSource: string;
  notes: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  zipCode: string;
  complement: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface CepLookupState {
  loading: boolean;
  error: string | null;
  resolvedCep: string;
}

const contactSourceOptions = ['WhatsApp', 'Instagram', 'Facebook'] as const;
const defaultContactSource = contactSourceOptions[0];
const contactSourceDropdownOptions: SelectDropdownOption[] = contactSourceOptions.map((option) => ({
  value: option,
  label: option
}));
const normalizeContactSource = (value: string) =>
  contactSourceOptions.includes(value as (typeof contactSourceOptions)[number])
    ? value
    : defaultContactSource;

const emptyFormState: SupplierFormState = {
  contactTypeId: 2,
  companyName: '',
  tradeName: '',
  document: '',
  email: '',
  phone: '',
  contactName: '',
  contactSource: defaultContactSource,
  notes: '',
  street: '',
  number: '',
  neighborhood: '',
  city: '',
  state: '',
  zipCode: '',
  complement: '',
  isActive: true,
  createdAt: '',
  updatedAt: ''
};

// Campos do formulário no padrão vidro (o mesmo de Clientes e Parceiros); rótulos em frase normal.
const modalLabelClassName = 'text-[13px] text-text-secondary';
const modalInputClassName = `h-11 w-full min-w-0 px-3.5 text-sm text-text-primary placeholder:text-text-muted ${GLASS_INPUT}`;
const readOnlyInputClassName =
  'h-11 w-full min-w-0 cursor-default rounded-xl border border-white/[0.04] bg-white/[0.015] px-3.5 text-sm text-text-secondary focus:outline-none';
const textareaClassName = `min-h-28 w-full min-w-0 resize-y px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted ${GLASS_INPUT}`;
const fieldHintClassName = 'text-[12.5px] text-text-muted';
const sectionTitleClassName = 'text-[15px] font-semibold text-text-primary';
const formSectionClassName = `space-y-4 border-t ${GLASS_DIVIDER} pt-6`;

// Desktop: colunas alinhadas sob um cabeçalho discreto. Celular: razão social como título e detalhes abaixo.
const SUPPLIER_GRID =
  'md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,13rem)_minmax(0,10rem)_5rem_2.25rem] md:items-center md:gap-6';

interface FieldProps {
  label: string;
  children: ReactNode;
  className?: string;
  /** "div" quando o campo é um menu (um label repassaria o clique ao botão). */
  as?: 'label' | 'div';
}

const Field = ({ label, children, className, as: Tag = 'label' }: FieldProps) => (
  <Tag className={clsx('flex min-w-0 flex-col gap-1.5', className)}>
    <span className={modalLabelClassName}>{label}</span>
    {children}
  </Tag>
);

const StatusText = ({ active }: { active: boolean }) => (
  <span className={clsx('inline-flex items-center gap-1.5 text-[13px]', active ? 'text-ok' : 'text-danger')}>
    <span className={clsx('h-1.5 w-1.5 rounded-full', active ? 'bg-ok' : 'bg-danger')} aria-hidden="true" />
    {active ? 'Ativo' : 'Inativo'}
  </span>
);

const menuItemClassName =
  'flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-sm outline-none';

const RowMenu = ({ label, onEdit, onDelete }: { label: string; onEdit: () => void; onDelete: () => void }) => (
  <DropdownMenu.Root modal={false}>
    <DropdownMenu.Trigger asChild>
      <button
        type="button"
        onClick={(event) => event.stopPropagation()}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary data-[state=open]:bg-white/[0.06] data-[state=open]:text-text-primary"
        aria-label={`Ações de ${label}`}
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
        <DropdownMenu.Item className={clsx(menuItemClassName, 'text-text-primary data-[highlighted]:bg-white/[0.07]')} onSelect={onEdit}>
          <Pencil className="h-4 w-4 text-text-secondary" /> Editar
        </DropdownMenu.Item>
        <DropdownMenu.Separator className="my-1 h-px bg-line" />
        <DropdownMenu.Item
          className={clsx(menuItemClassName, 'text-danger data-[highlighted]:bg-danger/10')}
          onSelect={onDelete}
        >
          <Trash2 className="h-4 w-4" /> Excluir
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
);

const SuppliersListSkeleton = () => (
  <div className="space-y-3" aria-busy="true" aria-label="Carregando fornecedores...">
    <div className="flex items-center gap-2">
      <div className="h-10 w-full animate-pulse rounded-lg bg-white/[0.045] sm:w-[22rem]" />
      <div className="h-10 w-10 shrink-0 animate-pulse rounded-lg bg-white/[0.03]" />
    </div>
    <div className="h-3.5 w-48 animate-pulse rounded bg-white/[0.06]" />
    <div className="space-y-2 pt-3">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className={`flex items-center gap-3 px-4 py-4 ${GLASS_CARD}`}>
          <span className="flex flex-1 flex-col gap-2">
            <span className="h-3.5 w-1/2 animate-pulse rounded bg-white/[0.06] md:w-1/4" />
            <span className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04] md:w-1/6" />
          </span>
          <span className="hidden h-3.5 w-28 animate-pulse rounded bg-white/[0.04] md:block" />
          <span className="hidden h-3.5 w-24 animate-pulse rounded bg-white/[0.04] md:block" />
          <span className="h-8 w-8 animate-pulse rounded-lg bg-white/[0.03]" />
        </div>
      ))}
    </div>
  </div>
);
const SUPPLIERS_BATCH_SIZE = 20;
const emptyCepLookupState: CepLookupState = {
  loading: false,
  error: null,
  resolvedCep: ''
};

const normalizeForSearch = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const digitsOnly = (value: string) => value.replace(/\D/g, '');

const getMatchScore = (supplier: Supplier, rawSearch: string) => {
  const search = normalizeForSearch(rawSearch);
  if (!search) return 1;

  const fields = [
    supplier.companyName || supplier.name || '',
    supplier.tradeName || '',
    supplier.contactName || supplier.contact || '',
    supplier.phone,
    supplier.city,
    supplier.state
  ].map(normalizeForSearch);

  let bestScore = 0;

  for (const field of fields) {
    if (!field) continue;
    if (field === search) bestScore = Math.max(bestScore, 120);
    if (field.startsWith(search)) {
      bestScore = Math.max(bestScore, 100 - Math.min(field.length - search.length, 20));
    }

    const index = field.indexOf(search);
    if (index >= 0) {
      bestScore = Math.max(bestScore, 80 - Math.min(index, 30));
    }

    const words = field.split(/\s+/).filter(Boolean);
    if (words.some((word) => word.startsWith(search))) {
      bestScore = Math.max(bestScore, 75);
    }
  }

  return bestScore;
};

const formatDateField = (value: string) => {
  if (!value) return '-';

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) return value;

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(parsedDate);
};

const toFormState = (supplier: Supplier): SupplierFormState => ({
  contactTypeId: 2,
  companyName: supplier.companyName || supplier.name || '',
  tradeName: supplier.tradeName || supplier.name || '',
  document: supplier.document || '',
  email: supplier.email || '',
  phone: formatPhoneBR(supplier.phone),
  contactName: supplier.contactName || supplier.contact || '',
  contactSource: normalizeContactSource(supplier.contactSource || ''),
  notes: supplier.notes || '',
  street: supplier.street || '',
  number: supplier.number || '',
  neighborhood: supplier.neighborhood || '',
  city: supplier.city || '',
  state: supplier.state || '',
  zipCode: formatZipCodeBR(supplier.zipCode || ''),
  complement: supplier.complement || '',
  isActive: supplier.isActive ?? true,
  createdAt: supplier.createdAt || '',
  updatedAt: supplier.updatedAt || ''
});

const SuppliersPage = () => {
  const [supplierList, setSupplierList] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(SUPPLIERS_BATCH_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [formState, setFormState] = useState<SupplierFormState>(emptyFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [cepLookup, setCepLookup] = useState<CepLookupState>(emptyCepLookupState);

  const [supplierToDelete, setSupplierToDelete] = useState<Supplier | null>(null);
  const [deletingSupplier, setDeletingSupplier] = useState(false);
  const [deleteSupplierError, setDeleteSupplierError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingError(null);

    getSuppliers()
      .then((suppliersData) => {
        if (!active) return;
        setSupplierList(suppliersData.map((supplier) => ({ ...supplier })));
      })
      .catch((error: Error) => {
        if (!active) return;
        setLoadingError(error.message || 'Falha ao carregar fornecedores.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const refreshSuppliers = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setLoadingError(null);

    try {
      const suppliersData = await getSuppliers();
      setSupplierList(suppliersData.map((supplier) => ({ ...supplier })));
      toast.success('Fornecedores atualizados', {
        description: 'Os dados desta página foram atualizados com sucesso.'
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao atualizar fornecedores.';
      setLoadingError(message);
      toast.error('Não foi possível atualizar', { description: message });
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);

  const filteredSuppliers = useMemo(() => {
    const activeSuppliers = supplierList.filter((supplier) => supplier.isActive);
    const term = searchQuery.trim();
    if (!term) return activeSuppliers;

    return activeSuppliers
      .map((supplier) => ({ supplier, score: getMatchScore(supplier, term) }))
      .filter((entry) => entry.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          (a.supplier.companyName || a.supplier.name).localeCompare(
            b.supplier.companyName || b.supplier.name,
            'pt-BR'
          )
      )
      .map((entry) => entry.supplier);
  }, [searchQuery, supplierList]);

  const totalCount = supplierList.filter((supplier) => supplier.isActive).length;
  const filteredCount = filteredSuppliers.length;
  const hasMoreVisibleSuppliers = visibleCount < filteredCount;

  useEffect(() => {
    setVisibleCount(SUPPLIERS_BATCH_SIZE);
  }, [searchQuery, supplierList]);

  const loadMoreSuppliers = useCallback(async () => {
    if (loading || loadingMore || !hasMoreVisibleSuppliers) return;
    setLoadingMore(true);
    setVisibleCount((current) => Math.min(current + SUPPLIERS_BATCH_SIZE, filteredCount));
    setLoadingMore(false);
  }, [filteredCount, hasMoreVisibleSuppliers, loading, loadingMore]);

  useEffect(() => {
    const handleScroll = () => {
      if (loading || loadingMore || !hasMoreVisibleSuppliers) return;
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 280;

      if (nearBottom) {
        void loadMoreSuppliers();
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [hasMoreVisibleSuppliers, loadMoreSuppliers, loading, loadingMore]);

  const visibleSuppliers = useMemo(
    () => filteredSuppliers.slice(0, visibleCount),
    [filteredSuppliers, visibleCount]
  );

  const updateFormField = <K extends keyof SupplierFormState>(
    key: K,
    value: SupplierFormState[K]
  ) => {
    setFormState((current) => ({ ...current, [key]: value }));
  };

  const closeEditorModal = () => {
    setIsEditorOpen(false);
    setEditingSupplierId(null);
    setFormError(null);
    setCepLookup(emptyCepLookupState);
  };

  const openCreateModal = () => {
    setEditingSupplierId(null);
    setFormError(null);
    setFormState(emptyFormState);
    setCepLookup(emptyCepLookupState);
    setIsEditorOpen(true);
  };

  const openEditModal = (supplier: Supplier) => {
    setEditingSupplierId(supplier.id);
    setFormError(null);
    setFormState(toFormState(supplier));
    setCepLookup({
      loading: false,
      error: null,
      resolvedCep: getZipCodeDigits(supplier.zipCode || '')
    });
    setIsEditorOpen(true);
  };

  const setCepLookupPartial = (partial: Partial<CepLookupState>) => {
    setCepLookup((current) => ({ ...current, ...partial }));
  };

  const applyAddressFromCep = (address: CepAddressResult, cepDigits: string) => {
    setFormState((current) => ({
      ...current,
      zipCode: formatZipCodeBR(address.zipCode || cepDigits),
      street: address.street || current.street,
      neighborhood: address.neighborhood || current.neighborhood,
      city: address.city || current.city,
      state: (address.state || current.state).toUpperCase(),
      complement: current.complement || address.complement
    }));
  };

  const lookupAddressByCep = async (rawZipCode: string) => {
    const cepDigits = getZipCodeDigits(rawZipCode);

    if (cepDigits.length !== 8) {
      setCepLookupPartial({ error: null, resolvedCep: '' });
      return;
    }

    if (cepLookup.resolvedCep === cepDigits) return;

    setCepLookupPartial({ loading: true, error: null });

    try {
      const address = await getAddressByCep(cepDigits);
      applyAddressFromCep(address, cepDigits);
      setCepLookupPartial({ loading: false, error: null, resolvedCep: cepDigits });
    } catch (error) {
      setCepLookupPartial({
        loading: false,
        error: error instanceof Error ? error.message : 'Falha ao buscar CEP.',
        resolvedCep: ''
      });
    }
  };

  const handleSaveSupplier = async () => {
    const normalized: SupplierFormState = {
      ...formState,
      contactTypeId: 2,
      companyName: formState.companyName.trim(),
      tradeName: formState.tradeName.trim(),
      document: formState.document.trim(),
      email: formState.email.trim(),
      phone: formatPhoneBR(formState.phone),
      contactName: formState.contactName.trim(),
      contactSource: normalizeContactSource(formState.contactSource.trim()),
      notes: formState.notes.trim(),
      street: formState.street.trim(),
      number: formState.number.trim(),
      neighborhood: formState.neighborhood.trim(),
      city: formState.city.trim(),
      state: formState.state.trim().toUpperCase(),
      zipCode: formatZipCodeBR(formState.zipCode),
      complement: formState.complement.trim()
    };

    if (
      !normalized.companyName ||
      !normalized.contactName ||
      !normalized.phone ||
      !normalized.city ||
      !normalized.state
    ) {
      setFormError(
        'Preencha razão social, contato, telefone, cidade e UF para salvar.'
      );
      return;
    }

    if (!isValidPhoneWithCountryCodeBR(normalized.phone)) {
      setFormError('Telefone inválido. Use padrão com DDD, ex: (11) 99999-9999.');
      return;
    }

    if (!normalized.document || !isValidCnpjBR(normalized.document)) {
      setFormError('CNPJ inválido. Use um CNPJ válido no formato 00.000.000/0000-00.');
      return;
    }

    if (normalized.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email)) {
      setFormError('E-mail inválido.');
      return;
    }

    if (!/^[A-Z]{2}$/.test(normalized.state)) {
      setFormError('UF inválida. Use 2 letras, ex: SP.');
      return;
    }

    if (normalized.zipCode && !isValidZipCodeBR(normalized.zipCode)) {
      setFormError('CEP inválido. Use 8 dígitos no formato 00000-000.');
      return;
    }

    if (!editingSupplierId) {
      const normalizedDocument = digitsOnly(normalized.document);
      if (normalizedDocument) {
        let duplicateSupplier = null as Supplier | null;
        try {
          duplicateSupplier = await findSupplierByDocument(normalized.document);
        } catch {
          duplicateSupplier =
            supplierList.find(
              (supplier) => digitsOnly(supplier.document || '') === normalizedDocument
            ) || null;
        }

        if (duplicateSupplier) {
          setFormError(`O fornecedor com CNPJ ${formatCnpjBR(normalized.document)} já existe na base.`);
          return;
        }
      }
    }

    setFormError(null);
    setSavingSupplier(true);

    try {
      const requestPayload = {
        contactTypeId: normalized.contactTypeId,
        companyName: normalized.companyName,
        tradeName: normalized.tradeName,
        document: normalized.document,
        email: normalized.email,
        phone: normalized.phone,
        contactName: normalized.contactName,
        contactSource: normalized.contactSource,
        notes: normalized.notes,
        street: normalized.street,
        number: normalized.number,
        neighborhood: normalized.neighborhood,
        city: normalized.city,
        state: normalized.state,
        zipCode: normalized.zipCode,
        complement: normalized.complement,
        isActive: true
      };

      await createOrUpdateSupplier(requestPayload);

      const suppliersData = await getSuppliers();
      setSupplierList(suppliersData.map((supplier) => ({ ...supplier })));
      closeEditorModal();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : editingSupplierId
            ? 'Falha ao atualizar fornecedor.'
            : 'Falha ao criar fornecedor.'
      );
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleDeleteSupplier = () => {
    if (!supplierToDelete || deletingSupplier) return;

    setDeleteSupplierError(null);
    setDeletingSupplier(true);

    void (async () => {
      try {
        await inactivateSupplier(supplierToDelete.id);
        const suppliersData = await getSuppliers();
        setSupplierList(suppliersData.map((supplier) => ({ ...supplier })));
        setSupplierToDelete(null);
      } catch (error) {
        setDeleteSupplierError(
          error instanceof Error ? error.message : 'Falha ao excluir fornecedor.'
        );
      } finally {
        setDeletingSupplier(false);
      }
    })();
  };

  const isSearching = Boolean(searchQuery.trim());
  const listSummary = isSearching
    ? `${filteredCount} ${filteredCount === 1 ? 'correspondência' : 'correspondências'} · ${totalCount} fornecedores ativos`
    : `Mostrando ${visibleSuppliers.length} de ${totalCount} fornecedores ativos`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fornecedores"
        description="Parceiros de abastecimento"
        action={
          <Button variant="primary" onClick={openCreateModal} className="w-full sm:w-auto">
            <Plus className="h-4 w-4" />
            Adicionar fornecedor
          </Button>
        }
      />

      {loading ? (
        <SuppliersListSkeleton />
      ) : loadingError ? (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{loadingError}</p>
      ) : (
        <>
          <div className="space-y-3">
            <div className="flex min-w-0 items-center gap-2">
              <SearchInput
                placeholder="Buscar por nome, contato, telefone ou cidade"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-label="Buscar fornecedores"
              />
              <RefreshButton
                loading={refreshing}
                onClick={() => {
                  void refreshSuppliers();
                }}
                label="Atualizar fornecedores"
              />
            </div>
            {!!supplierList.length && (
              <p className="text-[13px] text-text-secondary" aria-live="polite">
                {refreshing ? 'Atualizando fornecedores…' : listSummary}
              </p>
            )}
          </div>

          {visibleSuppliers.length ? (
            <div className={clsx('min-w-0 transition-opacity', refreshing && 'opacity-60')} aria-busy={refreshing}>
              <div
                className={clsx('hidden px-4 pb-2.5 text-[12.5px] text-text-secondary', SUPPLIER_GRID)}
                role="presentation"
              >
                <span>Fornecedor</span>
                <span>Contato</span>
                <span>Cidade</span>
                <span>Status</span>
                <span />
              </div>
              <ul className="space-y-2">
                {visibleSuppliers.map((row) => {
                  const companyName = row.companyName || row.name;
                  const tradeName = row.tradeName && row.tradeName !== companyName ? row.tradeName : '';
                  const contactName = row.contactName || row.contact;
                  const phone = formatPhoneBR(row.phone);
                  const place = [row.city, row.state].filter(Boolean).join(', ');

                  return (
                    <li
                      key={row.id}
                      onClick={() => openEditModal(row)}
                      className={clsx(
                        'flex cursor-pointer items-center gap-3 px-4 py-3.5',
                        GLASS_CARD_INTERACTIVE,
                        SUPPLIER_GRID
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            openEditModal(row);
                          }}
                          className="block max-w-full truncate text-left text-[15px] font-medium text-text-primary"
                        >
                          {companyName}
                        </button>
                        {tradeName ? (
                          <p className="mt-0.5 truncate text-[13px] text-text-secondary">{tradeName}</p>
                        ) : null}
                        {/* Celular: contato, telefone e cidade abaixo do nome. */}
                        <p className="mt-0.5 truncate text-[13px] text-text-secondary md:hidden">
                          {[contactName, phone].filter(Boolean).join(' · ') || '-'}
                        </p>
                        <p className="mt-0.5 truncate text-[13px] text-text-muted md:hidden">{place || 'Sem cidade'}</p>
                      </div>

                      <div className="hidden min-w-0 md:block">
                        <p className="truncate text-sm text-text-primary">{contactName || '-'}</p>
                        {phone ? <p className="mt-0.5 truncate text-[13px] tabular-nums text-text-secondary">{phone}</p> : null}
                      </div>
                      <span className="hidden min-w-0 items-baseline gap-1.5 text-sm text-text-secondary md:flex">
                        <span className="truncate">{row.city || '-'}</span>
                        {row.state ? <span className="shrink-0 text-[12.5px] text-text-muted">{row.state}</span> : null}
                      </span>

                      <div className="flex shrink-0 items-center justify-end gap-1 md:contents">
                        <StatusText active={row.isActive ?? true} />
                        <div className="flex justify-end">
                          <RowMenu
                            label={companyName}
                            onEdit={() => openEditModal(row)}
                            onDelete={() => setSupplierToDelete(row)}
                          />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className={`py-12 text-center text-sm text-text-secondary ${GLASS_CARD}`}>
              {isSearching
                ? 'Nenhum fornecedor encontrado para a pesquisa. Tente outro nome, contato ou telefone.'
                : 'Nenhum fornecedor cadastrado ainda. Use “Adicionar fornecedor” para começar.'}
            </p>
          )}

          {!!supplierList.length && (loadingMore || (hasMoreVisibleSuppliers && !isSearching)) && (
            <p className="text-center text-[13px] text-text-secondary">
              {loadingMore ? 'Carregando mais fornecedores...' : 'Role a página para carregar mais 20 fornecedores.'}
            </p>
          )}
        </>
      )}

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditorModal}
        title={editingSupplierId ? 'Editar fornecedor' : 'Adicionar fornecedor'}
        panelClassName={`w-[min(760px,96vw)] lg:w-[min(1000px,94vw)] ${MODAL_BG}`}
      >
        <form
          className="space-y-8"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSaveSupplier();
          }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Tipo de contato">
              <input type="text" value="Fornecedor" readOnly className={readOnlyInputClassName} />
            </Field>
            <Field label="Status">
              <input
                type="text"
                value={formState.isActive ? 'Ativo' : 'Inativo'}
                readOnly
                className={readOnlyInputClassName}
              />
            </Field>
            <Field label="Origem do contato" className="sm:col-span-2" as="div">
              <SelectDropdown
                value={formState.contactSource}
                options={contactSourceDropdownOptions}
                placeholder="Selecione a origem"
                ariaLabel="Selecionar origem do contato"
                glass
                onChange={(value) => updateFormField('contactSource', value)}
              />
            </Field>
          </div>

          <section className={formSectionClassName}>
            <h4 className={sectionTitleClassName}>Dados da empresa</h4>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Razão social" className="sm:col-span-2">
                <input
                  type="text"
                  value={formState.companyName}
                  onChange={(event) => updateFormField('companyName', event.target.value)}
                  className={modalInputClassName}
                  placeholder="Nome jurídico da empresa"
                />
              </Field>
              <Field label="Nome fantasia">
                <input
                  type="text"
                  value={formState.tradeName}
                  onChange={(event) => updateFormField('tradeName', event.target.value)}
                  className={modalInputClassName}
                  placeholder="Nome comercial"
                />
              </Field>
              <Field label="CNPJ">
                <input
                  type="text"
                  value={formState.document}
                  onChange={(event) =>
                    updateFormField('document', formatCnpjBR(event.target.value))
                  }
                  className={modalInputClassName}
                  placeholder="00.000.000/0000-00"
                  inputMode="numeric"
                  maxLength={18}
                />
              </Field>
              <Field label="E-mail" className="sm:col-span-2">
                <input
                  type="email"
                  value={formState.email}
                  onChange={(event) => updateFormField('email', event.target.value)}
                  className={modalInputClassName}
                  placeholder="contato@empresa.com.br"
                />
              </Field>
            </div>
          </section>

          <section className={formSectionClassName}>
            <h4 className={sectionTitleClassName}>Contato</h4>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="Nome do contato">
                <input
                  type="text"
                  value={formState.contactName}
                  onChange={(event) => updateFormField('contactName', event.target.value)}
                  className={modalInputClassName}
                  placeholder="Pessoa responsável"
                />
              </Field>
              <Field label="Telefone com DDI e DDD">
                <input
                  type="text"
                  value={formState.phone}
                  onChange={(event) => updateFormField('phone', formatPhoneInput(event.target.value))}
                  inputMode="numeric"
                  autoComplete="tel"
                  maxLength={19}
                  className={modalInputClassName}
                  placeholder="+55 (00) 00000-0000"
                />
                <p className={fieldHintClassName} aria-live="polite">
                  {getPhoneInputFeedback(formState.phone) || 'DDI e DDD informados corretamente.'}
                </p>
              </Field>
            </div>
          </section>

          <section className={formSectionClassName}>
            <h4 className={sectionTitleClassName}>Endereço</h4>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
              <Field label="CEP" className="lg:col-span-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={formState.zipCode}
                    onChange={(event) => {
                      const formattedZipCode = formatZipCodeBR(event.target.value);
                      updateFormField('zipCode', formattedZipCode);
                      const digits = getZipCodeDigits(formattedZipCode);
                      setCepLookupPartial({
                        error: null,
                        resolvedCep:
                          digits.length === 8 && cepLookup.resolvedCep === digits
                            ? cepLookup.resolvedCep
                            : ''
                      });
                    }}
                    className={modalInputClassName}
                    inputMode="numeric"
                    maxLength={9}
                    placeholder="00000-000"
                  />
                  <Button
                    iconOnly
                    onClick={() => {
                      void lookupAddressByCep(formState.zipCode);
                    }}
                    disabled={cepLookup.loading || getZipCodeDigits(formState.zipCode).length !== 8}
                    aria-label="Consultar CEP do fornecedor"
                    title="Buscar endereço pelo CEP"
                  >
                    {cepLookup.loading ? <ButtonSpinner /> : <Search className="h-4 w-4" />}
                  </Button>
                </div>
                {cepLookup.loading && (
                  <p className="text-[12.5px] text-text-secondary">Buscando endereço pelo CEP...</p>
                )}
                {cepLookup.error && <p className="text-[12.5px] text-danger">{cepLookup.error}</p>}
              </Field>
              <Field label="Rua" className="lg:col-span-4">
                <input
                  type="text"
                  value={formState.street}
                  onChange={(event) => updateFormField('street', event.target.value)}
                  className={modalInputClassName}
                />
              </Field>
              <Field label="Número" className="lg:col-span-1">
                <input
                  type="text"
                  value={formState.number}
                  onChange={(event) => updateFormField('number', event.target.value)}
                  className={modalInputClassName}
                />
              </Field>
              <Field label="Complemento" className="lg:col-span-2">
                <input
                  type="text"
                  value={formState.complement}
                  onChange={(event) => updateFormField('complement', event.target.value)}
                  className={modalInputClassName}
                />
              </Field>
              <Field label="Bairro" className="lg:col-span-3">
                <input
                  type="text"
                  value={formState.neighborhood}
                  onChange={(event) => updateFormField('neighborhood', event.target.value)}
                  className={modalInputClassName}
                />
              </Field>
              <Field label="Cidade" className="lg:col-span-5">
                <input
                  type="text"
                  value={formState.city}
                  onChange={(event) => updateFormField('city', event.target.value)}
                  className={modalInputClassName}
                />
              </Field>
              <Field label="UF" className="lg:col-span-1">
                <input
                  type="text"
                  value={formState.state}
                  onChange={(event) => updateFormField('state', event.target.value.toUpperCase())}
                  maxLength={2}
                  className={modalInputClassName}
                  placeholder="SP"
                />
              </Field>
            </div>
          </section>

          <section className={formSectionClassName}>
            <h4 className={sectionTitleClassName}>Observações</h4>
            <Field label="Notas">
              <textarea
                value={formState.notes}
                onChange={(event) => updateFormField('notes', event.target.value)}
                className={textareaClassName}
                placeholder="Observações sobre este fornecedor"
              />
            </Field>
          </section>

          {(formState.createdAt || formState.updatedAt) && (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-text-muted">
              <span>Criado em {formatDateField(formState.createdAt)}</span>
              <span>Atualizado em {formatDateField(formState.updatedAt)}</span>
            </p>
          )}

          {formError && (
            <p
              className={clsx(
                'rounded-lg px-3 py-2 text-sm',
                formError.toLowerCase().includes('já existe') ||
                  formError.toLowerCase().includes('ja existe')
                  ? 'bg-ok/10 text-ok'
                  : 'bg-danger/10 text-danger'
              )}
            >
              {formError}
            </p>
          )}

          <div className={`flex flex-col-reverse gap-2 border-t ${GLASS_DIVIDER} pt-5 sm:flex-row sm:justify-end`}>
            <Button variant="ghost" onClick={closeEditorModal} className="w-full sm:w-auto">
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingSupplier} className="w-full sm:w-auto">
              {savingSupplier ? (
                <>
                  <ButtonSpinner />
                  Salvando...
                </>
              ) : (
                'Salvar fornecedor'
              )}
            </Button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(supplierToDelete)}
        onClose={() => {
          if (deletingSupplier) return;
          setSupplierToDelete(null);
          setDeleteSupplierError(null);
        }}
        title="Confirmar exclusão"
        panelClassName={`w-[min(520px,94vw)] ${MODAL_BG}`}
      >
        <p className="text-sm text-text-secondary">
          Tem certeza que deseja inativar o fornecedor{' '}
          <span className="font-medium text-text-primary">
            {supplierToDelete?.companyName || supplierToDelete?.name}
          </span>
          ?
        </p>

        {deleteSupplierError && (
          <p className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{deleteSupplierError}</p>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="ghost"
            onClick={() => {
              if (deletingSupplier) return;
              setSupplierToDelete(null);
              setDeleteSupplierError(null);
            }}
            disabled={deletingSupplier}
            className="w-full sm:w-auto"
          >
            Cancelar
          </Button>
          <Button
            variant="danger"
            onClick={handleDeleteSupplier}
            disabled={deletingSupplier}
            className="w-full bg-danger/10 hover:bg-danger/20 sm:w-auto"
          >
            {deletingSupplier ? (
              <>
                <ButtonSpinner />
                Excluindo...
              </>
            ) : (
              'Excluir fornecedor'
            )}
          </Button>
        </div>
      </ModalShell>
    </div>
  );
};

export default SuppliersPage;


