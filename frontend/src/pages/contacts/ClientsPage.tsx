import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, MoreHorizontal, Pencil, Plus, Search, Trash2, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { GLASS_CARD, GLASS_CARD_INTERACTIVE, GLASS_DIVIDER, GLASS_INPUT, GLASS_POPOVER, MODAL_BG } from '@/styles/glass';
import PageHeader from '@/components/ui/PageHeader';
import SearchInput from '@/components/ui/SearchInput';
import RefreshButton from '@/components/ui/RefreshButton';
import Button from '@/components/ui/Button';
import ModalShell from '@/components/ui/ModalShell';
import ClientSegmentStrip from '@/pages/crm/ClientSegmentStrip';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import PhoneNumberField, {
  DEFAULT_PHONE_COUNTRY,
  formatPhoneDisplay,
  getPhoneFieldFeedback,
  phoneDigitsToFieldValue,
  phoneFieldValueToDigits,
  type PhoneFieldValue
} from '@/components/ui/PhoneNumberField';
import {
  CepAddressResult,
  createOrUpdateClient,
  findClientByDocument,
  getAddressByCep,
  getClientDetails,
  getClients,
  getSellers,
  inactivateClient
} from '@/services/contacts.service';
import { Client, ClientDetails, Seller } from '@/types/domain';
import {
  dateInputBRToIso,
  formatCpfBR,
  formatDateInputBR,
  formatZipCodeBR,
  getZipCodeDigits,
  isValidCpfBR,
  isValidDateInputBR,
  isValidZipCodeBR,
  isoToDateInputBR
} from '@/utils/format';

interface ClientFormState {
  contactTypeName: string;
  sellerId: string;
  sellerName: string;
  fullName: string;
  cpf: string;
  birthDate: string;
  email: string;
  phone: PhoneFieldValue;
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
  createdAt: string;
  updatedAt: string;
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

const emptyFormState: ClientFormState = {
  contactTypeName: 'Cliente',
  sellerId: '',
  sellerName: '',
  fullName: '',
  cpf: '',
  birthDate: '',
  email: '',
  phone: { country: DEFAULT_PHONE_COUNTRY, nationalNumber: '' },
  contactSource: defaultContactSource,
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
  createdAt: '',
  updatedAt: ''
};

// Campos do formulário no padrão vidro (o mesmo de Parceiros); rótulos em frase normal.
const modalLabelClassName = 'text-[13px] text-text-secondary';
const modalInputClassName = `h-11 w-full min-w-0 px-3.5 text-sm text-text-primary placeholder:text-text-muted ${GLASS_INPUT}`;
const readOnlyInputClassName =
  'h-11 w-full min-w-0 cursor-default rounded-xl border border-white/[0.04] bg-white/[0.015] px-3.5 text-sm text-text-secondary focus:outline-none';
const textareaClassName = `min-h-28 w-full min-w-0 resize-y px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-muted ${GLASS_INPUT}`;
const fieldHintClassName = 'text-[12.5px] text-text-muted';
const sectionTitleClassName = 'text-[15px] font-semibold text-text-primary';
const formSectionClassName = `space-y-4 border-t ${GLASS_DIVIDER} pt-6`;
const loadingSkeletonClassName = 'animate-pulse rounded bg-white/[0.06]';

// Desktop: colunas alinhadas sob um cabeçalho discreto. Celular: nome como título e detalhes abaixo.
const CLIENT_GRID =
  'md:grid md:grid-cols-[minmax(0,1fr)_11rem_minmax(0,11rem)_minmax(0,9rem)_2.25rem] md:items-center md:gap-6';

const addressFieldKeys = {
  main: {
    zipCode: 'mainZipCode',
    city: 'mainCity',
    state: 'mainState',
    street: 'mainStreet',
    neighborhood: 'mainNeighborhood',
    number: 'mainNumber',
    complement: 'mainComplement'
  },
  delivery: {
    zipCode: 'deliveryZipCode',
    city: 'deliveryCity',
    state: 'deliveryState',
    street: 'deliveryStreet',
    neighborhood: 'deliveryNeighborhood',
    number: 'deliveryNumber',
    complement: 'deliveryComplement'
  }
} as const;

const formatDateField = (value: string) => {
  if (!value) return '-';

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) return value;

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(parsedDate);
};

interface FieldProps {
  label: string;
  children: ReactNode;
  className?: string;
  /** "div" quando o controle é um componente com botão próprio (dropdown, telefone). */
  as?: 'label' | 'div';
}

const Field = ({ label, children, className, as: Tag = 'label' }: FieldProps) => (
  <Tag className={clsx('flex min-w-0 flex-col gap-1.5', className)}>
    <span className={modalLabelClassName}>{label}</span>
    {children}
  </Tag>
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

const ClientsListSkeleton = () => (
  <div className="space-y-3" aria-busy="true" aria-label="Carregando clientes...">
    <div className="flex items-center gap-2">
      <div className="h-10 w-full animate-pulse rounded-lg bg-white/[0.045] sm:w-[22rem]" />
      <div className="h-10 w-10 shrink-0 animate-pulse rounded-lg bg-white/[0.03]" />
    </div>
    <div className={`${loadingSkeletonClassName} h-3.5 w-48`} />
    <div className="space-y-2 pt-3">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className={`flex items-center gap-3 px-4 py-4 ${GLASS_CARD}`}>
          <span className="flex flex-1 flex-col gap-2">
            <span className={`${loadingSkeletonClassName} h-3.5 w-1/2 md:w-1/4`} />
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

const SkeletonField = ({ className = '' }: { className?: string }) => (
  <div className={clsx('flex flex-col gap-2', className)}>
    <div className={`${loadingSkeletonClassName} h-3 w-24`} />
    <div className="h-10 w-full animate-pulse rounded-lg bg-white/[0.045]" />
  </div>
);

const ClientEditorSkeleton = () => (
  <div className="space-y-8" aria-busy="true">
    <p className="flex items-center gap-2 text-sm text-text-secondary">
      <ButtonSpinner className="text-primary" />
      Carregando dados do cliente...
    </p>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <SkeletonField />
      <SkeletonField />
      <SkeletonField />
    </div>
    {['Dados pessoais', 'Endereço principal', 'Endereço de entrega'].map((section) => (
      <div key={section} className={`space-y-4 border-t ${GLASS_DIVIDER} pt-6`}>
        <div className={`${loadingSkeletonClassName} h-4 w-36`} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SkeletonField className="sm:col-span-2 lg:col-span-3" />
          <SkeletonField />
          <SkeletonField />
          <SkeletonField />
        </div>
      </div>
    ))}
  </div>
);

const mapDetailsToFormState = (details: ClientDetails): ClientFormState => ({
  contactTypeName: details.contactTypeName || 'Cliente',
  sellerId: details.sellerId,
  sellerName: details.sellerName,
  fullName: details.fullName,
  cpf: details.cpf,
  birthDate: isoToDateInputBR(details.birthDate),
  email: details.email,
  phone: phoneDigitsToFieldValue(details.phone),
  contactSource: normalizeContactSource(details.contactSource),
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
  createdAt: details.createdAt,
  updatedAt: details.updatedAt
});

const isSelectableClientSeller = (seller: Seller) => {
  const id = seller.id.trim().toLocaleLowerCase('pt-BR');
  const name = seller.name.trim().toLocaleLowerCase('pt-BR');

  return (
    Boolean(id && name) &&
    id !== 'null' &&
    id !== 'undefined' &&
    name !== 'null' &&
    name !== 'undefined' &&
    name !== 'vendedor null' &&
    !name.includes('thalyson')
  );
};

const ensureSellerOption = (
  currentList: Seller[],
  sellerId: string,
  sellerName: string
) => {
  const seller = { id: sellerId, name: sellerName.trim() };

  if (
    !isSelectableClientSeller(seller) ||
    currentList.some((currentSeller) => currentSeller.id === sellerId)
  ) {
    return currentList;
  }

  return [
    ...currentList,
    seller
  ];
};

const parseSellerId = (sellerId: string) => {
  const parsed = Number(sellerId);
  return Number.isFinite(parsed) ? parsed : null;
};

const pickDefaultSeller = (sellerList: Seller[]) => {
  const availableSellers = sellerList.filter(isSelectableClientSeller);
  if (!availableSellers.length) return null;
  return availableSellers.find((seller) => parseSellerId(seller.id) != null) || availableSellers[0];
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

const normalizeForSearch = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const digitsOnly = (value: string) => value.replace(/\D/g, '');

const getMatchScore = (client: Client, rawSearch: string) => {
  const search = normalizeForSearch(rawSearch);
  if (!search) return 1;

  const fields = [client.name, client.phone, client.city, client.sellerName || ''].map(
    normalizeForSearch
  );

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

const CLIENTS_PAGE_SIZE = 20;

const ClientsPage = () => {
  const [clientList, setClientList] = useState<Client[]>([]);
  const [sellerList, setSellerList] = useState<Seller[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editorLoading, setEditorLoading] = useState(false);
  const [savingClient, setSavingClient] = useState(false);
  const [formState, setFormState] = useState<ClientFormState>(emptyFormState);
  const [formError, setFormErrorState] = useState<string | null>(null);
  const [cepLookup, setCepLookup] = useState<CepLookupState>(emptyCepLookupState);

  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);
  const [deletingClient, setDeletingClient] = useState(false);
  const [deleteClientError, setDeleteClientError] = useState<string | null>(null);
  const hasMoreClients = currentPage < Math.max(totalPages, 1);

  const pendingEditTokenRef = useRef<symbol | null>(null);
  const loadingMoreRef = useRef(false);

  const setFormError = useCallback((message: string | null) => {
    setFormErrorState(message);
    if (message) {
      toast.error('Não foi possível concluir', { description: message });
    }
  }, []);

  const refreshClients = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setLoadingError(null);

    try {
      const [clientsResult, sellersData] = await Promise.all([
        getClients({ page: 1, perPage: CLIENTS_PAGE_SIZE }),
        getSellers()
      ]);
      setClientList(clientsResult.items.map((client) => ({ ...client })));
      setCurrentPage(clientsResult.currentPage);
      setTotalPages(clientsResult.totalPages);
      setTotalCount(clientsResult.totalCount);
      setSellerList(
        clientsResult.items.reduce(
          (nextList, client) =>
            ensureSellerOption(nextList, client.sellerId, client.sellerName || ''),
          sellersData.filter(isSelectableClientSeller).map((seller) => ({ ...seller }))
        )
      );
      toast.success('Clientes atualizados', {
        description: 'Os dados desta página foram atualizados com sucesso.'
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao atualizar clientes.';
      setLoadingError(message);
      toast.error('Não foi possível atualizar', { description: message });
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);

  const appendUniqueClients = (current: Client[], incoming: Client[]) => {
    if (!incoming.length) return current;
    const seen = new Set(current.map((item) => item.id));
    const merged = [...current];

    for (const item of incoming) {
      if (seen.has(item.id)) continue;
      merged.push(item);
      seen.add(item.id);
    }

    return merged;
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadingError(null);

    Promise.all([getClients({ page: 1, perPage: CLIENTS_PAGE_SIZE }), getSellers()])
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
            sellersData.filter(isSelectableClientSeller).map((seller) => ({ ...seller }))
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
  }, []);

  const loadMoreClients = useCallback(async () => {
    if (loading || loadingMoreRef.current || !hasMoreClients) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const nextPage = currentPage + 1;
      const clientsResult = await getClients({ page: nextPage, perPage: CLIENTS_PAGE_SIZE });
      setClientList((current) =>
        appendUniqueClients(current, clientsResult.items.map((client) => ({ ...client })))
      );
      setCurrentPage(clientsResult.currentPage);
      setTotalPages(clientsResult.totalPages);
      setTotalCount(clientsResult.totalCount);
      setSellerList((current) =>
        clientsResult.items.reduce(
          (nextList, client) => ensureSellerOption(nextList, client.sellerId, client.sellerName || ''),
          current
        )
      );
    } catch (error) {
      setLoadingError(error instanceof Error ? error.message : 'Falha ao carregar mais clientes.');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [currentPage, hasMoreClients, loading]);

  // A busca é local: ao digitar, carrega a base inteira (a função devolve no máximo 50 por página),
  // senão quem ainda não apareceu na rolagem nunca é encontrado.
  const searchActive = Boolean(searchQuery.trim());
  useEffect(() => {
    if (!searchActive || loading || loadingMoreRef.current || !hasMoreClients) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const pageSize = 50;
    const pages = Math.max(1, Math.ceil(totalCount / pageSize));
    Promise.all(Array.from({ length: pages }, (_, index) => getClients({ page: index + 1, perPage: pageSize })))
      .then((results) => {
        const everyone = results.flatMap((result) => result.items.map((client) => ({ ...client })));
        setClientList((current) => appendUniqueClients(everyone, current));
        setCurrentPage(totalPages);
        setSellerList((current) =>
          everyone.reduce(
            (nextList, client) => ensureSellerOption(nextList, client.sellerId, client.sellerName || ''),
            current
          )
        );
      })
      .catch((error: unknown) => {
        setLoadingError(error instanceof Error ? error.message : 'Falha ao carregar os clientes para a busca.');
      })
      .finally(() => {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
  }, [hasMoreClients, loading, searchActive, totalCount, totalPages]);

  useEffect(() => {
    const handleScroll = () => {
      if (loading || loadingMore || !hasMoreClients) return;
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 280;

      if (nearBottom) {
        void loadMoreClients();
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [hasMoreClients, loadMoreClients, loading, loadingMore]);

  const sellerOptions = useMemo(
    () =>
      ensureSellerOption(
        sellerList,
        formState.sellerId,
        formState.sellerName
      )
        .filter(isSelectableClientSeller)
        .sort((first, second) => first.name.localeCompare(second.name, 'pt-BR')),
    [formState.sellerId, formState.sellerName, sellerList]
  );

  const sellerDropdownOptions = useMemo<SelectDropdownOption[]>(
    () => sellerOptions.map((seller) => ({
      value: seller.id,
      label: seller.name,
      badge: seller.name.trim().charAt(0) || 'V'
    })),
    [sellerOptions]
  );

  const activeClientCount = useMemo(
    () => clientList.filter((client) => client.isActive).length,
    [clientList]
  );

  const resolvedTotalCount = useMemo(
    () => Math.max(totalCount, activeClientCount, 0),
    [activeClientCount, totalCount]
  );

  const filteredClients = useMemo(() => {
    const activeClients = clientList.filter((client) => client.isActive);
    const term = searchQuery.trim();
    if (!term) return activeClients;

    return activeClients
      .map((client) => ({ client, score: getMatchScore(client, term) }))
      .filter((entry) => entry.score > 0)
      .sort(
        (a, b) => b.score - a.score || a.client.name.localeCompare(b.client.name, 'pt-BR')
      )
      .map((entry) => entry.client);
  }, [clientList, searchQuery]);

  const visibleClients = filteredClients;

  const openCreateModal = () => {
    const defaultSeller = pickDefaultSeller(sellerList);
    setEditingClientId(null);
    setFormError(null);
    setCepLookup(emptyCepLookupState);
    setFormState({
      ...emptyFormState,
      sellerId: defaultSeller?.id || '',
      sellerName: defaultSeller?.name || ''
    });
    setIsEditorOpen(true);
  };

  const openEditModal = async (client: Client) => {
    const editToken = Symbol();
    pendingEditTokenRef.current = editToken;

    const fallbackFormState: ClientFormState = {
      ...emptyFormState,
      sellerId: client.sellerId,
      sellerName: client.sellerName || '',
      fullName: client.name,
      phone: phoneDigitsToFieldValue(client.phone),
      mainCity: client.city.split('/')[0] || '',
      mainState: client.city.split('/')[1] || ''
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
      const detailsResult = await getClientDetails(parsedId, 1, CLIENTS_PAGE_SIZE);
      if (pendingEditTokenRef.current !== editToken) return;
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
      if (pendingEditTokenRef.current !== editToken) return;
      setFormState(fallbackFormState);
      setFormError(
        error instanceof Error
          ? error.message
          : 'Falha ao carregar detalhes do cliente.'
      );
    } finally {
      if (pendingEditTokenRef.current === editToken) setEditorLoading(false);
    }
  };

  const closeEditorModal = () => {
    pendingEditTokenRef.current = null;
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

  const copyMainAddressToDelivery = () => {
    setFormState((current) => ({
      ...current,
      deliveryZipCode: current.mainZipCode,
      deliveryStreet: current.mainStreet,
      deliveryNumber: current.mainNumber,
      deliveryNeighborhood: current.mainNeighborhood,
      deliveryCity: current.mainCity,
      deliveryState: current.mainState,
      deliveryComplement: current.mainComplement
    }));

    setCepLookupPartial({
      deliveryError: null,
      deliveryResolvedCep: getZipCodeDigits(formState.mainZipCode)
    });
  };

  const handleSaveClient = async () => {
    const phoneDigits = phoneFieldValueToDigits(formState.phone);
    const normalized = {
      contactTypeName: formState.contactTypeName,
      sellerId: formState.sellerId,
      sellerName: formState.sellerName,
      fullName: formState.fullName.trim(),
      cpf: formState.cpf.trim(),
      birthDate: formState.birthDate ? dateInputBRToIso(formState.birthDate) : '',
      email: formState.email.trim(),
      phone: phoneDigits ?? '',
      contactSource: normalizeContactSource(formState.contactSource.trim()),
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
      createdAt: formState.createdAt,
      updatedAt: formState.updatedAt
    };

    if (
      !normalized.fullName ||
      !normalized.mainCity ||
      !normalized.mainState ||
      !normalized.sellerId
    ) {
      setFormError('Preencha nome, cidade, UF e vendedor para salvar.');
      return;
    }

    if (!normalized.phone) {
      setFormError('Telefone inválido. Verifique o país e o número informados.');
      return;
    }

    if (normalized.cpf && !isValidCpfBR(normalized.cpf)) {
      setFormError('CPF inválido. Verifique os dígitos informados.');
      return;
    }

    if (!/^[A-Z]{2}$/.test(normalized.mainState)) {
      setFormError('UF inválida. Use 2 letras, ex: SP.');
      return;
    }

    if (normalized.deliveryState && !/^[A-Z]{2}$/.test(normalized.deliveryState)) {
      setFormError('UF de entrega inválida. Use 2 letras, ex: SP.');
      return;
    }

    if (
      normalized.email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email)
    ) {
      setFormError('E-mail inválido.');
      return;
    }

    if (formState.birthDate && !isValidDateInputBR(formState.birthDate)) {
      setFormError('Data de nascimento inválida. Use o formato dd/mm/aaaa.');
      return;
    }

    if (normalized.mainZipCode && !isValidZipCodeBR(normalized.mainZipCode)) {
      setFormError('CEP principal inválido. Use 8 dígitos no formato 00000-000.');
      return;
    }

    if (normalized.deliveryZipCode && !isValidZipCodeBR(normalized.deliveryZipCode)) {
      setFormError('CEP de entrega inválido. Use 8 dígitos no formato 00000-000.');
      return;
    }

    if (editingClientId && !normalized.cpf) {
      setFormError('CPF é obrigatório para atualizar cliente.');
      return;
    }

    const parsedSellerId = parseSellerId(normalized.sellerId);
    if (parsedSellerId == null) {
      setFormError('Vendedor inválido para criação do cliente.');
      return;
    }

    setFormError(null);
    setSavingClient(true);

    if (!editingClientId && normalized.cpf) {
      const normalizedCpf = digitsOnly(normalized.cpf).slice(0, 11);
      if (normalizedCpf) {
        let duplicateClient = null as Client | null;
        try {
          duplicateClient = await findClientByDocument(normalized.cpf);
        } catch {
          duplicateClient =
            clientList.find(
              (client) => digitsOnly(client.cpf || '').slice(0, 11) === normalizedCpf
            ) || null;
        }

        if (duplicateClient) {
          setFormError(`O cliente com CPF ${formatCpfBR(normalized.cpf)} já existe na base.`);
          setSavingClient(false);
          return;
        }
      }
    }

    try {
      const requestPayload = {
        contactTypeId: 1,
        sellerId: parsedSellerId,
        fullName: normalized.fullName,
        cpf: normalized.cpf,
        birthDate: normalized.birthDate || null,
        email: normalized.email,
        phone: normalized.phone,
        contactSource: normalized.contactSource,
        notes: normalized.notes,
        mainStreet: normalized.mainStreet,
        mainNumber: normalized.mainNumber,
        mainNeighborhood: normalized.mainNeighborhood,
        mainCity: normalized.mainCity,
        mainState: normalized.mainState,
        mainZipCode: normalized.mainZipCode,
        mainComplement: normalized.mainComplement,
        deliveryStreet: normalized.deliveryStreet,
        deliveryNumber: normalized.deliveryNumber,
        deliveryNeighborhood: normalized.deliveryNeighborhood,
        deliveryCity: normalized.deliveryCity,
        deliveryState: normalized.deliveryState,
        deliveryZipCode: normalized.deliveryZipCode,
        deliveryComplement: normalized.deliveryComplement,
        isActive: true
      };

      await createOrUpdateClient(requestPayload);

      const [clientsResult, sellersData] = await Promise.all([
        getClients({ page: 1, perPage: CLIENTS_PAGE_SIZE }),
        getSellers()
      ]);

      setClientList(clientsResult.items.map((client) => ({ ...client })));
      setCurrentPage(clientsResult.currentPage);
      setTotalPages(clientsResult.totalPages);
      setTotalCount(clientsResult.totalCount);
      setSellerList(
        clientsResult.items.reduce(
          (nextList, client) =>
            ensureSellerOption(nextList, client.sellerId, client.sellerName || ''),
          sellersData.map((seller) => ({ ...seller }))
        )
      );

      toast.success(editingClientId ? 'Cliente atualizado' : 'Cliente cadastrado', {
        description: editingClientId
          ? 'As informações do cliente foram atualizadas com sucesso.'
          : 'O cliente foi cadastrado com sucesso.'
      });
      closeEditorModal();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : editingClientId
            ? 'Falha ao atualizar cliente.'
            : 'Falha ao criar cliente.'
      );
    } finally {
      setSavingClient(false);
    }
  };

  const handleDeleteClient = () => {
    if (!clientToDelete || deletingClient) return;

    const parsedId = Number(clientToDelete.id);
    if (!Number.isFinite(parsedId)) {
      setDeleteClientError('ID de cliente inválido para inativação.');
      return;
    }

    setDeleteClientError(null);
    setDeletingClient(true);

    void (async () => {
      try {
        await inactivateClient(parsedId);
        setClientToDelete(null);
        const [clientsResult, sellersData] = await Promise.all([
          getClients({ page: 1, perPage: CLIENTS_PAGE_SIZE }),
          getSellers()
        ]);
        setClientList(clientsResult.items.map((client) => ({ ...client })));
        setCurrentPage(clientsResult.currentPage);
        setTotalPages(clientsResult.totalPages);
        setTotalCount(clientsResult.totalCount);
        setSellerList(
          clientsResult.items.reduce(
            (nextList, client) =>
              ensureSellerOption(nextList, client.sellerId, client.sellerName || ''),
            sellersData.map((seller) => ({ ...seller }))
          )
        );
      } catch (error) {
        setDeleteClientError(
          error instanceof Error ? error.message : 'Falha ao excluir cliente.'
        );
      } finally {
        setDeletingClient(false);
      }
    })();
  };

  const cpfDigits = formState.cpf.replace(/\D/g, '');
  const cpfValidationMessage =
    cpfDigits.length === 11 && !isValidCpfBR(formState.cpf)
      ? 'CPF inválido. Verifique os dígitos informados.'
      : null;

  const renderAddressFields = (section: AddressSection) => {
    const keys = addressFieldKeys[section];
    const cepLoading = section === 'main' ? cepLookup.mainLoading : cepLookup.deliveryLoading;
    const cepError = section === 'main' ? cepLookup.mainError : cepLookup.deliveryError;

    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <Field label="CEP" className="lg:col-span-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={formState[keys.zipCode]}
              onChange={(event) => handleZipCodeChange(keys.zipCode, section, event.target.value)}
              className={modalInputClassName}
              inputMode="numeric"
              maxLength={9}
              placeholder="00000-000"
            />
            <Button
              iconOnly
              onClick={() => {
                void lookupAddressByCep(section, formState[keys.zipCode]);
              }}
              disabled={cepLoading || getZipCodeDigits(formState[keys.zipCode]).length !== 8}
              aria-label={section === 'main' ? 'Consultar CEP principal' : 'Consultar CEP de entrega'}
              title="Buscar endereço pelo CEP"
            >
              {cepLoading ? <ButtonSpinner /> : <Search className="h-4 w-4" />}
            </Button>
          </div>
          {cepLoading && <p className="text-[12.5px] text-text-secondary">Buscando endereço pelo CEP...</p>}
          {cepError && <p className="text-[12.5px] text-danger">{cepError}</p>}
        </Field>

        <Field label="Cidade" className="lg:col-span-3">
          <input
            type="text"
            value={formState[keys.city]}
            onChange={(event) => updateFormField(keys.city, event.target.value)}
            className={modalInputClassName}
          />
        </Field>
        <Field label="UF" className="lg:col-span-1">
          <input
            type="text"
            value={formState[keys.state]}
            onChange={(event) => updateFormField(keys.state, event.target.value.toUpperCase())}
            maxLength={2}
            className={modalInputClassName}
            placeholder="SP"
          />
        </Field>

        <Field label="Rua" className="sm:col-span-2 lg:col-span-3">
          <input
            type="text"
            value={formState[keys.street]}
            onChange={(event) => updateFormField(keys.street, event.target.value)}
            className={modalInputClassName}
          />
        </Field>
        <Field label="Bairro" className="lg:col-span-2">
          <input
            type="text"
            value={formState[keys.neighborhood]}
            onChange={(event) => updateFormField(keys.neighborhood, event.target.value)}
            className={modalInputClassName}
          />
        </Field>
        <Field label="Número" className="lg:col-span-1">
          <input
            type="text"
            value={formState[keys.number]}
            onChange={(event) => updateFormField(keys.number, event.target.value)}
            className={modalInputClassName}
          />
        </Field>
        <Field label="Complemento" className="sm:col-span-2 lg:col-span-3">
          <input
            type="text"
            value={formState[keys.complement]}
            onChange={(event) => updateFormField(keys.complement, event.target.value)}
            className={modalInputClassName}
          />
        </Field>
      </div>
    );
  };

  const isSearching = Boolean(searchQuery.trim());
  const listSummary = isSearching
    ? `${filteredClients.length} ${filteredClients.length === 1 ? 'correspondência' : 'correspondências'} · ${resolvedTotalCount} clientes ativos`
    : `Mostrando ${visibleClients.length} de ${resolvedTotalCount} clientes ativos`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description="Gestão de contatos comerciais"
        action={
          <Button variant="primary" onClick={openCreateModal} className="w-full sm:w-auto">
            <Plus className="h-4 w-4" />
            Adicionar cliente
          </Button>
        }
      />

      {loading ? (
        <ClientsListSkeleton />
      ) : loadingError ? (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{loadingError}</p>
      ) : (
        <>
          <div className="space-y-3">
            <div className="flex min-w-0 items-center gap-2">
              <SearchInput
                placeholder="Buscar por cliente, telefone, cidade ou vendedor"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                aria-label="Buscar clientes"
              />
              <RefreshButton
                loading={refreshing}
                onClick={() => {
                  void refreshClients();
                }}
                label="Atualizar clientes"
              />
            </div>
            {!!clientList.length && (
              <p className="text-[13px] text-text-secondary" aria-live="polite">
                {refreshing ? 'Atualizando clientes…' : listSummary}
              </p>
            )}
          </div>

          {visibleClients.length ? (
            <div className={clsx('min-w-0 transition-opacity', refreshing && 'opacity-60')} aria-busy={refreshing}>
              <div
                className={clsx('hidden px-4 pb-2.5 text-[12.5px] text-text-secondary', CLIENT_GRID)}
                role="presentation"
              >
                <span>Cliente</span>
                <span>Telefone</span>
                <span>Cidade</span>
                <span>Vendedor</span>
                <span />
              </div>
              <ul className="space-y-2">
                {visibleClients.map((row) => {
                  const [city, state] = row.city.split('/');
                  const phone = formatPhoneDisplay(row.phone);
                  const place = [city, state].filter(Boolean).join(', ');

                  return (
                    <li
                      key={row.id}
                      onClick={() => {
                        void openEditModal(row);
                      }}
                      className={clsx(
                        'flex cursor-pointer items-center gap-3 px-4 py-3.5',
                        GLASS_CARD_INTERACTIVE,
                        CLIENT_GRID
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            void openEditModal(row);
                          }}
                          className="block max-w-full truncate text-left text-[15px] font-medium text-text-primary"
                        >
                          {row.name}
                        </button>
                        {/* Celular: telefone, cidade e vendedor abaixo do nome. */}
                        <p className="mt-0.5 truncate text-[13px] tabular-nums text-text-secondary md:hidden">{phone || '-'}</p>
                        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-text-muted md:hidden">
                          <span className="truncate">{place || 'Sem cidade'}</span>
                          {row.sellerName ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="flex min-w-0 items-center gap-1" title="Vendedor">
                                <UserRound className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{row.sellerName}</span>
                              </span>
                            </>
                          ) : null}
                        </p>
                      </div>

                      <span className="hidden whitespace-nowrap text-sm tabular-nums text-text-secondary md:block">{phone || '-'}</span>
                      <span className="hidden min-w-0 items-baseline gap-1.5 text-sm text-text-secondary md:flex">
                        <span className="truncate">{city || '-'}</span>
                        {state ? <span className="shrink-0 text-[12.5px] text-text-muted">{state}</span> : null}
                      </span>
                      <span className="hidden truncate text-sm text-text-secondary md:block">{row.sellerName || '-'}</span>

                      <div className="flex justify-end">
                        <RowMenu
                          label={row.name}
                          onEdit={() => {
                            void openEditModal(row);
                          }}
                          onDelete={() => setClientToDelete(row)}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className={`py-12 text-center text-sm text-text-secondary ${GLASS_CARD}`}>
              {isSearching && loadingMore
                ? 'Buscando em todos os clientes...'
                : isSearching
                ? 'Nenhum cliente encontrado para a pesquisa. Tente outro nome, telefone ou cidade.'
                : 'Nenhum cliente cadastrado ainda. Use “Adicionar cliente” para começar.'}
            </p>
          )}

          {!!clientList.length && (loadingMore || (hasMoreClients && !isSearching)) && (
            <p className="text-center text-[13px] text-text-secondary">
              {loadingMore ? 'Carregando mais clientes...' : 'Role a página para carregar mais 20 clientes.'}
            </p>
          )}
        </>
      )}

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditorModal}
        title={editingClientId ? 'Editar cliente' : 'Adicionar cliente'}
        panelClassName={`w-[min(760px,96vw)] lg:w-[min(1000px,94vw)] ${MODAL_BG}`}
      >
        {editorLoading ? (
          <ClientEditorSkeleton />
        ) : (
          <form
            className="space-y-8"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveClient();
            }}
          >
            {editingClientId && <ClientSegmentStrip clientId={editingClientId} />}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Tipo de contato">
                <input
                  type="text"
                  value={formState.contactTypeName}
                  readOnly
                  className={readOnlyInputClassName}
                />
              </Field>

              <Field label="Vendedor" as="div">
                <SelectDropdown
                  value={formState.sellerId}
                  options={sellerDropdownOptions}
                  placeholder="Selecione o vendedor"
                  ariaLabel="Selecionar vendedor"
                  glass
                  disabled={sellerDropdownOptions.length === 0}
                  onChange={handleSellerChange}
                />
              </Field>

              <Field label="Data de nascimento">
                <input
                  type="text"
                  value={formState.birthDate}
                  onChange={(event) =>
                    updateFormField('birthDate', formatDateInputBR(event.target.value))
                  }
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="dd/mm/aaaa"
                  className={modalInputClassName}
                />
              </Field>
            </div>

            <section className={formSectionClassName}>
              <h4 className={sectionTitleClassName}>Dados pessoais</h4>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Field label="Nome completo" className="lg:col-span-2">
                  <input
                    type="text"
                    value={formState.fullName}
                    onChange={(event) => updateFormField('fullName', event.target.value)}
                    className={modalInputClassName}
                    placeholder="Nome completo do cliente"
                  />
                </Field>

                <Field label="CPF">
                  <input
                    type="text"
                    value={formState.cpf}
                    onChange={(event) => updateFormField('cpf', formatCpfBR(event.target.value))}
                    className={clsx(modalInputClassName, cpfValidationMessage && 'ring-1 ring-danger/70 focus:ring-danger')}
                    inputMode="numeric"
                    maxLength={14}
                    placeholder="000.000.000-00"
                    aria-invalid={Boolean(cpfValidationMessage)}
                  />
                  {cpfValidationMessage && (
                    <p className="text-[12.5px] text-danger">{cpfValidationMessage}</p>
                  )}
                </Field>

                <Field label="Telefone com DDI e DDD" as="div">
                  <PhoneNumberField
                    value={formState.phone}
                    onChange={(value) => updateFormField('phone', value)}
                    glass
                  />
                  <p className={fieldHintClassName} aria-live="polite">
                    {getPhoneFieldFeedback(formState.phone)}
                  </p>
                </Field>

                <Field label="E-mail">
                  <input
                    type="email"
                    value={formState.email}
                    onChange={(event) => updateFormField('email', event.target.value)}
                    className={modalInputClassName}
                    placeholder="cliente@exemplo.com"
                  />
                </Field>

                <Field label="Origem do contato" as="div">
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
            </section>

            <section className={formSectionClassName}>
              <h4 className={sectionTitleClassName}>Endereço principal</h4>
              {renderAddressFields('main')}
            </section>

            <section className={formSectionClassName}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className={sectionTitleClassName}>Endereço de entrega</h4>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={copyMainAddressToDelivery}
                  title="Copiar endereço principal para entrega"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar do endereço principal
                </Button>
              </div>
              {renderAddressFields('delivery')}
            </section>

            <section className={formSectionClassName}>
              <h4 className={sectionTitleClassName}>Observações</h4>
              <Field label="Notas">
                <textarea
                  value={formState.notes}
                  onChange={(event) => updateFormField('notes', event.target.value)}
                  className={textareaClassName}
                  placeholder="Observações comerciais e operacionais"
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
              <Button type="submit" variant="primary" disabled={savingClient} className="w-full sm:w-auto">
                {savingClient ? (
                  <>
                    <ButtonSpinner />
                    Salvando...
                  </>
                ) : (
                  'Salvar cliente'
                )}
              </Button>
            </div>
          </form>
        )}
      </ModalShell>

      <ModalShell
        open={Boolean(clientToDelete)}
        onClose={() => {
          if (deletingClient) return;
          setClientToDelete(null);
          setDeleteClientError(null);
        }}
        title="Confirmar exclusão"
        panelClassName={`w-[min(520px,94vw)] ${MODAL_BG}`}
      >
        <p className="text-sm text-text-secondary">
          Tem certeza que deseja inativar o cliente{' '}
          <span className="font-medium text-text-primary">{clientToDelete?.name}</span>?
        </p>

        {deleteClientError && (
          <p className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{deleteClientError}</p>
        )}

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="ghost"
            onClick={() => {
              if (deletingClient) return;
              setClientToDelete(null);
              setDeleteClientError(null);
            }}
            disabled={deletingClient}
            className="w-full sm:w-auto"
          >
            Cancelar
          </Button>
          <Button
            variant="danger"
            onClick={handleDeleteClient}
            disabled={deletingClient}
            className="w-full bg-danger/10 hover:bg-danger/20 sm:w-auto"
          >
            {deletingClient ? (
              <>
                <ButtonSpinner />
                Excluindo...
              </>
            ) : (
              'Excluir cliente'
            )}
          </Button>
        </div>
      </ModalShell>
    </div>
  );
};

export default ClientsPage;
