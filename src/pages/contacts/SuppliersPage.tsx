import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import DataTable from '@/components/ui/DataTable';
import ModalShell from '@/components/ui/ModalShell';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import RefreshButton from '@/components/ui/RefreshButton';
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

const modalLabelClassName =
  'text-[11px] font-semibold tracking-[0.08em] text-[#b8c3d2] uppercase';
const modalInputClassName =
  'w-full bg-[#0f1824] border border-[#2a3a4f] rounded-lg py-3 px-4 text-sm text-[#eef3f9] placeholder:text-[#8190a5] focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/70';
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fornecedores"
        description="Parceiros de abastecimento"
        action={
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-primary text-background font-semibold hover:bg-primary-dark transition inline-flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            Adicionar fornecedor
          </button>
        }
      />

      <SectionCard>
        {loading ? (
          <ListPageSkeleton loadingLabel="Carregando fornecedores..." />
        ) : loadingError ? (
          <p className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
            {loadingError}
          </p>
        ) : (
          <>
            <div className="mb-4 flex items-center gap-2">
              <div className="relative w-full md:max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Pesquisar fornecedor, fantasia, contato, telefone..."
                  className="w-full rounded-lg border border-[#2a3a4f] bg-[#0f1824] py-2.5 pl-10 pr-3 text-sm text-[#eef3f9] placeholder:text-[#8190a5] focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/70"
                />
              </div>
              <RefreshButton
                loading={refreshing}
                onClick={() => {
                  void refreshSuppliers();
                }}
                label="Atualizar fornecedores"
              />
            </div>

            <DataTable
              data={visibleSuppliers}
              loading={refreshing}
              stickyHeader
              fixedLayout
              maxBodyHeight="min(66dvh, 40rem)"
              minTableWidth="920px"
              scrollRegionLabel="Tabela de fornecedores"
              columns={[
                {
                  key: 'companyName',
                  header: 'Razão social',
                  width: '22%',
                  render: (row) => <span className="block truncate text-[1.03rem] font-semibold text-[#f2f7ff]">{row.companyName || row.name}</span>
                },
                {
                  key: 'tradeName',
                  header: 'Fantasia',
                  width: '14%',
                  render: (row) => <span className="block truncate text-[0.98rem] text-[#dde8f9]">{row.tradeName || '-'}</span>
                },
                {
                  key: 'contactName',
                  header: 'Contato',
                  width: '15%',
                  render: (row) => <span className="block truncate text-[0.98rem] text-[#dde8f9]">{row.contactName || row.contact}</span>
                },
                {
                  key: 'phone',
                  header: 'Telefone',
                  width: '16%',
                  render: (row) => <span className="whitespace-nowrap font-mono text-[0.98rem] text-[#dce8f8]">{formatPhoneBR(row.phone)}</span>
                },
                {
                  key: 'city',
                  header: 'Cidade',
                  width: '17%',
                  render: (row) => (
                    <span className="flex min-w-0 items-center gap-2 text-[0.98rem] text-[#e7effc]">
                      <span className="truncate">{row.city || '-'}</span>
                      <span className="inline-flex min-w-[44px] items-center justify-center rounded-full border border-primary/35 bg-primary/12 px-2 py-0.5 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#bfe1ff]">
                        {row.state || '-'}
                      </span>
                    </span>
                  )
                },
                {
                  key: 'isActive',
                  header: 'Status',
                  width: '92px',
                  render: (row) => (
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        row.isActive
                          ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200'
                          : 'border-rose-400/45 bg-rose-500/15 text-rose-200'
                      }`}
                    >
                      {row.isActive ? 'Ativo' : 'Inativo'}
                    </span>
                  )
                },
                {
                  key: 'actions',
                  header: 'Ações',
                  width: '136px',
                  align: 'right',
                  render: (row) => (
                    <div className="flex min-w-[88px] items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(row)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-primary/60 hover:bg-primary/12 hover:text-primary"
                        aria-label={`Editar ${row.companyName || row.name}`}
                        title="Editar fornecedor"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSupplierToDelete(row)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-rose-400/70 hover:bg-rose-500/10 hover:text-rose-300"
                        aria-label={`Excluir ${row.companyName || row.name}`}
                        title="Excluir fornecedor"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )
                }
              ]}
            />

            {!visibleSuppliers.length && (
              <p className="text-sm text-text-secondary mt-4">
                Nenhum fornecedor encontrado para a pesquisa.
              </p>
            )}

            {!!supplierList.length && (
              <div className="mt-4 flex flex-col gap-2">
                <p className="text-xs text-text-secondary">
                  Mostrando {visibleSuppliers.length} fornecedores. Total ativos: {totalCount}.
                  {searchQuery.trim() ? ` Correspondências: ${filteredCount}.` : ''}
                </p>
                {hasMoreVisibleSuppliers && !searchQuery.trim() && (
                  <p className="text-xs text-text-secondary">
                    Role a página para carregar mais 20 fornecedores.
                  </p>
                )}
                {loadingMore && (
                  <p className="text-xs text-primary">Carregando mais fornecedores...</p>
                )}
              </div>
            )}
          </>
        )}
      </SectionCard>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditorModal}
        title={editingSupplierId ? 'Editar fornecedor' : 'Adicionar fornecedor'}
        size="desktop-form"
      >
        <form
          className="space-y-6"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSaveSupplier();
          }}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="space-y-2">
              <label className={modalLabelClassName}>Tipo de contato</label>
              <input
                type="text"
                value="Fornecedor"
                readOnly
                className={`${modalInputClassName} opacity-85 cursor-default`}
              />
            </div>
            <div className="space-y-2">
              <label className={modalLabelClassName}>Status</label>
              <input
                type="text"
                value={formState.isActive ? 'Ativo' : 'Inativo'}
                readOnly
                className={`${modalInputClassName} opacity-85 cursor-default`}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <label className={modalLabelClassName}>Origem do contato</label>
              <select
                value={formState.contactSource}
                onChange={(event) => updateFormField('contactSource', event.target.value)}
                className={`${modalInputClassName} pharma-select pharma-select-native`}
              >
                {contactSourceOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-[#e7eef8]">Dados da empresa</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              <div className="space-y-2 xl:col-span-2">
                <label className={modalLabelClassName}>Razão social</label>
                <input
                  type="text"
                  value={formState.companyName}
                  onChange={(event) => updateFormField('companyName', event.target.value)}
                  className={modalInputClassName}
                  placeholder="Nome jurídico da empresa"
                />
              </div>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Nome fantasia</label>
                <input
                  type="text"
                  value={formState.tradeName}
                  onChange={(event) => updateFormField('tradeName', event.target.value)}
                  className={modalInputClassName}
                  placeholder="Nome comercial"
                />
              </div>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Documento</label>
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
              </div>
              <div className="space-y-2 xl:col-span-2">
                <label className={modalLabelClassName}>E-mail</label>
                <input
                  type="email"
                  value={formState.email}
                  onChange={(event) => updateFormField('email', event.target.value)}
                  className={modalInputClassName}
                  placeholder="contato@empresa.com.br"
                />
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-[#e7eef8]">Contato</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className={modalLabelClassName}>Nome do contato</label>
                <p className="invisible min-h-5 text-xs leading-5" aria-hidden="true">
                  Espaço reservado para orientação.
                </p>
                <input
                  type="text"
                  value={formState.contactName}
                  onChange={(event) => updateFormField('contactName', event.target.value)}
                  className={modalInputClassName}
                  placeholder="Pessoa responsável"
                />
              </div>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Telefone com DDI e DDD</label>
                <p className="min-h-5 text-xs leading-5 text-[#8fa5bb]" aria-live="polite">
                  {getPhoneInputFeedback(formState.phone) || 'DDI e DDD informados corretamente.'}
                </p>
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
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-[#e7eef8]">Endereço</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              <div className="space-y-2">
                <label className={modalLabelClassName}>CEP</label>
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
                  <button
                    type="button"
                    onClick={() => {
                      void lookupAddressByCep(formState.zipCode);
                    }}
                    disabled={cepLookup.loading || getZipCodeDigits(formState.zipCode).length !== 8}
                    className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-lg border border-[#47637f] text-[#d8e2ee] transition-colors hover:bg-white/5 hover:border-[#6f93b7] disabled:cursor-not-allowed disabled:opacity-50"
                    aria-label="Consultar CEP do fornecedor"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                </div>
                {cepLookup.loading && (
                  <p className="text-xs text-primary">Buscando endereço pelo CEP...</p>
                )}
                {cepLookup.error && (
                  <p className="text-xs text-rose-300">{cepLookup.error}</p>
                )}
              </div>
              <div className="space-y-2 xl:col-span-2">
                <label className={modalLabelClassName}>Rua</label>
                <input
                  type="text"
                  value={formState.street}
                  onChange={(event) => updateFormField('street', event.target.value)}
                  className={modalInputClassName}
                />
              </div>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Número</label>
                <input
                  type="text"
                  value={formState.number}
                  onChange={(event) => updateFormField('number', event.target.value)}
                  className={modalInputClassName}
                />
              </div>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Complemento</label>
                <input
                  type="text"
                  value={formState.complement}
                  onChange={(event) => updateFormField('complement', event.target.value)}
                  className={modalInputClassName}
                />
              </div>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Bairro</label>
                <input
                  type="text"
                  value={formState.neighborhood}
                  onChange={(event) => updateFormField('neighborhood', event.target.value)}
                  className={modalInputClassName}
                />
              </div>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Cidade</label>
                <input
                  type="text"
                  value={formState.city}
                  onChange={(event) => updateFormField('city', event.target.value)}
                  className={modalInputClassName}
                />
              </div>
              <div className="space-y-2">
                <label className={modalLabelClassName}>UF</label>
                <input
                  type="text"
                  value={formState.state}
                  onChange={(event) => updateFormField('state', event.target.value.toUpperCase())}
                  maxLength={2}
                  className={modalInputClassName}
                  placeholder="SP"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className={modalLabelClassName}>Notas</label>
            <textarea
              value={formState.notes}
              onChange={(event) => updateFormField('notes', event.target.value)}
              className={`${modalInputClassName} min-h-28 resize-y`}
              placeholder="Observações sobre este fornecedor"
            />
          </div>

          {(formState.createdAt || formState.updatedAt) && (
            <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-text-secondary">
              <p>Criado em: {formatDateField(formState.createdAt)}</p>
              <p>Atualizado em: {formatDateField(formState.updatedAt)}</p>
            </div>
          )}

          {formError && (
            <p
              className={`text-sm rounded-lg px-3 py-2 border ${
                formError.toLowerCase().includes('já existe') ||
                formError.toLowerCase().includes('ja existe')
                  ? 'text-emerald-200 bg-emerald-500/10 border-emerald-500/30'
                  : 'text-rose-300 bg-rose-500/10 border-rose-500/30'
              }`}
            >
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={closeEditorModal}
              className="px-4 py-2 rounded-lg border border-[#47637f] text-[#d8e2ee] hover:bg-white/5 hover:border-[#6f93b7] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingSupplier}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-background font-semibold hover:bg-primary-dark transition-colors disabled:cursor-not-allowed disabled:opacity-70"
            >
              {savingSupplier ? (
                <>
                  <ButtonSpinner className="text-background" />
                  Salvando...
                </>
              ) : (
                'Salvar'
              )}
            </button>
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
      >
        <p className="text-sm text-text-secondary">
          Tem certeza que deseja inativar o fornecedor{' '}
          <span className="text-white font-medium">
            {supplierToDelete?.companyName || supplierToDelete?.name}
          </span>
          ?
        </p>

        {deleteSupplierError && (
          <p className="mt-4 text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
            {deleteSupplierError}
          </p>
        )}

        <div className="flex items-center justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={() => {
              if (deletingSupplier) return;
              setSupplierToDelete(null);
              setDeleteSupplierError(null);
            }}
            disabled={deletingSupplier}
            className="px-4 py-2 rounded-lg border border-white/15 text-text-secondary hover:text-white hover:border-white/30 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDeleteSupplier}
            disabled={deletingSupplier}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500/90 text-white font-semibold hover:bg-rose-500 transition-colors disabled:cursor-not-allowed disabled:opacity-80"
          >
            {deletingSupplier ? (
              <>
                <ButtonSpinner />
                Excluindo...
              </>
            ) : (
              'Excluir fornecedor'
            )}
          </button>
        </div>
      </ModalShell>
    </div>
  );
};

export default SuppliersPage;


