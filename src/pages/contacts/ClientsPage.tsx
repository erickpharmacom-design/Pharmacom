import { ComponentProps, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, X } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import ModalShell from '@/components/ui/ModalShell';
import {
  CepAddressResult,
  getAddressByCep,
  getClientDetails,
  getClients,
  getSellers
} from '@/services/contacts.service';
import { Client, ClientDetails, Seller } from '@/types/domain';
import {
  formatPhoneBR,
  formatZipCodeBR,
  getZipCodeDigits,
  isValidPhoneBR
} from '@/utils/format';

type ClientStatus = Client['status'];
type StatusTone = NonNullable<ComponentProps<typeof StatusBadge>['tone']>;

interface ClientFormState {
  contactTypeName: string;
  sellerId: string;
  sellerName: string;
  fullName: string;
  cpf: string;
  birthDate: string;
  email: string;
  phone: string;
  contactSource: string;
  notes: string;
  mainStreet: string;
  mainNumber: string;
  mainNeighborhood: string;
  mainCity: string;
  mainState: string;
  mainZipCode: string;
  mainComplement: string;
  deliveryStreet: string;
  deliveryNumber: string;
  deliveryNeighborhood: string;
  deliveryCity: string;
  deliveryState: string;
  deliveryZipCode: string;
  deliveryComplement: string;
  status: ClientStatus;
  createdAt: string;
  updatedAt: string;
}

const statusTone: Record<ClientStatus, StatusTone> = {
  ativo: 'success',
  risky: 'warning',
  inativo: 'danger'
};

const statusLabel: Record<ClientStatus, string> = {
  ativo: 'Ativo',
  risky: 'Risco',
  inativo: 'Inativo'
};

const emptyFormState: ClientFormState = {
  contactTypeName: 'Cliente',
  sellerId: '',
  sellerName: '',
  fullName: '',
  cpf: '',
  birthDate: '',
  email: '',
  phone: '',
  contactSource: '',
  notes: '',
  mainStreet: '',
  mainNumber: '',
  mainNeighborhood: '',
  mainCity: '',
  mainState: '',
  mainZipCode: '',
  mainComplement: '',
  deliveryStreet: '',
  deliveryNumber: '',
  deliveryNeighborhood: '',
  deliveryCity: '',
  deliveryState: '',
  deliveryZipCode: '',
  deliveryComplement: '',
  status: 'ativo',
  createdAt: '',
  updatedAt: ''
};

const modalLabelClassName =
  'text-[11px] font-semibold tracking-[0.08em] text-[#b8c3d2] uppercase';
const modalInputClassName =
  'w-full bg-[#0f1824] border border-[#2a3a4f] rounded-lg py-3 px-4 text-sm text-[#eef3f9] placeholder:text-[#8190a5] focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/70';

const formatDateField = (value: string) => {
  if (!value) return '-';

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) return value;

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(parsedDate);
};

const mapDetailsToFormState = (details: ClientDetails): ClientFormState => ({
  contactTypeName: details.contactTypeName || 'Cliente',
  sellerId: details.sellerId,
  sellerName: details.sellerName,
  fullName: details.fullName,
  cpf: details.cpf,
  birthDate: details.birthDate,
  email: details.email,
  phone: formatPhoneBR(details.phone),
  contactSource: details.contactSource,
  notes: details.notes,
  mainStreet: details.mainStreet,
  mainNumber: details.mainNumber,
  mainNeighborhood: details.mainNeighborhood,
  mainCity: details.mainCity,
  mainState: details.mainState,
  mainZipCode: details.mainZipCode,
  mainComplement: details.mainComplement,
  deliveryStreet: details.deliveryStreet,
  deliveryNumber: details.deliveryNumber,
  deliveryNeighborhood: details.deliveryNeighborhood,
  deliveryCity: details.deliveryCity,
  deliveryState: details.deliveryState,
  deliveryZipCode: details.deliveryZipCode,
  deliveryComplement: details.deliveryComplement,
  status: details.isActive ? 'ativo' : 'inativo',
  createdAt: details.createdAt,
  updatedAt: details.updatedAt
});

const ensureSellerOption = (
  currentList: Seller[],
  sellerId: string,
  sellerName: string
) => {
  if (!sellerId || currentList.some((seller) => seller.id === sellerId)) {
    return currentList;
  }

  return [
    ...currentList,
    { id: sellerId, name: sellerName || `Vendedor ${sellerId}` }
  ];
};

type AddressSection = 'main' | 'delivery';

interface CepLookupState {
  mainLoading: boolean;
  deliveryLoading: boolean;
  mainError: string | null;
  deliveryError: string | null;
  mainResolvedCep: string;
  deliveryResolvedCep: string;
}

const emptyCepLookupState: CepLookupState = {
  mainLoading: false,
  deliveryLoading: false,
  mainError: null,
  deliveryError: null,
  mainResolvedCep: '',
  deliveryResolvedCep: ''
};

const ClientsPage = () => {
  const [clientList, setClientList] = useState<Client[]>([]);
  const [sellerList, setSellerList] = useState<Seller[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editorLoading, setEditorLoading] = useState(false);
  const [formState, setFormState] = useState<ClientFormState>(emptyFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [cepLookup, setCepLookup] = useState<CepLookupState>(emptyCepLookupState);

  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadingError(null);

    Promise.all([getClients({ page: currentPage }), getSellers()])
      .then(([clientsResult, sellersData]) => {
        if (!active) return;
        setClientList(clientsResult.items.map((client) => ({ ...client })));
        setCurrentPage(clientsResult.currentPage);
        setTotalPages(clientsResult.totalPages);
        setTotalCount(clientsResult.totalCount);
        setSellerList(
          clientsResult.items.reduce(
            (nextList, client) =>
              ensureSellerOption(
                nextList,
                client.sellerId,
                client.sellerName || ''
              ),
            sellersData.map((seller) => ({ ...seller }))
          )
        );
      })
      .catch((error: Error) => {
        if (!active) return;
        setLoadingError(error.message || 'Falha ao carregar clientes.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentPage]);

  const sellerOptions = useMemo(
    () =>
      ensureSellerOption(
        sellerList,
        formState.sellerId,
        formState.sellerName
      ),
    [formState.sellerId, formState.sellerName, sellerList]
  );

  const openCreateModal = () => {
    setEditingClientId(null);
    setFormError(null);
    setCepLookup(emptyCepLookupState);
    setFormState({
      ...emptyFormState,
      sellerId: sellerList[0]?.id || '',
      sellerName: sellerList[0]?.name || ''
    });
    setIsEditorOpen(true);
  };

  const openEditModal = async (client: Client) => {
    const fallbackFormState: ClientFormState = {
      ...emptyFormState,
      sellerId: client.sellerId,
      sellerName: client.sellerName || '',
      fullName: client.name,
      phone: formatPhoneBR(client.phone),
      mainCity: client.city.split('/')[0] || '',
      mainState: client.city.split('/')[1] || '',
      status: client.status
    };

    setEditingClientId(client.id);
    setFormError(null);
    setCepLookup(emptyCepLookupState);
    setFormState(fallbackFormState);
    setIsEditorOpen(true);
    setEditorLoading(true);

    const parsedId = Number(client.id);

    if (!Number.isFinite(parsedId)) {
      setEditorLoading(false);
      return;
    }

    try {
      const detailsResult = await getClientDetails(parsedId, currentPage);
      setCurrentPage(detailsResult.currentPage);
      setTotalPages(detailsResult.totalPages);
      setTotalCount(detailsResult.totalCount);
      setSellerList((current) =>
        ensureSellerOption(
          current,
          detailsResult.client.sellerId,
          detailsResult.client.sellerName
        )
      );
      setFormState(mapDetailsToFormState(detailsResult.client));
      setCepLookup((current) => ({
        ...current,
        mainResolvedCep: getZipCodeDigits(detailsResult.client.mainZipCode),
        deliveryResolvedCep: getZipCodeDigits(detailsResult.client.deliveryZipCode)
      }));
    } catch (error) {
      setFormState(fallbackFormState);
      setFormError(
        error instanceof Error
          ? error.message
          : 'Falha ao carregar detalhes do cliente.'
      );
    } finally {
      setEditorLoading(false);
    }
  };

  const closeEditorModal = () => {
    setIsEditorOpen(false);
    setEditingClientId(null);
    setEditorLoading(false);
    setFormError(null);
    setCepLookup(emptyCepLookupState);
  };

  const updateFormField = <K extends keyof ClientFormState>(
    key: K,
    value: ClientFormState[K]
  ) => {
    setFormState((current) => ({ ...current, [key]: value }));
  };

  const handleSellerChange = (sellerId: string) => {
    const selectedSeller = sellerOptions.find((seller) => seller.id === sellerId);
    setFormState((current) => ({
      ...current,
      sellerId,
      sellerName: selectedSeller?.name || current.sellerName
    }));
  };

  const setCepLookupPartial = (partial: Partial<CepLookupState>) => {
    setCepLookup((current) => ({ ...current, ...partial }));
  };

  const applyAddressFromCep = (
    section: AddressSection,
    address: CepAddressResult,
    cepDigits: string
  ) => {
    setFormState((current) => {
      if (section === 'main') {
        return {
          ...current,
          mainZipCode: formatZipCodeBR(address.zipCode || cepDigits),
          mainStreet: address.street || current.mainStreet,
          mainNeighborhood: address.neighborhood || current.mainNeighborhood,
          mainCity: address.city || current.mainCity,
          mainState: (address.state || current.mainState).toUpperCase(),
          mainComplement: current.mainComplement || address.complement
        };
      }

      return {
        ...current,
        deliveryZipCode: formatZipCodeBR(address.zipCode || cepDigits),
        deliveryStreet: address.street || current.deliveryStreet,
        deliveryNeighborhood: address.neighborhood || current.deliveryNeighborhood,
        deliveryCity: address.city || current.deliveryCity,
        deliveryState: (address.state || current.deliveryState).toUpperCase(),
        deliveryComplement: current.deliveryComplement || address.complement
      };
    });
  };

  const lookupAddressByCep = async (
    section: AddressSection,
    rawZipCode: string
  ) => {
    const cepDigits = getZipCodeDigits(rawZipCode);

    if (cepDigits.length !== 8) {
      setCepLookupPartial(
        section === 'main'
          ? { mainError: null, mainResolvedCep: '' }
          : { deliveryError: null, deliveryResolvedCep: '' }
      );
      return;
    }

    const alreadyResolved =
      section === 'main' ? cepLookup.mainResolvedCep : cepLookup.deliveryResolvedCep;

    if (alreadyResolved === cepDigits) {
      return;
    }

    setCepLookupPartial(
      section === 'main'
        ? { mainLoading: true, mainError: null }
        : { deliveryLoading: true, deliveryError: null }
    );

    try {
      const address = await getAddressByCep(cepDigits);
      applyAddressFromCep(section, address, cepDigits);
      setCepLookupPartial(
        section === 'main'
          ? { mainLoading: false, mainResolvedCep: cepDigits, mainError: null }
          : {
              deliveryLoading: false,
              deliveryResolvedCep: cepDigits,
              deliveryError: null
            }
      );
    } catch (error) {
      setCepLookupPartial(
        section === 'main'
          ? {
              mainLoading: false,
              mainError:
                error instanceof Error ? error.message : 'Falha ao buscar CEP.',
              mainResolvedCep: ''
            }
          : {
              deliveryLoading: false,
              deliveryError:
                error instanceof Error ? error.message : 'Falha ao buscar CEP.',
              deliveryResolvedCep: ''
            }
      );
    }
  };

  const handleZipCodeChange = (
    field: 'mainZipCode' | 'deliveryZipCode',
    section: AddressSection,
    value: string
  ) => {
    const formatted = formatZipCodeBR(value);
    updateFormField(field, formatted);

    const cepDigits = getZipCodeDigits(formatted);
    setCepLookupPartial(
      section === 'main'
        ? {
            mainError: null,
            mainResolvedCep:
              cepDigits.length === 8 && cepLookup.mainResolvedCep === cepDigits
                ? cepLookup.mainResolvedCep
                : ''
          }
        : {
            deliveryError: null,
            deliveryResolvedCep:
              cepDigits.length === 8 && cepLookup.deliveryResolvedCep === cepDigits
                ? cepLookup.deliveryResolvedCep
                : ''
          }
    );
  };

  const handleSaveClient = () => {
    const normalized: ClientFormState = {
      contactTypeName: formState.contactTypeName,
      sellerId: formState.sellerId,
      sellerName: formState.sellerName,
      fullName: formState.fullName.trim(),
      cpf: formState.cpf.trim(),
      birthDate: formState.birthDate,
      email: formState.email.trim(),
      phone: formatPhoneBR(formState.phone),
      contactSource: formState.contactSource.trim(),
      notes: formState.notes.trim(),
      mainStreet: formState.mainStreet.trim(),
      mainNumber: formState.mainNumber.trim(),
      mainNeighborhood: formState.mainNeighborhood.trim(),
      mainCity: formState.mainCity.trim(),
      mainState: formState.mainState.trim().toUpperCase(),
      mainZipCode: formState.mainZipCode.trim(),
      mainComplement: formState.mainComplement.trim(),
      deliveryStreet: formState.deliveryStreet.trim(),
      deliveryNumber: formState.deliveryNumber.trim(),
      deliveryNeighborhood: formState.deliveryNeighborhood.trim(),
      deliveryCity: formState.deliveryCity.trim(),
      deliveryState: formState.deliveryState.trim().toUpperCase(),
      deliveryZipCode: formState.deliveryZipCode.trim(),
      deliveryComplement: formState.deliveryComplement.trim(),
      status: formState.status,
      createdAt: formState.createdAt,
      updatedAt: formState.updatedAt
    };

    if (
      !normalized.fullName ||
      !normalized.phone ||
      !normalized.mainCity ||
      !normalized.mainState ||
      !normalized.sellerId
    ) {
      setFormError('Preencha nome, telefone, cidade, UF e vendedor para salvar.');
      return;
    }

    if (!isValidPhoneBR(normalized.phone)) {
      setFormError('Telefone invalido. Use padrao com DDD, ex: (11) 99999-9999.');
      return;
    }

    if (!/^[A-Z]{2}$/.test(normalized.mainState)) {
      setFormError('UF invalida. Use 2 letras, ex: SP.');
      return;
    }

    if (normalized.deliveryState && !/^[A-Z]{2}$/.test(normalized.deliveryState)) {
      setFormError('UF de entrega invalida. Use 2 letras, ex: SP.');
      return;
    }

    if (
      normalized.email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email)
    ) {
      setFormError('Email invalido.');
      return;
    }

    setFormError(
      editingClientId
        ? 'Edicao de clientes aguarda integracao do endpoint de atualizacao no backend.'
        : 'Cadastro de clientes aguarda integracao do endpoint de criacao no backend.'
    );
  };

  const handleDeleteClient = () => {
    if (!clientToDelete) return;

    setLoadingError('Exclusao de clientes aguarda integracao do endpoint de remocao no backend.');
    setClientToDelete(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description="Gestao de contatos comerciais"
        action={
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-primary text-background font-semibold hover:bg-primary-dark transition inline-flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            Adicionar cliente
          </button>
        }
      />

      <SectionCard>
        {loading ? (
          <p className="text-sm text-text-secondary">Carregando clientes...</p>
        ) : loadingError ? (
          <p className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
            {loadingError}
          </p>
        ) : (
          <>
            <DataTable
              data={clientList}
              columns={[
                { key: 'name', header: 'Cliente' },
                {
                  key: 'phone',
                  header: 'Telefone',
                  render: (row) => formatPhoneBR(row.phone)
                },
                {
                  key: 'city',
                  header: 'Cidade',
                  render: (row) => row.city.split('/')[0] || '-'
                },
                {
                  key: 'state',
                  header: 'UF',
                  align: 'center',
                  width: '90px',
                  render: (row) => row.city.split('/')[1] || '-'
                },
                {
                  key: 'sellerId',
                  header: 'Vendedor',
                  render: (row) => row.sellerName || '-'
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (row) => (
                    <StatusBadge
                      label={statusLabel[row.status]}
                      tone={statusTone[row.status]}
                    />
                  )
                },
                {
                  key: 'actions',
                  header: 'Acoes',
                  width: '120px',
                  align: 'center',
                  render: (row) => (
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void openEditModal(row);
                        }}
                        className="h-8 w-8 rounded-lg border border-white/10 hover:border-primary/60 text-text-secondary hover:text-primary transition-colors flex items-center justify-center"
                        aria-label={`Editar ${row.name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setClientToDelete(row)}
                        className="h-8 w-8 rounded-lg border border-white/10 hover:border-rose-400/60 text-text-secondary hover:text-rose-300 transition-colors flex items-center justify-center"
                        aria-label={`Excluir ${row.name}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )
                }
              ]}
            />

            {!clientList.length && (
              <p className="text-sm text-text-secondary mt-4">
                Nenhum cliente cadastrado.
              </p>
            )}

            {!!clientList.length && (
              <p className="mt-4 text-xs text-text-secondary">
                Pagina {currentPage} de {Math.max(totalPages, 1)}. Total de clientes: {totalCount}.
              </p>
            )}
          </>
        )}
      </SectionCard>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditorModal}
        title={editingClientId ? 'Editar cliente' : 'Adicionar cliente'}
        panelClassName="max-w-6xl"
      >
        {editorLoading ? (
          <p className="text-sm text-text-secondary">Carregando detalhes do cliente...</p>
        ) : (
          <form
            className="space-y-6"
            onSubmit={(event) => {
              event.preventDefault();
              handleSaveClient();
            }}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="space-y-2">
                <label className={modalLabelClassName}>Tipo de contato</label>
                <input
                  type="text"
                  value={formState.contactTypeName}
                  readOnly
                  className={`${modalInputClassName} opacity-85 cursor-default`}
                />
              </div>

              <div className="space-y-2">
                <label className={modalLabelClassName}>Vendedor</label>
                <select
                  value={formState.sellerId}
                  onChange={(event) => handleSellerChange(event.target.value)}
                  className={modalInputClassName}
                >
                  <option value="">Selecione</option>
                  {sellerOptions.map((seller) => (
                    <option key={seller.id} value={seller.id}>
                      {seller.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className={modalLabelClassName}>Status</label>
                <select
                  value={formState.status}
                  onChange={(event) => updateFormField('status', event.target.value as ClientStatus)}
                  className={modalInputClassName}
                >
                  {Object.entries(statusLabel).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className={modalLabelClassName}>Nascimento</label>
                <input
                  type="date"
                  value={formState.birthDate}
                  onChange={(event) => updateFormField('birthDate', event.target.value)}
                  className={modalInputClassName}
                />
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-[#e7eef8]">Dados pessoais</h4>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2 lg:col-span-2">
                  <label className={modalLabelClassName}>Nome completo</label>
                  <input
                    type="text"
                    value={formState.fullName}
                    onChange={(event) => updateFormField('fullName', event.target.value)}
                    className={modalInputClassName}
                    placeholder="Nome completo do cliente"
                  />
                </div>

                <div className="space-y-2">
                  <label className={modalLabelClassName}>CPF</label>
                  <input
                    type="text"
                    value={formState.cpf}
                    onChange={(event) => updateFormField('cpf', event.target.value)}
                    className={modalInputClassName}
                    inputMode="numeric"
                    placeholder="00000000000"
                  />
                </div>

                <div className="space-y-2">
                  <label className={modalLabelClassName}>Telefone</label>
                  <input
                    type="text"
                    value={formState.phone}
                    onChange={(event) => updateFormField('phone', formatPhoneBR(event.target.value))}
                    inputMode="numeric"
                    autoComplete="tel"
                    maxLength={19}
                    className={modalInputClassName}
                    placeholder="(11) 99999-9999"
                  />
                </div>

                <div className="space-y-2 lg:col-span-2">
                  <label className={modalLabelClassName}>Email</label>
                  <input
                    type="email"
                    value={formState.email}
                    onChange={(event) => updateFormField('email', event.target.value)}
                    className={modalInputClassName}
                    placeholder="cliente@exemplo.com"
                  />
                </div>

                <div className="space-y-2 lg:col-span-2">
                  <label className={modalLabelClassName}>Origem do contato</label>
                  <input
                    type="text"
                    value={formState.contactSource}
                    onChange={(event) => updateFormField('contactSource', event.target.value)}
                    className={modalInputClassName}
                    placeholder="Instagram, indicacao, site..."
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-[#e7eef8]">Endereco principal</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <label className={modalLabelClassName}>CEP</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={formState.mainZipCode}
                      onChange={(event) =>
                        handleZipCodeChange('mainZipCode', 'main', event.target.value)
                      }
                      className={modalInputClassName}
                      inputMode="numeric"
                      maxLength={9}
                      placeholder="00000-000"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void lookupAddressByCep('main', formState.mainZipCode);
                      }}
                      disabled={cepLookup.mainLoading || getZipCodeDigits(formState.mainZipCode).length !== 8}
                      className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-lg border border-[#47637f] text-[#d8e2ee] transition-colors hover:bg-white/5 hover:border-[#6f93b7] disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label="Consultar CEP principal"
                    >
                      <Search className="h-4 w-4" />
                    </button>
                  </div>
                  {cepLookup.mainLoading && (
                    <p className="text-xs text-primary">Buscando endereco pelo CEP...</p>
                  )}
                  {cepLookup.mainError && (
                    <p className="text-xs text-rose-300">{cepLookup.mainError}</p>
                  )}
                </div>
                <div className="space-y-2 xl:col-span-2">
                  <label className={modalLabelClassName}>Rua</label>
                  <input
                    type="text"
                    value={formState.mainStreet}
                    onChange={(event) => updateFormField('mainStreet', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2">
                  <label className={modalLabelClassName}>Numero</label>
                  <input
                    type="text"
                    value={formState.mainNumber}
                    onChange={(event) => updateFormField('mainNumber', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2">
                  <label className={modalLabelClassName}>Complemento</label>
                  <input
                    type="text"
                    value={formState.mainComplement}
                    onChange={(event) => updateFormField('mainComplement', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2 xl:col-span-2">
                  <label className={modalLabelClassName}>Bairro</label>
                  <input
                    type="text"
                    value={formState.mainNeighborhood}
                    onChange={(event) => updateFormField('mainNeighborhood', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2">
                  <label className={modalLabelClassName}>Cidade</label>
                  <input
                    type="text"
                    value={formState.mainCity}
                    onChange={(event) => updateFormField('mainCity', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2">
                  <label className={modalLabelClassName}>UF</label>
                  <input
                    type="text"
                    value={formState.mainState}
                    onChange={(event) => updateFormField('mainState', event.target.value.toUpperCase())}
                    maxLength={2}
                    className={modalInputClassName}
                    placeholder="SP"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-[#e7eef8]">Endereco de entrega</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <label className={modalLabelClassName}>CEP</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={formState.deliveryZipCode}
                      onChange={(event) =>
                        handleZipCodeChange('deliveryZipCode', 'delivery', event.target.value)
                      }
                      className={modalInputClassName}
                      inputMode="numeric"
                      maxLength={9}
                      placeholder="00000-000"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void lookupAddressByCep('delivery', formState.deliveryZipCode);
                      }}
                      disabled={
                        cepLookup.deliveryLoading ||
                        getZipCodeDigits(formState.deliveryZipCode).length !== 8
                      }
                      className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-lg border border-[#47637f] text-[#d8e2ee] transition-colors hover:bg-white/5 hover:border-[#6f93b7] disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label="Consultar CEP de entrega"
                    >
                      <Search className="h-4 w-4" />
                    </button>
                  </div>
                  {cepLookup.deliveryLoading && (
                    <p className="text-xs text-primary">Buscando endereco pelo CEP...</p>
                  )}
                  {cepLookup.deliveryError && (
                    <p className="text-xs text-rose-300">{cepLookup.deliveryError}</p>
                  )}
                </div>
                <div className="space-y-2 xl:col-span-2">
                  <label className={modalLabelClassName}>Rua</label>
                  <input
                    type="text"
                    value={formState.deliveryStreet}
                    onChange={(event) => updateFormField('deliveryStreet', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2">
                  <label className={modalLabelClassName}>Numero</label>
                  <input
                    type="text"
                    value={formState.deliveryNumber}
                    onChange={(event) => updateFormField('deliveryNumber', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2">
                  <label className={modalLabelClassName}>Complemento</label>
                  <input
                    type="text"
                    value={formState.deliveryComplement}
                    onChange={(event) => updateFormField('deliveryComplement', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2 xl:col-span-2">
                  <label className={modalLabelClassName}>Bairro</label>
                  <input
                    type="text"
                    value={formState.deliveryNeighborhood}
                    onChange={(event) => updateFormField('deliveryNeighborhood', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2">
                  <label className={modalLabelClassName}>Cidade</label>
                  <input
                    type="text"
                    value={formState.deliveryCity}
                    onChange={(event) => updateFormField('deliveryCity', event.target.value)}
                    className={modalInputClassName}
                  />
                </div>
                <div className="space-y-2">
                  <label className={modalLabelClassName}>UF</label>
                  <input
                    type="text"
                    value={formState.deliveryState}
                    onChange={(event) => updateFormField('deliveryState', event.target.value.toUpperCase())}
                    maxLength={2}
                    className={modalInputClassName}
                    placeholder="SP"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-[#e7eef8]">Observacoes</h4>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Notas</label>
                <textarea
                  value={formState.notes}
                  onChange={(event) => updateFormField('notes', event.target.value)}
                  className={`${modalInputClassName} min-h-28 resize-y`}
                  placeholder="Observacoes comerciais e operacionais"
                />
              </div>
            </div>

            {(formState.createdAt || formState.updatedAt) && (
              <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-text-secondary">
                <p>Criado em: {formatDateField(formState.createdAt)}</p>
                <p>Atualizado em: {formatDateField(formState.updatedAt)}</p>
              </div>
            )}

            {formError && (
              <p className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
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
                className="px-4 py-2 rounded-lg bg-primary text-background font-semibold hover:bg-primary-dark transition-colors"
              >
                Salvar
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      <ModalShell
        open={Boolean(clientToDelete)}
        onClose={() => setClientToDelete(null)}
        title="Confirmar exclusao"
      >
        <p className="text-sm text-text-secondary">
          Tem certeza que deseja excluir o cliente{' '}
          <span className="text-white font-medium">{clientToDelete?.name}</span>?
          Essa acao nao pode ser desfeita.
        </p>

        <div className="flex items-center justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={() => setClientToDelete(null)}
            className="px-4 py-2 rounded-lg border border-white/15 text-text-secondary hover:text-white hover:border-white/30 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDeleteClient}
            className="px-4 py-2 rounded-lg bg-rose-500/90 text-white font-semibold hover:bg-rose-500 transition-colors"
          >
            Excluir cliente
          </button>
        </div>
      </ModalShell>
    </div>
  );
};

export default ClientsPage;
