import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import DataTable from '@/components/ui/DataTable';
import ModalShell from '@/components/ui/ModalShell';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import RefreshButton from '@/components/ui/RefreshButton';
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
  formatPhoneBR,
  formatPhoneInput,
  getPhoneInputFeedback,
  formatDateInputBR,
  formatZipCodeBR,
  getZipCodeDigits,
  isValidCpfBR,
  isValidDateInputBR,
  isValidZipCodeBR,
  isoToDateInputBR,
  isValidPhoneWithCountryCodeBR
} from '@/utils/format';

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
  createdAt: string;
  updatedAt: string;
}

const contactSourceOptions = ['WhatsApp', 'Instagram', 'Facebook'] as const;
const defaultContactSource = contactSourceOptions[0];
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
  phone: '',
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

const modalLabelClassName =
  'text-[11px] font-semibold tracking-[0.08em] text-[#b8c3d2] uppercase';
const modalInputClassName =
  'w-full bg-[#0f1824] border border-[#2a3a4f] rounded-lg py-3 px-4 text-sm text-[#eef3f9] placeholder:text-[#8190a5] focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/70';
const loadingSkeletonClassName = 'animate-pulse rounded-xl bg-white/[0.06]';

const formatDateField = (value: string) => {
  if (!value) return '-';

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) return value;

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(parsedDate);
};

const SkeletonLabel = ({ width = 'w-24' }: { width?: string }) => (
  <div className={`${loadingSkeletonClassName} h-3 ${width}`} />
);

const SkeletonInput = ({ className = '' }: { className?: string }) => (
  <div className={`${loadingSkeletonClassName} h-12 w-full ${className}`.trim()} />
);

const ClientsTableSkeleton = () => (
  <div className="space-y-4">
    <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
      <div className="relative w-full md:max-w-md">
        <div className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-white/[0.08]" />
        <div className={`${loadingSkeletonClassName} h-[42px] w-full rounded-lg border border-white/5`} />
      </div>
      <div className={`${loadingSkeletonClassName} h-4 w-48`} />
    </div>
    <div className="overflow-hidden rounded-2xl border border-white/5">
      <table className="min-w-full table-grid text-sm">
        <thead className="bg-white/5">
          <tr>
            <th><SkeletonLabel width="w-16" /></th>
            <th><SkeletonLabel width="w-16" /></th>
            <th><SkeletonLabel width="w-14" /></th>
            <th style={{ width: '90px' }} className="text-center"><SkeletonLabel width="w-8" /></th>
            <th><SkeletonLabel width="w-20" /></th>
            <th style={{ width: '120px' }} className="text-center"><SkeletonLabel width="w-14" /></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {Array.from({ length: 6 }).map((_, rowIndex) => (
            <tr key={rowIndex} className="transition-colors">
              <td>
                <div className="space-y-2">
                  <div className={`${loadingSkeletonClassName} h-4 w-36`} />
                  <div className={`${loadingSkeletonClassName} h-3 w-24`} />
                </div>
              </td>
              <td><div className={`${loadingSkeletonClassName} h-4 w-28`} /></td>
              <td><div className={`${loadingSkeletonClassName} h-4 w-24`} /></td>
              <td className="text-center"><div className={`${loadingSkeletonClassName} mx-auto h-4 w-8`} /></td>
              <td><div className={`${loadingSkeletonClassName} h-4 w-28`} /></td>
              <td className="text-center">
                <div className="flex items-center justify-center gap-2">
                  <div className={`${loadingSkeletonClassName} h-8 w-8 rounded-lg`} />
                  <div className={`${loadingSkeletonClassName} h-8 w-8 rounded-lg`} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className={`${loadingSkeletonClassName} h-4 w-72`} />
      <div className="flex gap-2">
        <div className={`${loadingSkeletonClassName} h-8 w-20 rounded-lg`} />
        <div className={`${loadingSkeletonClassName} h-8 w-20 rounded-lg`} />
      </div>
    </div>
  </div>
);

const ClientEditorSkeleton = () => (
  <div className="space-y-6">
    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-text-secondary">
      <div className={`${loadingSkeletonClassName} h-2.5 w-2.5 rounded-full`} />
      Carregando dados do cliente...
    </div>
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      <div className="space-y-2">
        <SkeletonLabel width="w-24" />
        <SkeletonInput />
      </div>
      <div className="space-y-2">
        <SkeletonLabel width="w-20" />
        <SkeletonInput />
      </div>
      <div className="space-y-2">
        <SkeletonLabel width="w-24" />
        <SkeletonInput />
      </div>
    </div>
    <div className="space-y-3">
      <div className={`${loadingSkeletonClassName} h-4 w-32`} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-2 lg:col-span-2">
          <SkeletonLabel width="w-28" />
          <SkeletonInput />
        </div>
        <div className="space-y-2">
          <SkeletonLabel width="w-12" />
          <SkeletonInput />
        </div>
        <div className="space-y-2">
          <SkeletonLabel width="w-20" />
          <SkeletonInput />
        </div>
        <div className="space-y-2 lg:col-span-2">
          <SkeletonLabel width="w-14" />
          <SkeletonInput />
        </div>
        <div className="space-y-2 lg:col-span-2">
          <SkeletonLabel width="w-28" />
          <SkeletonInput />
        </div>
      </div>
    </div>
    <div className="space-y-3">
      <div className={`${loadingSkeletonClassName} h-4 w-36`} />
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 md:p-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-2 md:col-span-3">
            <SkeletonLabel width="w-14" />
            <div className="flex items-center gap-2">
              <SkeletonInput />
              <div className={`${loadingSkeletonClassName} h-[46px] w-[46px] shrink-0 rounded-lg`} />
            </div>
          </div>
          <div className="space-y-2 md:col-span-2">
            <SkeletonLabel width="w-16" />
            <SkeletonInput />
          </div>
          <div className="space-y-2">
            <SkeletonLabel width="w-8" />
            <SkeletonInput />
          </div>
          <div className="space-y-2 md:col-span-2">
            <SkeletonLabel width="w-12" />
            <SkeletonInput />
          </div>
          <div className="space-y-2">
            <SkeletonLabel width="w-14" />
            <SkeletonInput />
          </div>
          <div className="space-y-2">
            <SkeletonLabel width="w-16" />
            <SkeletonInput />
          </div>
          <div className="space-y-2 md:col-span-2">
            <SkeletonLabel width="w-24" />
            <SkeletonInput />
          </div>
        </div>
      </div>
    </div>
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`${loadingSkeletonClassName} h-4 w-36`} />
        <div className={`${loadingSkeletonClassName} h-8 w-48 rounded-lg`} />
      </div>
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 md:p-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-2 md:col-span-3">
            <SkeletonLabel width="w-14" />
            <div className="flex items-center gap-2">
              <SkeletonInput />
              <div className={`${loadingSkeletonClassName} h-[46px] w-[46px] shrink-0 rounded-lg`} />
            </div>
          </div>
          <div className="space-y-2 md:col-span-2">
            <SkeletonLabel width="w-16" />
            <SkeletonInput />
          </div>
          <div className="space-y-2">
            <SkeletonLabel width="w-8" />
            <SkeletonInput />
          </div>
          <div className="space-y-2 md:col-span-2">
            <SkeletonLabel width="w-12" />
            <SkeletonInput />
          </div>
          <div className="space-y-2">
            <SkeletonLabel width="w-14" />
            <SkeletonInput />
          </div>
          <div className="space-y-2">
            <SkeletonLabel width="w-16" />
            <SkeletonInput />
          </div>
          <div className="space-y-2 md:col-span-2">
            <SkeletonLabel width="w-24" />
            <SkeletonInput />
          </div>
        </div>
      </div>
    </div>
    <div className="space-y-3">
      <div className={`${loadingSkeletonClassName} h-4 w-24`} />
      <div className="space-y-2">
        <SkeletonLabel width="w-16" />
        <div className={`${loadingSkeletonClassName} min-h-28 w-full rounded-xl`} />
      </div>
    </div>
    <div className="flex items-center justify-end gap-3 pt-2">
      <div className={`${loadingSkeletonClassName} h-11 w-28 rounded-lg`} />
      <div className={`${loadingSkeletonClassName} h-11 w-36 rounded-lg`} />
    </div>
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
  phone: formatPhoneBR(details.phone),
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
      phone: formatPhoneBR(client.phone),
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
    const normalized: ClientFormState = {
      contactTypeName: formState.contactTypeName,
      sellerId: formState.sellerId,
      sellerName: formState.sellerName,
      fullName: formState.fullName.trim(),
      cpf: formState.cpf.trim(),
      birthDate: formState.birthDate ? dateInputBRToIso(formState.birthDate) : '',
      email: formState.email.trim(),
      phone: formatPhoneBR(formState.phone),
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
      !normalized.phone ||
      !normalized.mainCity ||
      !normalized.mainState ||
      !normalized.sellerId
    ) {
      setFormError('Preencha nome, telefone, cidade, UF e vendedor para salvar.');
      return;
    }

    if (!isValidPhoneWithCountryCodeBR(normalized.phone)) {
      setFormError('Telefone inválido. Informe DDI + DDD + número, ex: +55 (00) 00000-0000.');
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description="Gestão de contatos comerciais"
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
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-text-secondary">
              <div className={`${loadingSkeletonClassName} h-2.5 w-2.5 rounded-full`} />
              Carregando clientes...
            </div>
            <ClientsTableSkeleton />
          </div>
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
                  placeholder="Pesquisar cliente, telefone, cidade ou vendedor..."
                  className="w-full rounded-lg border border-[#2a3a4f] bg-[#0f1824] py-2.5 pl-10 pr-3 text-sm text-[#eef3f9] placeholder:text-[#8190a5] focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/70"
                />
              </div>
              <RefreshButton
                loading={refreshing}
                onClick={() => {
                  void refreshClients();
                }}
                label="Atualizar clientes"
              />
            </div>

            <DataTable
              data={visibleClients}
              loading={refreshing}
              stickyHeader
              fixedLayout
              maxBodyHeight="min(66dvh, 40rem)"
              minTableWidth="960px"
              scrollRegionLabel="Tabela de clientes"
              columns={[
                {
                  key: 'name',
                  header: 'Cliente',
                  width: '34%',
                  render: (row) => <span className="block truncate text-[1.03rem] font-semibold text-[#f2f7ff]">{row.name}</span>
                },
                {
                  key: 'phone',
                  header: 'Telefone',
                  width: '19%',
                  render: (row) => <span className="whitespace-nowrap font-mono text-[0.98rem] text-[#dce8f8]">{formatPhoneBR(row.phone)}</span>
                },
                {
                  key: 'city',
                  header: 'Cidade',
                  width: '18%',
                  render: (row) => <span className="block truncate text-[0.98rem] text-[#e7effc]">{row.city.split('/')[0] || '-'}</span>
                },
                {
                  key: 'state',
                  header: 'UF',
                  align: 'center',
                  width: '90px',
                  render: (row) => (
                    <span className="inline-flex min-w-[44px] items-center justify-center rounded-full border border-primary/35 bg-primary/12 px-2 py-0.5 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#bfe1ff]">
                      {row.city.split('/')[1] || '-'}
                    </span>
                  )
                },
                {
                  key: 'sellerId',
                  header: 'Vendedor',
                  width: '12%',
                  render: (row) => <span className="block truncate text-[0.98rem] text-[#dde8f9]">{row.sellerName || '-'}</span>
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
                        onClick={() => {
                          void openEditModal(row);
                        }}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-primary/60 hover:bg-primary/12 hover:text-primary"
                        aria-label={`Editar ${row.name}`}
                        title="Editar cliente"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setClientToDelete(row)}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors hover:border-rose-400/70 hover:bg-rose-500/10 hover:text-rose-300"
                        aria-label={`Excluir ${row.name}`}
                        title="Excluir cliente"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )
                }
              ]}
            />

            {!visibleClients.length && (
              <p className="text-sm text-text-secondary mt-4">
                Nenhum cliente encontrado para a pesquisa.
              </p>
            )}

            {!!clientList.length && (
              <div className="mt-4 flex flex-col gap-2">
                <p className="text-xs text-text-secondary">
                  Mostrando {visibleClients.length} clientes. Total ativos: {resolvedTotalCount}.
                  {searchQuery.trim() ? ` Correspondências: ${filteredClients.length}.` : ''}
                </p>
                {hasMoreClients && !searchQuery.trim() && (
                  <p className="text-xs text-text-secondary">
                    Role a página para carregar mais 20 clientes.
                  </p>
                )}
                {loadingMore && (
                  <p className="text-xs text-primary">Carregando mais clientes...</p>
                )}
              </div>
            )}
          </>
        )}
      </SectionCard>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditorModal}
        title={editingClientId ? 'Editar cliente' : 'Adicionar cliente'}
        size="desktop-form"
      >
        {editorLoading ? (
          <ClientEditorSkeleton />
        ) : (
          <form
            className="space-y-6"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveClient();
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
                <SelectDropdown
                  value={formState.sellerId}
                  options={sellerDropdownOptions}
                  placeholder="Selecione o vendedor"
                  ariaLabel="Selecionar vendedor"
                  disabled={sellerDropdownOptions.length === 0}
                  onChange={handleSellerChange}
                />
              </div>

              <div className="space-y-2">
                <label className={modalLabelClassName}>Nascimento</label>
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
                  <p className="invisible min-h-5 text-xs leading-5" aria-hidden="true">
                    Espaço reservado para orientação.
                  </p>
                  <input
                    type="text"
                    value={formState.cpf}
                    onChange={(event) => updateFormField('cpf', formatCpfBR(event.target.value))}
                    className={`${modalInputClassName} ${cpfValidationMessage ? 'border-rose-500/70 focus:ring-rose-500/30 focus:border-rose-500' : ''}`}
                    inputMode="numeric"
                    maxLength={14}
                    placeholder="000.000.000-00"
                  />
                  {cpfValidationMessage && (
                    <p className="text-xs text-rose-300">{cpfValidationMessage}</p>
                  )}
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

                <div className="space-y-2 lg:col-span-2">
                  <label className={modalLabelClassName}>E-mail</label>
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
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-[#e7eef8]">Endereço principal</h4>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 md:p-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2 md:col-span-3">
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
                      <p className="text-xs text-primary">Buscando endereço pelo CEP...</p>
                    )}
                    {cepLookup.mainError && (
                      <p className="text-xs text-rose-300">{cepLookup.mainError}</p>
                    )}
                  </div>

                  <div className="space-y-2 md:col-span-2">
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

                  <div className="space-y-2 md:col-span-2">
                    <label className={modalLabelClassName}>Rua</label>
                    <input
                      type="text"
                      value={formState.mainStreet}
                      onChange={(event) => updateFormField('mainStreet', event.target.value)}
                      className={modalInputClassName}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className={modalLabelClassName}>Bairro</label>
                    <input
                      type="text"
                      value={formState.mainNeighborhood}
                      onChange={(event) => updateFormField('mainNeighborhood', event.target.value)}
                      className={modalInputClassName}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className={modalLabelClassName}>Número</label>
                    <input
                      type="text"
                      value={formState.mainNumber}
                      onChange={(event) => updateFormField('mainNumber', event.target.value)}
                      className={modalInputClassName}
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <label className={modalLabelClassName}>Complemento</label>
                    <input
                      type="text"
                      value={formState.mainComplement}
                      onChange={(event) => updateFormField('mainComplement', event.target.value)}
                      className={modalInputClassName}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#e7eef8]">Endereço de entrega</h4>
                <button
                  type="button"
                  onClick={copyMainAddressToDelivery}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#47637f] text-[#d8e2ee] transition-colors hover:border-[#6f93b7] hover:bg-white/5"
                  aria-label="Copiar endereço principal para entrega"
                  title="Copiar endereço principal para entrega"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 md:p-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2 md:col-span-3">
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
                      <p className="text-xs text-primary">Buscando endereço pelo CEP...</p>
                    )}
                    {cepLookup.deliveryError && (
                      <p className="text-xs text-rose-300">{cepLookup.deliveryError}</p>
                    )}
                  </div>

                  <div className="space-y-2 md:col-span-2">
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

                  <div className="space-y-2 md:col-span-2">
                    <label className={modalLabelClassName}>Rua</label>
                    <input
                      type="text"
                      value={formState.deliveryStreet}
                      onChange={(event) => updateFormField('deliveryStreet', event.target.value)}
                      className={modalInputClassName}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className={modalLabelClassName}>Bairro</label>
                    <input
                      type="text"
                      value={formState.deliveryNeighborhood}
                      onChange={(event) => updateFormField('deliveryNeighborhood', event.target.value)}
                      className={modalInputClassName}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className={modalLabelClassName}>Número</label>
                    <input
                      type="text"
                      value={formState.deliveryNumber}
                      onChange={(event) => updateFormField('deliveryNumber', event.target.value)}
                      className={modalInputClassName}
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <label className={modalLabelClassName}>Complemento</label>
                    <input
                      type="text"
                      value={formState.deliveryComplement}
                      onChange={(event) => updateFormField('deliveryComplement', event.target.value)}
                      className={modalInputClassName}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-[#e7eef8]">Observações</h4>
              <div className="space-y-2">
                <label className={modalLabelClassName}>Notas</label>
                <textarea
                  value={formState.notes}
                  onChange={(event) => updateFormField('notes', event.target.value)}
                  className={`${modalInputClassName} min-h-28 resize-y`}
                  placeholder="Observações comerciais e operacionais"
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
                disabled={savingClient}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-background font-semibold hover:bg-primary-dark transition-colors disabled:cursor-not-allowed disabled:opacity-70"
              >
                {savingClient ? (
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
      >
        <p className="text-sm text-text-secondary">
          Tem certeza que deseja inativar o cliente{' '}
          <span className="text-white font-medium">{clientToDelete?.name}</span>?
        </p>

        {deleteClientError && (
          <p className="mt-4 text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
            {deleteClientError}
          </p>
        )}

        <div className="flex items-center justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={() => {
              if (deletingClient) return;
              setClientToDelete(null);
              setDeleteClientError(null);
            }}
            disabled={deletingClient}
            className="px-4 py-2 rounded-lg border border-white/15 text-text-secondary hover:text-white hover:border-white/30 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDeleteClient}
            disabled={deletingClient}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500/90 text-white font-semibold hover:bg-rose-500 transition-colors disabled:cursor-not-allowed disabled:opacity-80"
          >
            {deletingClient ? (
              <>
                <ButtonSpinner />
                Excluindo...
              </>
            ) : (
              'Excluir cliente'
            )}
          </button>
        </div>
      </ModalShell>
    </div>
  );
};

export default ClientsPage;
