import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  MapPin,
  Minus,
  Package,
  Percent,
  Phone,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Truck,
  ShoppingBag,
  Tag,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import whatsappLogo from '@/assets/icons/whatsapp.svg';
import ModalShell from '@/components/ui/ModalShell';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import SelectDropdown, { type SelectDropdownOption } from '@/components/ui/SelectDropdown';
import PhoneNumberField, {
  DEFAULT_PHONE_COUNTRY,
  formatPhoneDisplay,
  getPhoneFieldFeedback,
  phoneDigitsToFieldValue,
  phoneFieldValueToDigits,
  type PhoneFieldValue,
} from '@/components/ui/PhoneNumberField';
import {
  getAllClients,
  registerManualSale,
  registerManualSaleWithFreight,
  type CatalogClient,
  type CatalogDiscount,
  type ManualCatalogProduct,
  type MetaProduct,
} from '@/services/catalog.service';
import { createOrUpdateClient, getAddressByCep, getSellers } from '@/services/contacts.service';
import type { Seller } from '@/types/domain';
import {
  dateInputBRToIso,
  formatCpfBR,
  formatDateInputBR,
  formatZipCodeBR,
  isValidDateInputBR,
  isValidCpfBR,
  isValidZipCodeBR,
} from '@/utils/format';
import {
  calculateManualSaleDiscount,
  calculateManualSaleGrandTotal,
  calculateManualSaleTotals,
  isCompleteManualSaleAddress,
  normalizeManualSaleSellerId,
  normalizeManualPercentageInput,
  parseManualSaleInsuranceValue,
  parseManualSaleDiscount,
  parseManualSaleShippingValue,
} from '@/utils/manualSale';
import {
  BRAZIL_STATES,
  getMunicipalitiesByState,
  type BrazilMunicipality,
} from '@/services/locations.service';
import { CARRIERS, CARRIER_LABELS, suggestCarrier, type Carrier } from '@/utils/carrier';

interface ManualSaleDialogProps {
  open: boolean;
  products: MetaProduct[];
  onClose: () => void;
  onComplete: () => void;
}

interface QuickClientForm {
  fullName: string;
  phone: PhoneFieldValue;
  cpf: string;
  email: string;
  birthDate: string;
  contactSource: string;
  notes: string;
  city: string;
  state: string;
  mainStreet: string;
  mainNumber: string;
  mainNeighborhood: string;
  mainZipCode: string;
  mainComplement: string;
  deliveryStreet: string;
  deliveryNumber: string;
  deliveryNeighborhood: string;
  deliveryCity: string;
  deliveryState: string;
  deliveryZipCode: string;
  deliveryComplement: string;
  sellerId: string;
}

const emptyClientForm: QuickClientForm = {
  fullName: '',
  phone: { country: DEFAULT_PHONE_COUNTRY, nationalNumber: '' },
  cpf: '',
  email: '',
  birthDate: '',
  contactSource: 'WhatsApp',
  notes: '',
  city: '',
  state: '',
  mainStreet: '',
  mainNumber: '',
  mainNeighborhood: '',
  mainZipCode: '',
  mainComplement: '',
  deliveryStreet: '',
  deliveryNumber: '',
  deliveryNeighborhood: '',
  deliveryCity: '',
  deliveryState: '',
  deliveryZipCode: '',
  deliveryComplement: '',
  sellerId: '',
};

const inputClassName =
  'w-full rounded-xl border border-white/10 bg-[#0d1724] px-3.5 py-2.5 text-sm text-[#edf5ff] outline-none transition placeholder:text-[#70839a] focus:border-primary/60 focus:ring-4 focus:ring-primary/15';
const labelClassName =
  'mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.1em] text-[#91a4bc]';

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

const parsePrice = (value: string) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalizePhone = (value: string) => value.replace(/\D/g, '');

const createManualSaleIdempotencyKey = () => {
  const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `venda-manual-${suffix}`;
};

const isValidSellerValue = (value?: string) => {
  const normalized = value?.trim().toLocaleLowerCase('pt-BR');

  return Boolean(normalized && normalized !== 'null' && normalized !== 'undefined');
};

const isManualSaleSeller = (seller: Seller) => {
  const name = seller.name.trim().toLocaleLowerCase('pt-BR');

  return (
    isValidSellerValue(seller.name) &&
    !name.includes('thalyson') &&
    name !== 'vendedor null' &&
    isValidSellerValue(seller.userId) &&
    isValidSellerValue(seller.phone)
  );
};

const stateOptions: SelectDropdownOption[] = BRAZIL_STATES.map((state) => ({
  value: state.code,
  label: state.name,
  badge: state.code,
  group: state.region,
}));

const contactSourceOptions: SelectDropdownOption[] = [
  { value: 'WhatsApp', label: 'WhatsApp' },
  { value: 'Instagram', label: 'Instagram' },
  { value: 'Facebook', label: 'Facebook' },
];

const ManualSaleDialog = ({
  open,
  products,
  onClose,
  onComplete,
}: ManualSaleDialogProps) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [clientMode, setClientMode] = useState<'existing' | 'create' | 'whatsapp'>('existing');
  const [clients, setClients] = useState<CatalogClient[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [loadingClients, setLoadingClients] = useState(false);
  const [selectedClient, setSelectedClient] = useState<CatalogClient | null>(null);
  const [selectedSellerId, setSelectedSellerId] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [clientForm, setClientForm] = useState<QuickClientForm>(emptyClientForm);
  const [municipalities, setMunicipalities] = useState<BrazilMunicipality[]>([]);
  const [loadingMunicipalities, setLoadingMunicipalities] = useState(false);
  const [municipalitiesError, setMunicipalitiesError] = useState<string | null>(null);
  const [municipalitiesRequest, setMunicipalitiesRequest] = useState(0);
  const [deliverySameAsMain, setDeliverySameAsMain] = useState(true);
  const [showAdditionalClientDetails, setShowAdditionalClientDetails] = useState(false);
  const [addressLookup, setAddressLookup] = useState<{
    mainLoading: boolean;
    deliveryLoading: boolean;
    mainError: string | null;
    deliveryError: string | null;
  }>({ mainLoading: false, deliveryLoading: false, mainError: null, deliveryError: null });
  const [savingClient, setSavingClient] = useState(false);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [includeInsurance, setIncludeInsurance] = useState(false);
  const [insuranceValueInput, setInsuranceValueInput] = useState('');
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountType, setDiscountType] = useState<CatalogDiscount['type']>('fixed');
  const [discountValue, setDiscountValue] = useState('');
  const [sendProductsToClient, setSendProductsToClient] = useState(false);
  const [shippingValueInput, setShippingValueInput] = useState('');
  const [carrierOverride, setCarrierOverride] = useState<Carrier | null>(null);
  const [error, setErrorState] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inPersonSaleIdempotencyKey = useRef('');

  const setError = useCallback((message: string | null) => {
    setErrorState(message);
    if (message) {
      toast.error('Não foi possível concluir', { description: message });
    }
  }, []);

  useEffect(() => {
    if (!open) return;

    setStep(1);
    setClientMode('existing');
    setSelectedClient(null);
    setClientSearch('');
    setClientForm(emptyClientForm);
    setDeliverySameAsMain(true);
    setShowAdditionalClientDetails(false);
    setAddressLookup({ mainLoading: false, deliveryLoading: false, mainError: null, deliveryError: null });
    setIncludeInsurance(false);
    setInsuranceValueInput('');
    setDiscountEnabled(false);
    setDiscountType('fixed');
    setDiscountValue('');
    setSendProductsToClient(false);
    setShippingValueInput('');
    setCarrierOverride(null);
    inPersonSaleIdempotencyKey.current = '';
    setError(null);
    setQuantities(
      Object.fromEntries(products.map((product) => [product.product_id, 1]))
    );

    let active = true;
    setLoadingClients(true);
    void Promise.all([getAllClients(), getSellers()])
      .then(([clientData, sellerData]) => {
        if (!active) return;
        setClients(clientData);
        setSellers(sellerData);
        const firstEligibleSeller = sellerData.find(isManualSaleSeller);
        setClientForm((current) => ({
          ...current,
          sellerId: current.sellerId || firstEligibleSeller?.id || '',
        }));
        setSelectedSellerId((current) => current || firstEligibleSeller?.id || '');
      })
      .catch(() => {
        if (!active) return;
        setClients([]);
        setSellers([]);
      })
      .finally(() => {
        if (active) setLoadingClients(false);
      });

    return () => {
      active = false;
    };
  }, [open, products]);

  useEffect(() => {
    const stateCode = clientForm.state;
    if (!open || clientMode !== 'create' || !stateCode) {
      setMunicipalities([]);
      setLoadingMunicipalities(false);
      setMunicipalitiesError(null);
      return;
    }

    const abortController = new AbortController();
    setLoadingMunicipalities(true);
    setMunicipalitiesError(null);

    void getMunicipalitiesByState(stateCode, abortController.signal)
      .then((items) => {
        if (!abortController.signal.aborted) setMunicipalities(items);
      })
      .catch((requestError: unknown) => {
        if (abortController.signal.aborted) return;
        setMunicipalities([]);
        setMunicipalitiesError(
          requestError instanceof Error
            ? requestError.message
            : 'Não foi possível carregar as cidades. Tente novamente.'
        );
      })
      .finally(() => {
        if (!abortController.signal.aborted) setLoadingMunicipalities(false);
      });

    return () => abortController.abort();
  }, [clientForm.state, clientMode, municipalitiesRequest, open]);

  const filteredClients = useMemo(() => {
    const term = clientSearch.trim().toLocaleLowerCase('pt-BR');
    const digits = normalizePhone(clientSearch);
    if (!term) return clients.slice(0, 40);
    return clients
      .filter(
        (client) =>
          client.full_name.toLocaleLowerCase('pt-BR').includes(term) ||
          (digits.length > 0 && normalizePhone(client.phone).includes(digits))
      )
      .slice(0, 40);
  }, [clientSearch, clients]);

  const sellerOptions = useMemo<SelectDropdownOption[]>(
    () => sellers
      .filter(isManualSaleSeller)
      .sort((first, second) => first.name.localeCompare(second.name, 'pt-BR'))
      .map((seller) => ({
        value: seller.id,
        label: seller.name.trim(),
        badge: seller.name.trim().charAt(0) || 'V',
      })),
    [sellers]
  );

  const selectedSeller = useMemo(
    () => sellers.find((seller) => seller.id === selectedSellerId) ?? null,
    [selectedSellerId, sellers]
  );
  const requiresWhatsAppRegistration = Boolean(
    selectedClient && (!Number.isInteger(selectedClient.client_id) || selectedClient.client_id <= 0)
  );

  // Transportadora: a regra do estado de entrega já vem marcada; o usuário pode trocar.
  const destinationState = (
    (deliverySameAsMain ? clientForm.state : clientForm.deliveryState) || selectedClient?.state || ''
  ).trim().toUpperCase();
  const suggestedCarrier = suggestCarrier(destinationState);
  const selectedCarrier = carrierOverride ?? suggestedCarrier;

  useEffect(() => {
    setCarrierOverride(null);
  }, [selectedClient, destinationState]);

  const municipalityOptions = useMemo<SelectDropdownOption[]>(
    () => municipalities.map((municipality) => ({
      value: municipality.name,
      label: municipality.name,
    })),
    [municipalities]
  );

  const selectedState = useMemo(
    () => BRAZIL_STATES.find((state) => state.code === clientForm.state),
    [clientForm.state]
  );

  let parsedDiscount: CatalogDiscount | undefined;
  let discountValidationError: string | undefined;
  const discountHasValue = discountValue.trim().length > 0;
  if (discountEnabled && discountHasValue) {
    try {
      parsedDiscount = parseManualSaleDiscount(true, discountType, discountValue);
    } catch (caught) {
      parsedDiscount = undefined;
      discountValidationError = caught instanceof Error ? caught.message : 'Desconto inválido.';
    }
  }

  const hasInvalidDiscount = discountEnabled && discountHasValue && Boolean(discountValidationError);

  const totals = calculateManualSaleTotals(
    products.map((product) => ({
      price: parsePrice(product.price),
      quantity: quantities[product.product_id] ?? 1,
    }))
  );

  let insuranceValuePreview: number | undefined;
  if (includeInsurance && insuranceValueInput) {
    try {
      insuranceValuePreview = parseManualSaleInsuranceValue(insuranceValueInput);
    } catch {
      insuranceValuePreview = undefined;
    }
  }

  let shippingValuePreview = 0;
  let shippingValidationError: string | undefined;
  if (sendProductsToClient && shippingValueInput) {
    try {
      shippingValuePreview = parseManualSaleShippingValue(shippingValueInput);
    } catch (caught) {
      shippingValidationError = caught instanceof Error ? caught.message : 'Informe um valor de frete válido.';
    }
  }

  const manualSaleGrossTotal = calculateManualSaleGrandTotal(
    totals.subtotal,
    shippingValuePreview,
    insuranceValuePreview ?? 0
  );
  const manualSaleDiscount = calculateManualSaleDiscount(manualSaleGrossTotal, parsedDiscount);
  const manualSaleGrandTotal = calculateManualSaleGrandTotal(
    manualSaleGrossTotal - manualSaleDiscount,
    0,
    0
  );

  const updateClientForm = <K extends keyof QuickClientForm>(field: K, value: QuickClientForm[K]) => {
    setClientForm((current) => ({ ...current, [field]: value }));
    setError(null);
  };

  const selectState = (stateCode: string) => {
    setClientForm((current) => ({ ...current, state: stateCode, city: '' }));
    setMunicipalities([]);
    setMunicipalitiesError(null);
    setError(null);
  };

  const lookupAddressByCep = async (target: 'main' | 'delivery') => {
    const zipField = target === 'main' ? 'mainZipCode' : 'deliveryZipCode';
    const zipCode = clientForm[zipField];
    if (!isValidZipCodeBR(zipCode)) {
      setAddressLookup((current) => ({
        ...current,
        [`${target}Error`]: 'Informe um CEP válido com 8 dígitos.',
      }));
      return;
    }

    setAddressLookup((current) => ({
      ...current,
      [`${target}Loading`]: true,
      [`${target}Error`]: null,
    }));

    try {
      const address = await getAddressByCep(zipCode);
      setClientForm((current) => {
        if (target === 'main') {
          return {
            ...current,
            mainZipCode: formatZipCodeBR(address.zipCode || zipCode),
            mainStreet: address.street || current.mainStreet,
            mainNeighborhood: address.neighborhood || current.mainNeighborhood,
            mainComplement: address.complement || current.mainComplement,
            city: address.city || current.city,
            state: (address.state || current.state).toUpperCase(),
          };
        }

        return {
          ...current,
          deliveryZipCode: formatZipCodeBR(address.zipCode || zipCode),
          deliveryStreet: address.street || current.deliveryStreet,
          deliveryNeighborhood: address.neighborhood || current.deliveryNeighborhood,
          deliveryComplement: address.complement || current.deliveryComplement,
          deliveryCity: address.city || current.deliveryCity,
          deliveryState: (address.state || current.deliveryState).toUpperCase(),
        };
      });
    } catch (caught) {
      setAddressLookup((current) => ({
        ...current,
        [`${target}Error`]: caught instanceof Error ? caught.message : 'Não foi possível buscar o CEP.',
      }));
    } finally {
      setAddressLookup((current) => ({ ...current, [`${target}Loading`]: false }));
    }
  };

  const changeQuantity = (product: MetaProduct, delta: number) => {
    setQuantities((current) => {
      const previous = current[product.product_id] ?? 1;
      const available = Math.max(1, product.stock || 1);
      return {
        ...current,
        [product.product_id]: Math.min(available, Math.max(1, previous + delta)),
      };
    });
  };

  const handleCreateClient = async () => {
    if (savingClient) return;

    const fullName = clientForm.fullName.trim();
    const phone = phoneFieldValueToDigits(clientForm.phone);
    const city = clientForm.city.trim();
    const state = clientForm.state.trim().toUpperCase();
    const cpf = clientForm.cpf.trim();
    const email = clientForm.email.trim();
    const birthDate = clientForm.birthDate.trim();
    const mainZipCode = clientForm.mainZipCode.trim();
    const deliveryZipCode = clientForm.deliveryZipCode.trim();
    const sellerId = normalizeManualSaleSellerId(clientForm.sellerId);

    if (!fullName || !phone || !city || !state || typeof sellerId !== 'number' || sellerId <= 0) {
      setError('Preencha nome, telefone, cidade, UF e vendedor para continuar.');
      return;
    }
    if (!/^[A-Z]{2}$/.test(state)) {
      setError('Informe a UF com duas letras, por exemplo SP.');
      return;
    }
    if (!cpf) {
      setError('Informe o CPF do cliente.');
      return;
    }
    if (!isValidCpfBR(cpf)) {
      setError('CPF inválido. Confira os dígitos informados.');
      return;
    }
    if (!email) {
      setError('Informe o e-mail do cliente.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Informe um e-mail válido.');
      return;
    }
    if (!birthDate) {
      setError('Informe a data de nascimento do cliente.');
      return;
    }
    if (!isValidDateInputBR(birthDate)) {
      setError('Informe uma data de nascimento válida no formato dd/mm/aaaa.');
      return;
    }
    if (!mainZipCode || !isValidZipCodeBR(mainZipCode)) {
      setError('Informe um CEP principal válido no formato 00000-000.');
      return;
    }
    if (!clientForm.mainStreet.trim()) {
      setError('Informe a rua do endereço principal.');
      return;
    }
    if (!clientForm.mainNumber.trim()) {
      setError('Informe o número do endereço principal.');
      return;
    }
    if (!clientForm.mainNeighborhood.trim()) {
      setError('Informe o bairro do endereço principal.');
      return;
    }
    if (!clientForm.mainComplement.trim()) {
      setError('Informe o complemento do endereço principal.');
      return;
    }
    if (!deliverySameAsMain) {
      if (!deliveryZipCode || !isValidZipCodeBR(deliveryZipCode)) {
        setError('Informe um CEP de entrega válido no formato 00000-000.');
        return;
      }
      if (!clientForm.deliveryStreet.trim()) {
        setError('Informe a rua do endereço de entrega.');
        return;
      }
      if (!clientForm.deliveryNumber.trim()) {
        setError('Informe o número do endereço de entrega.');
        return;
      }
      if (!clientForm.deliveryNeighborhood.trim()) {
        setError('Informe o bairro do endereço de entrega.');
        return;
      }
      if (!clientForm.deliveryCity.trim()) {
        setError('Informe a cidade do endereço de entrega.');
        return;
      }
      if (!clientForm.deliveryState.trim() || !/^[A-Z]{2}$/.test(clientForm.deliveryState.trim().toUpperCase())) {
        setError('Informe a UF de entrega com duas letras, por exemplo SP.');
        return;
      }
      if (!clientForm.deliveryComplement.trim()) {
        setError('Informe o complemento do endereço de entrega.');
        return;
      }
    }

    setSavingClient(true);
    setError(null);
    try {
      await createOrUpdateClient({
        contactTypeId: 1,
        sellerId,
        fullName,
        cpf,
        birthDate: birthDate ? dateInputBRToIso(birthDate) || null : null,
        email,
        phone,
        contactSource: clientForm.contactSource,
        notes: clientForm.notes.trim() || 'Cadastro realizado durante o fluxo de venda manual.',
        mainStreet: clientForm.mainStreet.trim(),
        mainNumber: clientForm.mainNumber.trim(),
        mainNeighborhood: clientForm.mainNeighborhood.trim(),
        mainCity: city,
        mainState: state,
        mainZipCode,
        mainComplement: clientForm.mainComplement.trim(),
        deliveryStreet: deliverySameAsMain ? clientForm.mainStreet.trim() : clientForm.deliveryStreet.trim(),
        deliveryNumber: deliverySameAsMain ? clientForm.mainNumber.trim() : clientForm.deliveryNumber.trim(),
        deliveryNeighborhood: deliverySameAsMain ? clientForm.mainNeighborhood.trim() : clientForm.deliveryNeighborhood.trim(),
        deliveryCity: deliverySameAsMain ? city : clientForm.deliveryCity.trim(),
        deliveryState: deliverySameAsMain ? state : clientForm.deliveryState.trim().toUpperCase(),
        deliveryZipCode: deliverySameAsMain ? mainZipCode : deliveryZipCode,
        deliveryComplement: deliverySameAsMain ? clientForm.mainComplement.trim() : clientForm.deliveryComplement.trim(),
        isActive: true,
      });

      const refreshed = await getAllClients(phone).catch(() => []);
      const created = refreshed.find(
        (client) => normalizePhone(client.phone) === phone
      );
      const client: CatalogClient = created ?? {
        client_id: 0,
        full_name: fullName,
        phone,
        city,
        state,
      };

      setClients((current) => [client, ...current.filter((item) => item.client_id !== client.client_id)]);
      setSelectedClient(client);
      setSelectedSellerId(String(sellerId));
      setStep(2);
      toast.success('Cliente cadastrado', {
        description: 'Os dados foram confirmados. A venda manual já pode ser configurada.',
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível cadastrar o cliente.');
    } finally {
      setSavingClient(false);
    }
  };

  const goToSale = () => {
    if (!selectedClient) {
      setError('Selecione um cliente cadastrado antes de configurar a venda.');
      return;
    }
    setError(null);
    setStep(2);
  };

  const goToSaleWithWhatsAppRegistration = () => {
    const fullName = clientForm.fullName.trim();
    const phone = phoneFieldValueToDigits(clientForm.phone);

    if (!fullName || !phone) {
      setError('Informe o nome do cliente e um telefone válido para enviar o cadastro pelo WhatsApp.');
      return;
    }

    setSelectedClient({
      client_id: 0,
      full_name: fullName,
      phone,
    });
    setSendProductsToClient(false);
    setIncludeInsurance(false);
    setError(null);
    setStep(2);
  };

  const handleSubmit = async () => {
    if (!selectedClient || submitting) return;
    if (!selectedSellerId) {
      setError('Selecione o vendedor responsável antes de registrar a venda.');
      return;
    }
    if (!selectedSeller) {
      setError('Vendedor responsável inválido. Selecione outro vendedor.');
      return;
    }
    if (!selectedSeller.userId || !selectedSeller.phone) {
      setError('O vendedor selecionado não possui os dados completos. Escolha outro vendedor.');
      return;
    }
    if (!sendProductsToClient && !requiresWhatsAppRegistration && (!Number.isInteger(selectedClient.client_id) || selectedClient.client_id <= 0)) {
      setError('O cliente precisa estar salvo no banco antes de registrar uma venda presencial.');
      return;
    }
    if (products.length === 0) {
      setError('Selecione ao menos um produto.');
      return;
    }
    if (products.some((product) => product.stock <= 0)) {
      setError('Remova produtos sem estoque antes de registrar a venda.');
      return;
    }

    if (discountEnabled && !parsedDiscount) {
      setError(discountValidationError || 'Informe um desconto maior que zero.');
      return;
    }
    const discount = parsedDiscount;
    if (discount?.type === 'fixed' && discount.value >= manualSaleGrossTotal) {
      setError('O desconto fixo deve ser menor que o valor total da venda.');
      return;
    }

    let insuranceValue: number | undefined;
    if (includeInsurance) {
      try {
        insuranceValue = parseManualSaleInsuranceValue(insuranceValueInput);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Informe o valor do seguro.');
        return;
      }
    }

    let shippingValue = 0;
    if (sendProductsToClient) {
      try {
        shippingValue = parseManualSaleShippingValue(shippingValueInput);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Informe um valor de frete válido.');
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    try {
      const saleProducts: ManualCatalogProduct[] = products.map((product) => ({
        id: product.product_id,
        title: product.title,
        price: product.price,
        quantity: quantities[product.product_id] ?? 1,
      }));

      const deliveryAddress = sendProductsToClient
        ? {
            zipCode: clientForm.deliveryZipCode || clientForm.mainZipCode,
            street: deliverySameAsMain ? clientForm.mainStreet : clientForm.deliveryStreet,
            number: deliverySameAsMain ? clientForm.mainNumber : clientForm.deliveryNumber,
            complement: deliverySameAsMain ? clientForm.mainComplement : clientForm.deliveryComplement,
            neighborhood: deliverySameAsMain ? clientForm.mainNeighborhood : clientForm.deliveryNeighborhood,
            city: deliverySameAsMain ? clientForm.city : clientForm.deliveryCity,
            state: deliverySameAsMain ? clientForm.state : clientForm.deliveryState,
          }
        : undefined;

      if (
        sendProductsToClient
        && requiresWhatsAppRegistration
        && !isCompleteManualSaleAddress(deliveryAddress)
      ) {
        setError('Conclua o cadastro com um endereço de entrega antes de ativar o Melhor Envio.');
        return;
      }

      const idempotencyKey = inPersonSaleIdempotencyKey.current || createManualSaleIdempotencyKey();
      inPersonSaleIdempotencyKey.current = idempotencyKey;

      const saleOptions = {
        clientId: selectedClient.client_id,
        clientName: selectedClient.full_name,
        includeInsurance,
        insuranceValue,
        shippingValue,
        discount,
        includeDelivery: sendProductsToClient,
        deliveryType: sendProductsToClient ? ('melhor_envio' as const) : undefined,
        deliveryAddress,
        carrier: sendProductsToClient ? selectedCarrier : null,
        saleOrderId: undefined,
        paymentId: undefined,
        idempotencyKey,
        sellerId: selectedSeller.id,
        sellerUserId: selectedSeller.userId,
        sellerName: selectedSeller.name,
        sellerPhone: selectedSeller.phone,
      };

      if (sendProductsToClient || requiresWhatsAppRegistration) {
        await registerManualSaleWithFreight(saleProducts, selectedClient.phone, saleOptions);
      } else {
        await registerManualSale(saleProducts, selectedClient.phone, {
          ...saleOptions,
          idempotencyKey,
          includeDelivery: false,
          deliveryType: undefined,
          deliveryAddress: undefined,
        });
      }

      inPersonSaleIdempotencyKey.current = '';
      toast.success('Venda manual registrada', {
        description: sendProductsToClient
          ? 'O envio pelo Melhor Envio foi solicitado.'
          : 'A venda foi salva sem envio.',
      });
      onComplete();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível registrar a venda manual.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={() => {
        if (!submitting && !savingClient) onClose();
      }}
      title="Registrar venda manual"
      panelClassName="manual-sale-dialog max-w-none border-[#2a4058] bg-[rgba(8,14,24,0.98)]"
    >
      <div className="space-y-5 sm:space-y-6">
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.07] bg-white/[0.02] p-1">
          {[
            { number: 1 as const, label: 'Cliente', icon: UserCheck },
            { number: 2 as const, label: 'Venda', icon: ShoppingBag },
          ].map((item) => {
            const Icon = item.icon;
            const active = step === item.number;
            const complete = item.number === 1 && step === 2;
            return (
              <div
                key={item.number}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-primary/15 text-primary'
                    : complete
                      ? 'text-emerald-300'
                      : 'text-text-secondary/55'
                }`}
              >
                {complete ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                {item.number}. {item.label}
              </div>
            );
          })}
        </div>

        {step === 1 ? (
          <div className="space-y-4 sm:space-y-5">
            <div>
              <h4 className="text-sm font-semibold text-[#edf4ff]">Quem está comprando?</h4>
              <p className="mt-0.5 text-xs text-text-secondary">
                Selecione um cadastro para liberar a venda.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => { setClientMode('existing'); setError(null); }}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
                  clientMode === 'existing'
                    ? 'bg-primary/15 text-primary shadow-sm'
                    : 'text-text-secondary hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                Buscar cliente
              </button>
              <button
                type="button"
                onClick={() => { setClientMode('create'); setSelectedClient(null); setError(null); setShowAdditionalClientDetails(true); }}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
                  clientMode === 'create'
                    ? 'bg-primary/15 text-primary shadow-sm'
                    : 'text-text-secondary hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Novo cliente
              </button>
              <button
                type="button"
                onClick={() => { setClientMode('whatsapp'); setSelectedClient(null); setError(null); }}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
                  clientMode === 'whatsapp'
                    ? 'bg-primary/15 text-primary shadow-sm'
                    : 'text-text-secondary hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <img src={whatsappLogo} alt="" className="h-3.5 w-3.5" />
                Enviar cadastro
              </button>
            </div>

            {clientMode === 'existing' ? (
              <div className="space-y-3">
                {selectedClient ? (
                  <div className="flex items-center gap-3 rounded-xl border border-emerald-400/30 bg-emerald-500/[0.07] p-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/15 text-sm font-bold text-emerald-300">
                      {selectedClient.full_name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#eef7f2]">{selectedClient.full_name}</p>
                      <p className="text-xs text-text-secondary">{formatPhoneDisplay(selectedClient.phone)}</p>
                    </div>
                    <span className="hidden items-center gap-1 text-[11px] font-semibold text-emerald-300 sm:flex">
                      <Check className="h-3.5 w-3.5" /> Confirmado
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedClient(null)}
                      className="rounded-lg p-1.5 text-text-secondary hover:bg-white/5 hover:text-white"
                      aria-label="Trocar cliente"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
                      <input
                        className={`${inputClassName} pl-10`}
                        value={clientSearch}
                        onChange={(event) => setClientSearch(event.target.value)}
                        placeholder="Digite o nome ou telefone do cliente"
                        autoFocus
                      />
                    </div>
                    <div className="max-h-52 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.015]">
                      {loadingClients ? (
                        <div className="px-5 py-7 text-center">
                          <ButtonSpinner className="mx-auto text-primary" />
                          <p className="mt-3 text-sm text-text-secondary">Buscando clientes...</p>
                        </div>
                      ) : filteredClients.length > 0 ? (
                        filteredClients.map((client, index) => (
                          <button
                            key={`${client.client_id}-${client.phone}`}
                            type="button"
                            onClick={() => { setSelectedClient(client); setError(null); }}
                            className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-white/[0.04] ${
                              index < filteredClients.length - 1 ? 'border-b border-white/[0.05]' : ''
                            }`}
                          >
                            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-[11px] font-semibold text-[#aac0d9]">
                              {client.full_name.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-[#dce8f8]">{client.full_name}</p>
                              <p className="text-xs text-text-secondary">{formatPhoneDisplay(client.phone)}</p>
                            </div>
                          </button>
                        ))
                      ) : (
                        <div className="px-5 py-7 text-center">
                          <p className="text-sm text-text-secondary">Nenhum cadastro encontrado.</p>
                          <button
                            type="button"
                            onClick={() => {
                              setClientMode('create');
                              setClientForm((current) => ({
                                ...current,
                                phone: phoneDigitsToFieldValue(clientSearch),
                              }));
                            }}
                            className="mt-2 text-sm font-semibold text-primary hover:text-primary-dark"
                          >
                            Cadastrar cliente no sistema
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            ) : clientMode === 'whatsapp' ? (
              <div className="space-y-4 rounded-xl border border-primary/25 bg-primary/[0.05] p-4 sm:p-5">
                <div>
                  <h5 className="text-sm font-semibold text-[#e5eef9]">Pedido com cadastro pelo WhatsApp</h5>
                  <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                    O backend verifica o cadastro antes de enviar as orientações ao cliente. O Melhor Envio só será liberado após o endereço estar completo.
                  </p>
                </div>
                <div className="space-y-6">
                  <label className="block">
                    <span className={labelClassName}>Nome do cliente *</span>
                    <input
                      className={inputClassName}
                      value={clientForm.fullName}
                      onChange={(event) => updateClientForm('fullName', event.target.value)}
                      placeholder="Nome do cliente"
                    />
                  </label>
                  <label className="block">
                    <span className={labelClassName}>Telefone com DDI e DDD *</span>
                    <span className="mt-1 block text-xs text-[#8fa5bb]" aria-live="polite">
                      {getPhoneFieldFeedback(clientForm.phone)}
                    </span>
                    <PhoneNumberField
                      value={clientForm.phone}
                      onChange={(value) => updateClientForm('phone', value)}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={goToSaleWithWhatsAppRegistration}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background transition hover:bg-primary-dark"
                >
                  Enviar cadastro ao cliente <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <h5 className="text-sm font-semibold text-[#e5eef9]">Dados essenciais</h5>
                    <p className="mt-0.5 text-xs text-text-secondary">Preencha somente o necessário para liberar a venda.</p>
                  </div>
                  <span className="shrink-0 rounded-full border border-primary/20 bg-primary/[0.08] px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-primary">Obrigatórios</span>
                </div>
                <div className="grid gap-3 min-[430px]:grid-cols-2">
                  <label className="min-[430px]:col-span-2">
                    <span className={labelClassName}>Nome completo *</span>
                    <input
                      className={inputClassName}
                      value={clientForm.fullName}
                      onChange={(event) => updateClientForm('fullName', event.target.value)}
                      placeholder="Nome completo do cliente"
                    />
                  </label>
                  <label>
                    <span className={labelClassName}>Telefone com DDI e DDD *</span>
                    <span className="mt-1 block text-xs text-[#8fa5bb]" aria-live="polite">
                      {getPhoneFieldFeedback(clientForm.phone)}
                    </span>
                    <PhoneNumberField
                      value={clientForm.phone}
                      onChange={(value) => updateClientForm('phone', value)}
                    />
                  </label>
                  <div>
                    <span className={labelClassName}>Vendedor responsável *</span>
                    <span className="invisible mt-1 block text-xs text-[#8fa5bb]" aria-hidden="true">
                      Espaço reservado para alinhamento.
                    </span>
                    <SelectDropdown
                      value={clientForm.sellerId}
                      options={sellerOptions}
                      placeholder="Nenhum vendedor disponível"
                      ariaLabel="Selecionar vendedor responsável"
                      disabled={sellerOptions.length === 0}
                      onChange={(value) => updateClientForm('sellerId', value)}
                    />
                  </div>
                  <div className="min-[430px]:col-span-2">
                    <span className={labelClassName}>Estado *</span>
                    <SelectDropdown
                      value={clientForm.state}
                      options={stateOptions}
                      placeholder="Selecione o estado"
                      ariaLabel="Selecionar estado"
                      searchable
                      searchPlaceholder="Buscar estado..."
                      onChange={selectState}
                    />
                  </div>
                  <div className="min-[430px]:col-span-2">
                    <span className={labelClassName}>Cidade *</span>
                    <SelectDropdown
                      value={clientForm.city}
                      options={municipalityOptions}
                      placeholder={clientForm.state ? 'Selecione a cidade' : 'Escolha primeiro o estado'}
                      ariaLabel="Selecionar cidade"
                      disabled={!clientForm.state || Boolean(municipalitiesError)}
                      loading={loadingMunicipalities}
                      loadingLabel={selectedState ? `Buscando cidades de ${selectedState.name}…` : 'Carregando cidades...'}
                      searchable
                      searchPlaceholder="Buscar cidade..."
                      emptyMessage="Nenhuma cidade encontrada."
                      onChange={(value) => updateClientForm('city', value)}
                    />
                    {loadingMunicipalities && selectedState ? (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-primary/85" aria-live="polite">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span>Consultando municípios oficiais do IBGE.</span>
                      </div>
                    ) : null}
                    {!loadingMunicipalities && !municipalitiesError && selectedState && municipalities.length > 0 ? (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-emerald-300/90">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{municipalities.length.toLocaleString('pt-BR')} cidades disponíveis em {selectedState.name}.</span>
                      </div>
                    ) : null}
                    {municipalitiesError && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-rose-400/15 bg-rose-500/[0.06] px-2.5 py-2 text-[11px] text-rose-200">
                        <span className="min-w-0 leading-4">{municipalitiesError}</span>
                        <button
                          type="button"
                          onClick={() => setMunicipalitiesRequest((current) => current + 1)}
                          className="shrink-0 font-semibold text-[#8fd2ff] hover:text-white"
                        >
                          Tentar novamente
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.015]">
                  <button
                    type="button"
                    onClick={() => setShowAdditionalClientDetails((current) => !current)}
                    aria-expanded={showAdditionalClientDetails}
                    aria-controls="additional-client-details"
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-3 text-left transition hover:bg-white/[0.025]"
                  >
                    <span>
                      <span className="block text-sm font-semibold text-[#e5eef9]">Adicionar dados complementares</span>
                      <span className="mt-0.5 block text-[11px] text-text-secondary">CPF, nascimento, origem, endereços e observações. Todos obrigatórios.</span>
                    </span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-[#9db0c7] transition-transform ${showAdditionalClientDetails ? 'rotate-180' : ''}`} />
                  </button>

                  {showAdditionalClientDetails && (
                    <div id="additional-client-details" className="grid gap-3 border-t border-white/[0.07] p-3.5 min-[430px]:grid-cols-2">
                  <label>
                    <span className={labelClassName}>CPF *</span>
                    <input
                      className={inputClassName}
                      value={clientForm.cpf}
                      onChange={(event) => updateClientForm('cpf', formatCpfBR(event.target.value))}
                      inputMode="numeric"
                      placeholder="000.000.000-00"
                    />
                  </label>
                  <label>
                    <span className={labelClassName}>E-mail *</span>
                    <input
                      className={inputClassName}
                      value={clientForm.email}
                      onChange={(event) => updateClientForm('email', event.target.value)}
                      type="email"
                      placeholder="cliente@exemplo.com"
                    />
                  </label>

                  <label>
                    <span className={labelClassName}>Data de nascimento *</span>
                    <input
                      className={inputClassName}
                      value={clientForm.birthDate}
                      onChange={(event) => updateClientForm('birthDate', formatDateInputBR(event.target.value))}
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="dd/mm/aaaa"
                    />
                  </label>

                  <div>
                    <span className={labelClassName}>Origem do contato *</span>
                    <SelectDropdown
                      value={clientForm.contactSource}
                      options={contactSourceOptions}
                      placeholder="Selecione a origem"
                      ariaLabel="Selecionar origem do contato"
                      onChange={(value) => updateClientForm('contactSource', value)}
                    />
                  </div>

                  <section className="space-y-3 rounded-xl border border-white/[0.08] bg-white/[0.015] p-3.5 min-[430px]:col-span-2">
                    <div>
                      <h5 className="text-sm font-semibold text-[#e5eef9]">Endereço principal</h5>
                      <p className="mt-0.5 text-[11px] text-text-secondary">Use o CEP para preencher os dados automaticamente.</p>
                    </div>

                    <label>
                      <span className={labelClassName}>CEP *</span>
                      <div className="flex gap-2">
                        <input
                          className={inputClassName}
                          value={clientForm.mainZipCode}
                          onChange={(event) => updateClientForm('mainZipCode', formatZipCodeBR(event.target.value))}
                          inputMode="numeric"
                          maxLength={9}
                          placeholder="00000-000"
                        />
                        <button
                          type="button"
                          onClick={() => void lookupAddressByCep('main')}
                          disabled={addressLookup.mainLoading || !isValidZipCodeBR(clientForm.mainZipCode)}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-[#b7c7d8] transition hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-45"
                          aria-label="Consultar CEP principal"
                        >
                          {addressLookup.mainLoading ? <ButtonSpinner className="text-primary" /> : <Search className="h-4 w-4" />}
                        </button>
                      </div>
                      {addressLookup.mainError ? <p className="mt-1.5 text-[11px] text-rose-300">{addressLookup.mainError}</p> : null}
                    </label>

                    <label>
                      <span className={labelClassName}>Rua *</span>
                      <input className={inputClassName} value={clientForm.mainStreet} onChange={(event) => updateClientForm('mainStreet', event.target.value)} placeholder="Rua, avenida ou logradouro" />
                    </label>
                    <label>
                      <span className={labelClassName}>Número *</span>
                      <input className={inputClassName} value={clientForm.mainNumber} onChange={(event) => updateClientForm('mainNumber', event.target.value)} placeholder="Número" />
                    </label>
                    <label>
                      <span className={labelClassName}>Bairro *</span>
                      <input className={inputClassName} value={clientForm.mainNeighborhood} onChange={(event) => updateClientForm('mainNeighborhood', event.target.value)} placeholder="Bairro" />
                    </label>
                    <label>
                      <span className={labelClassName}>Complemento *</span>
                      <input className={inputClassName} value={clientForm.mainComplement} onChange={(event) => updateClientForm('mainComplement', event.target.value)} placeholder="Apartamento, bloco, referência" />
                    </label>
                  </section>

                  <section className="space-y-3 rounded-xl border border-white/[0.08] bg-white/[0.015] p-3.5 min-[430px]:col-span-2">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h5 className="text-sm font-semibold text-[#e5eef9]">Endereço de entrega</h5>
                        <p className="mt-0.5 text-[11px] text-text-secondary">Informe outro endereço apenas se for diferente do principal.</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeliverySameAsMain((current) => !current)}
                        className={`mt-0.5 h-5 w-9 shrink-0 rounded-full p-0.5 transition ${deliverySameAsMain ? 'bg-primary' : 'bg-white/15'}`}
                        aria-pressed={deliverySameAsMain}
                        aria-label="Usar endereço principal para entrega"
                      >
                        <span className={`block h-4 w-4 rounded-full bg-white transition ${deliverySameAsMain ? 'translate-x-4' : ''}`} />
                      </button>
                    </div>
                    <p className="text-xs font-medium text-[#bcd0e5]">{deliverySameAsMain ? 'Usando o endereço principal para entrega.' : 'Preencha o endereço de entrega abaixo.'}</p>

                    {!deliverySameAsMain && (
                      <div className="space-y-3">
                        <label>
                          <span className={labelClassName}>CEP de entrega *</span>
                          <div className="flex gap-2">
                            <input
                              className={inputClassName}
                              value={clientForm.deliveryZipCode}
                              onChange={(event) => updateClientForm('deliveryZipCode', formatZipCodeBR(event.target.value))}
                              inputMode="numeric"
                              maxLength={9}
                              placeholder="00000-000"
                            />
                            <button
                              type="button"
                              onClick={() => void lookupAddressByCep('delivery')}
                              disabled={addressLookup.deliveryLoading || !isValidZipCodeBR(clientForm.deliveryZipCode)}
                              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-[#b7c7d8] transition hover:border-primary/50 hover:text-primary disabled:cursor-not-allowed disabled:opacity-45"
                              aria-label="Consultar CEP de entrega"
                            >
                              {addressLookup.deliveryLoading ? <ButtonSpinner className="text-primary" /> : <Search className="h-4 w-4" />}
                            </button>
                          </div>
                          {addressLookup.deliveryError ? <p className="mt-1.5 text-[11px] text-rose-300">{addressLookup.deliveryError}</p> : null}
                        </label>
                        <label><span className={labelClassName}>Rua *</span><input className={inputClassName} value={clientForm.deliveryStreet} onChange={(event) => updateClientForm('deliveryStreet', event.target.value)} placeholder="Rua, avenida ou logradouro" /></label>
                        <label><span className={labelClassName}>Número *</span><input className={inputClassName} value={clientForm.deliveryNumber} onChange={(event) => updateClientForm('deliveryNumber', event.target.value)} placeholder="Número" /></label>
                        <label><span className={labelClassName}>Bairro *</span><input className={inputClassName} value={clientForm.deliveryNeighborhood} onChange={(event) => updateClientForm('deliveryNeighborhood', event.target.value)} placeholder="Bairro" /></label>
                        <label><span className={labelClassName}>Cidade *</span><input className={inputClassName} value={clientForm.deliveryCity} onChange={(event) => updateClientForm('deliveryCity', event.target.value)} placeholder="Cidade" /></label>
                        <label><span className={labelClassName}>UF *</span><input className={inputClassName} value={clientForm.deliveryState} onChange={(event) => updateClientForm('deliveryState', event.target.value.toUpperCase().slice(0, 2))} maxLength={2} placeholder="SP" /></label>
                        <label><span className={labelClassName}>Complemento *</span><input className={inputClassName} value={clientForm.deliveryComplement} onChange={(event) => updateClientForm('deliveryComplement', event.target.value)} placeholder="Apartamento, bloco, referência" /></label>
                      </div>
                    )}
                  </section>

                  <label className="min-[430px]:col-span-2">
                    <span className={labelClassName}>Observações *</span>
                    <textarea
                      className={`${inputClassName} min-h-24 resize-y`}
                      value={clientForm.notes}
                      onChange={(event) => updateClientForm('notes', event.target.value)}
                      placeholder="Observações comerciais e operacionais"
                    />
                  </label>
                    </div>
                  )}
                </div>
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => void handleCreateClient()}
                    disabled={savingClient}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background transition hover:bg-primary-dark disabled:opacity-60"
                  >
                    {savingClient ? <ButtonSpinner /> : <UserPlus className="h-4 w-4" />}
                    {savingClient ? 'Salvando cadastro...' : 'Salvar e continuar'}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p className="rounded-xl border border-rose-400/30 bg-rose-500/[0.08] px-4 py-3 text-sm text-rose-200">{error}</p>
            )}

            {clientMode === 'existing' ? (
              <div className="border-t border-white/[0.07] pt-4 sm:pt-5">
                <button
                  type="button"
                  onClick={goToSale}
                  disabled={!selectedClient}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-background transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Configurar venda <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.05] p-3">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <UserCheck className="h-5 w-5 shrink-0 text-emerald-300" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#e9f7ef]">{selectedClient?.full_name}</p>
                  <p className="text-xs text-text-secondary">{formatPhoneDisplay(selectedClient?.phone ?? '')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-xs font-semibold text-emerald-300 hover:text-emerald-200"
              >
                Trocar cliente
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-4">
                <section>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-[0.09em] text-[#9db0c7]">Vendedor responsável</h4>
                  <div className="rounded-xl border border-white/10 bg-white/[0.015] p-3.5">
                    <SelectDropdown
                      value={selectedSellerId}
                      options={sellerOptions}
                      placeholder="Selecione o vendedor responsável"
                      ariaLabel="Selecionar vendedor responsável"
                      disabled={sellerOptions.length === 0}
                      onChange={setSelectedSellerId}
                    />
                  </div>
                </section>
                <section>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-[0.09em] text-[#9db0c7]">Produtos</h4>
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.015]">
                    {products.map((product, index) => {
                      const quantity = quantities[product.product_id] ?? 1;
                      const maxQuantity = Math.max(1, product.stock || 1);
                      return (
                        <div
                          key={product.product_id}
                          className={`flex items-center gap-3 px-3 py-2.5 ${index < products.length - 1 ? 'border-b border-white/[0.05]' : ''}`}
                        >
                          {product.image_link ? (
                            <img src={product.image_link} alt="" className="h-10 w-10 rounded-lg object-contain" />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/5"><Package className="h-4 w-4 text-text-secondary" /></div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-[#e2edf9]">{product.title}</p>
                            <p className="text-xs text-text-secondary">{formatCurrency(parsePrice(product.price))} · {product.stock} em estoque</p>
                          </div>
                          <div className="flex items-center rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
                            <button type="button" onClick={() => changeQuantity(product, -1)} disabled={quantity <= 1} className="rounded-md p-1.5 text-text-secondary hover:bg-white/5 hover:text-white disabled:opacity-30" aria-label={`Diminuir ${product.title}`}><Minus className="h-3.5 w-3.5" /></button>
                            <span className="w-7 text-center text-sm font-semibold tabular-nums">{quantity}</span>
                            <button type="button" onClick={() => changeQuantity(product, 1)} disabled={quantity >= maxQuantity} className="rounded-md p-1.5 text-text-secondary hover:bg-white/5 hover:text-white disabled:opacity-30" aria-label={`Aumentar ${product.title}`}><Plus className="h-3.5 w-3.5" /></button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-[0.09em] text-[#9db0c7]">Opções da venda</h4>
                  <button
                    type="button"
                    onClick={() => setIncludeInsurance((current) => !current)}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${includeInsurance ? 'border-emerald-400/35 bg-emerald-500/[0.07]' : 'border-white/10 bg-white/[0.02]'}`}
                  >
                    <ShieldCheck className={`h-5 w-5 ${includeInsurance ? 'text-emerald-300' : 'text-text-secondary'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#e5eef9]">Seguro da venda</p>
                      <p className="text-xs leading-relaxed text-text-secondary">Informe o valor exato que será cobrado pelo seguro.</p>
                    </div>
                    <span className={`h-5 w-9 rounded-full p-0.5 transition ${includeInsurance ? 'bg-emerald-500' : 'bg-white/15'}`}><span className={`block h-4 w-4 rounded-full bg-white transition ${includeInsurance ? 'translate-x-4' : ''}`} /></span>
                  </button>

                  {includeInsurance && (
                    <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.045] p-3">
                      <label>
                        <span className={labelClassName}>Valor do seguro *</span>
                        <div className="relative">
                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-emerald-300">R$</span>
                          <input
                            className={`${inputClassName} border-emerald-400/20 pl-9 focus:border-emerald-400/60 focus:ring-emerald-400/15`}
                            value={insuranceValueInput ? (Number(insuranceValueInput) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''}
                            onChange={(event) => setInsuranceValueInput(event.target.value.replace(/\D/g, ''))}
                            inputMode="decimal"
                            placeholder="0,00"
                            aria-describedby="insurance-base-help"
                          />
                        </div>
                      </label>
                      <p id="insurance-base-help" className="mt-2 text-[11px] leading-4 text-[#a9c9b6]">
                        Este valor será enviado diretamente como o valor do seguro.
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSendProductsToClient((current) => {
                        if (current) {
                          setShippingValueInput('');
                        }
                        return !current;
                      });
                      setError(null);
                    }}
                    disabled={requiresWhatsAppRegistration}
                    aria-pressed={sendProductsToClient}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 ${sendProductsToClient ? 'border-primary/35 bg-primary/[0.07]' : 'border-white/10 bg-white/[0.02]'}`}
                  >
                    <Send className={`h-5 w-5 ${sendProductsToClient ? 'text-primary' : 'text-text-secondary'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#e5eef9]">Enviar pelo Melhor Envio</p>
                      <p className="text-xs text-text-secondary">
                        {requiresWhatsAppRegistration
                          ? 'Conclua o cadastro e o endereço do cliente antes de gerar o envio.'
                          : 'Gere o envio pelo Melhor Envio somente quando houver frete.'}
                      </p>
                    </div>
                    <span className={`h-5 w-9 rounded-full p-0.5 transition ${sendProductsToClient ? 'bg-primary' : 'bg-white/15'}`}><span className={`block h-4 w-4 rounded-full bg-white transition ${sendProductsToClient ? 'translate-x-4' : ''}`} /></span>
                  </button>
                  {sendProductsToClient && (
                    <div className="rounded-xl border border-primary/20 bg-primary/[0.04] p-3">
                      <label className="block">
                        <span className={labelClassName}>Valor do frete *</span>
                        <div className="relative">
                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-primary">R$</span>
                          <input
                            className={`${inputClassName} border-primary/20 pl-9 focus:border-primary/60 focus:ring-primary/15 ${shippingValidationError ? 'border-rose-400/60' : ''}`}
                            value={shippingValueInput ? (Number(shippingValueInput) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''}
                            onChange={(event) => {
                              setShippingValueInput(event.target.value.replace(/\D/g, ''));
                              setError(null);
                            }}
                            inputMode="decimal"
                            placeholder="0,00"
                            aria-invalid={Boolean(shippingValidationError)}
                            aria-describedby={shippingValidationError ? 'manual-sale-shipping-error' : undefined}
                          />
                        </div>
                      </label>
                      {shippingValidationError ? (
                        <p id="manual-sale-shipping-error" className="mt-2 text-xs text-rose-300">{shippingValidationError}</p>
                      ) : (
                        <p className="mt-2 text-[11px] text-[#9ec5df]">Informe o valor cobrado pelo envio.</p>
                      )}
                      <div className="mt-3" role="radiogroup" aria-label="Transportadora">
                        <span className={labelClassName}>Transportadora</span>
                        <div className="grid grid-cols-3 gap-2">
                          {CARRIERS.map((carrier) => {
                            const active = selectedCarrier === carrier;
                            return (
                              <button
                                key={carrier}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => { setCarrierOverride(carrier); setError(null); }}
                                className={`flex flex-col items-center gap-0.5 rounded-xl border px-2 py-2 text-xs font-semibold transition ${active ? 'border-primary/60 bg-primary/15 text-[#e5eef9]' : 'border-white/10 bg-white/[0.02] text-text-secondary hover:border-primary/30'}`}
                              >
                                <span className="inline-flex items-center gap-1.5"><Truck className="h-3.5 w-3.5" />{CARRIER_LABELS[carrier]}</span>
                                {suggestedCarrier === carrier && <span className="text-[10px] font-medium text-primary">Regra {destinationState}</span>}
                              </button>
                            );
                          })}
                        </div>
                        <p className="mt-2 text-[11px] text-[#9ec5df]">
                          {suggestedCarrier
                            ? `Pré-selecionada pela regra do estado (${destinationState}).`
                            : 'Sem UF de entrega: sem escolha, vale a regra do estado do cadastro.'}
                          {selectedCarrier === 'loggi' ? ' Sem cotação da Loggi, vai pelos Correios.' : ''}
                          {selectedCarrier === 'jadlog' ? ' Sem cotação da Jadlog, a etiqueta não é gerada.' : ''}
                        </p>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => { setDiscountEnabled((current) => !current); setError(null); }}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${discountEnabled ? 'border-violet-400/35 bg-violet-500/[0.07]' : 'border-white/10 bg-white/[0.02]'}`}
                  >
                    <Tag className={`h-5 w-5 ${discountEnabled ? 'text-violet-300' : 'text-text-secondary'}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#e5eef9]">Desconto opcional</p>
                      <p className="text-xs text-text-secondary">Aplicado sobre produtos, seguro e frete.</p>
                    </div>
                    <span className={`h-5 w-9 rounded-full p-0.5 transition ${discountEnabled ? 'bg-violet-500' : 'bg-white/15'}`}><span className={`block h-4 w-4 rounded-full bg-white transition ${discountEnabled ? 'translate-x-4' : ''}`} /></span>
                  </button>

                  {discountEnabled && (
                    <div className="grid gap-2 rounded-xl border border-violet-400/20 bg-violet-500/[0.04] p-3 sm:grid-cols-[180px_1fr]">
                      <div className="flex rounded-lg border border-white/10 bg-white/[0.03] p-1">
                        <button type="button" onClick={() => { setDiscountType('fixed'); setDiscountValue(''); }} className={`flex-1 rounded-md py-2 text-xs font-semibold ${discountType === 'fixed' ? 'bg-violet-500/20 text-violet-200' : 'text-text-secondary'}`}>R$ Fixo</button>
                        <button type="button" onClick={() => { setDiscountType('percentage'); setDiscountValue(''); }} className={`flex-1 rounded-md py-2 text-xs font-semibold ${discountType === 'percentage' ? 'bg-violet-500/20 text-violet-200' : 'text-text-secondary'}`}>% Percentual</button>
                      </div>
                      <div className="relative">
                        {discountType === 'fixed' ? <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-violet-300">R$</span> : <Percent className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-violet-300" />}
                        <input
                          className={`${inputClassName} pl-9 ${discountValidationError ? 'border-rose-400/60 focus:border-rose-400 focus:ring-rose-400/15' : ''}`}
                          value={discountType === 'fixed' && discountValue ? (Number(discountValue) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : discountValue}
                          onChange={(event) => {
                            const nextValue = discountType === 'fixed'
                              ? event.target.value.replace(/\D/g, '')
                              : normalizeManualPercentageInput(event.target.value);
                            setDiscountValue(nextValue);
                            setError(null);
                          }}
                          inputMode="decimal"
                          placeholder={discountType === 'fixed' ? '0,00' : 'Ex.: 10'}
                          aria-invalid={Boolean(discountValidationError)}
                          aria-describedby={discountValidationError ? 'manual-sale-discount-error' : undefined}
                        />
                      </div>
                      {discountValidationError ? (
                        <p id="manual-sale-discount-error" className="sm:col-span-2 text-xs text-rose-300">
                          {discountValidationError}
                        </p>
                      ) : (
                        <p className="sm:col-span-2 text-[11px] text-[#baa8d9]">
                          {discountType === 'percentage'
                            ? 'Percentual entre 0 e 100%, aplicado sobre o valor total.'
                            : 'Valor fixo descontado do valor total.'}
                        </p>
                      )}
                    </div>
                  )}
                </section>
              </div>

              <aside className="rounded-xl border border-white/10 bg-[#0c1623] p-4 sm:p-5">
                <h4 className="text-base font-semibold text-[#edf4ff]">Resumo</h4>
                <dl className="mt-4 space-y-3.5 text-base">
                  <div className="flex justify-between gap-3 text-text-secondary"><dt className="font-semibold">Subtotal</dt><dd className="font-semibold tabular-nums text-[#dce8f8]">{formatCurrency(totals.subtotal)}</dd></div>
                  <div className="flex justify-between gap-3 text-text-secondary"><dt className="font-semibold">Seguro</dt><dd className="font-semibold tabular-nums text-emerald-300">{formatCurrency(insuranceValuePreview ?? 0)}</dd></div>
                  <div className="flex justify-between gap-3 text-text-secondary"><dt className="font-semibold">Frete</dt><dd className="font-semibold tabular-nums text-primary">{shippingValidationError ? 'Valor inválido' : formatCurrency(shippingValuePreview)}</dd></div>
                  <div className="flex justify-between gap-3 text-text-secondary"><dt className="font-semibold">Desconto</dt><dd className="font-semibold tabular-nums text-violet-300">{hasInvalidDiscount ? 'Valor inválido' : `− ${formatCurrency(manualSaleDiscount)}`}</dd></div>
                  <div className="flex items-end justify-between gap-3 border-t border-white/10 pt-4">
                    <dt className="text-base font-bold text-[#edf4ff]">Valor final</dt>
                    <dd className="text-2xl font-bold tabular-nums text-primary">{formatCurrency(manualSaleGrandTotal)}</dd>
                  </div>
                </dl>
              </aside>
            </div>

            {error && (
              <p className="rounded-xl border border-rose-400/30 bg-rose-500/[0.08] px-4 py-3 text-sm text-rose-200">{error}</p>
            )}

            <div className="sticky -bottom-6 z-10 -mx-1 flex gap-2 border-t border-white/[0.07] bg-[rgba(8,14,24,0.96)] px-1 pb-1 pt-3 backdrop-blur-xl">
              <button type="button" onClick={() => setStep(1)} disabled={submitting} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 text-[#cbd8e8] hover:bg-white/5 disabled:opacity-50" aria-label="Voltar"><ArrowLeft className="h-4 w-4" /></button>
              <button type="button" onClick={() => void handleSubmit()} disabled={submitting || !selectedClient || hasInvalidDiscount || Boolean(shippingValidationError)} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_24px_rgba(63,169,245,0.24)] transition hover:bg-primary-dark disabled:opacity-50">
                {submitting ? <ButtonSpinner /> : <ShoppingBag className="h-4 w-4" />}
                {submitting ? 'Registrando venda...' : 'Registrar venda manual'}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

export default ManualSaleDialog;
