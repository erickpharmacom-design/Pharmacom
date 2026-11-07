import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import SalePaymentSection from './SalePaymentSection';
import { getSalePaymentOptions } from '@/services/receivables.service';
import { chargeFor, defaultAccountFor, draftProblem, feePctFor, toTermsBody, type SalePaymentDraft } from '@/pages/finance/salePayment';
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
  ShoppingBag,
  Tag,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import whatsappLogo from '@/assets/icons/whatsapp.svg';
import ModalShell from '@/components/ui/ModalShell';
import Button from '@/components/ui/Button';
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
import CarrierPicker from '@/components/orders/CarrierPicker';
import { useStateCarriers } from '@/hooks/useStateCarriers';
import { suggestCarrier, type Carrier } from '@/utils/carrier';
import { getShippingRate } from '@/services/shipping.service';
import { GLASS_CARD, GLASS_INPUT } from '@/styles/glass';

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

const fieldClassName = `w-full px-3.5 text-sm text-text-primary placeholder:text-text-muted ${GLASS_INPUT}`;
const inputClassName = `${fieldClassName} h-11`;
const labelClassName = 'mb-1.5 block text-[13px] text-text-secondary';
const hintClassName = 'mt-1.5 block text-[12.5px] text-text-secondary';
const errorHintClassName = 'mt-1.5 text-[12.5px] text-danger';

// Rodapé do modal sempre visível: compensa o padding da área de rolagem do ModalShell
// (o ! na margem vence o margin-bottom: 0 que o space-y do pai aplica).
const STICKY_FOOTER =
  'sticky bottom-[calc(-1.25rem-env(safe-area-inset-bottom))] z-10 -mx-5 !mb-[calc(-1.25rem-env(safe-area-inset-bottom))] border-t border-white/[0.06] bg-background px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-3 sm:-bottom-6 sm:-mx-6 sm:!-mb-6 sm:px-6 sm:pb-6';

const Switch = ({ checked }: { checked: boolean }) => (
  <span className={`h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors ${checked ? 'bg-primary' : 'bg-white/15'}`} aria-hidden="true">
    <span className={`block h-4 w-4 rounded-full bg-[#fff] transition-transform ${checked ? 'translate-x-4' : ''}`} />
  </span>
);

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
  // Frete preenchido pela tabela (tela Envios) até a pessoa digitar outro valor.
  const [shippingTouched, setShippingTouched] = useState(false);
  const [shippingSuggestion, setShippingSuggestion] = useState<{ value: number; source: 'city' | 'state'; city: string } | null>(null);
  const [carrierOverride, setCarrierOverride] = useState<Carrier | null>(null);
  const [error, setErrorState] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Forma de pagamento (RN-20). Sem as opções (rota indisponível), a venda segue como antes.
  const paymentOptions = useQuery({ queryKey: ['finance', 'sale-payment-options'], queryFn: getSalePaymentOptions, enabled: open, staleTime: 5 * 60_000 });
  const [paymentDraft, setPaymentDraft] = useState<SalePaymentDraft>({ method: 'pix', accountId: null, installments: 1, dueDate: '' });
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

  // Transportadora: a do estado de entrega (tela Envios) já vem marcada; o usuário pode trocar.
  const destinationState = (
    (deliverySameAsMain ? clientForm.state : clientForm.deliveryState) || selectedClient?.state || ''
  ).trim().toUpperCase();
  const { map: configuredCarriers } = useStateCarriers();
  const suggestedCarrier = suggestCarrier(destinationState, configuredCarriers);
  const selectedCarrier = carrierOverride ?? suggestedCarrier;

  useEffect(() => {
    setCarrierOverride(null);
  }, [selectedClient, destinationState]);

  const destinationCity = (
    (deliverySameAsMain ? clientForm.city : clientForm.deliveryCity) || selectedClient?.city || ''
  ).trim();

  useEffect(() => {
    setShippingTouched(false);
  }, [selectedClient, destinationState, destinationCity]);

  // Frete da tabela para a cidade de entrega (ou do estado, se a cidade não estiver nela).
  useEffect(() => {
    if (!sendProductsToClient || !/^[A-Z]{2}$/.test(destinationState)) {
      setShippingSuggestion(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      getShippingRate(destinationState, destinationCity)
        .then((rate) => {
          if (cancelled) return;
          setShippingSuggestion(rate ? { value: rate.shippingValue, source: rate.source, city: destinationCity } : null);
        })
        .catch(() => {
          if (!cancelled) setShippingSuggestion(null);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sendProductsToClient, destinationState, destinationCity]);

  useEffect(() => {
    if (shippingSuggestion && !shippingTouched) setShippingValueInput(String(Math.round(shippingSuggestion.value * 100)));
  }, [shippingSuggestion, shippingTouched]);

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

  const paymentAccounts = paymentOptions.data?.accounts;
  useEffect(() => {
    if (!paymentAccounts) return;
    setPaymentDraft((current) =>
      current.method !== 'fiado' && current.accountId === null
        ? { ...current, accountId: defaultAccountFor(current.method, paymentAccounts) }
        : current
    );
  }, [paymentAccounts]);
  // Fiado só sem entrega: ligar a entrega volta para Pix.
  useEffect(() => {
    if (sendProductsToClient && paymentDraft.method === 'fiado') {
      setPaymentDraft({ method: 'pix', accountId: defaultAccountFor('pix', paymentAccounts ?? []), installments: 1, dueDate: '' });
    }
  }, [sendProductsToClient, paymentDraft.method, paymentAccounts]);
  const paymentFeePct = feePctFor(paymentOptions.data?.fees ?? [], paymentDraft);
  const paymentCharge = chargeFor(manualSaleGrandTotal, paymentFeePct);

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

    const paymentToday = paymentOptions.data?.today || new Date().toISOString().slice(0, 10);
    if (paymentOptions.data) {
      const problem = draftProblem(paymentDraft, { today: paymentToday, includeDelivery: sendProductsToClient });
      if (problem) {
        setError(problem);
        return;
      }
    }
    const paymentTerms = paymentOptions.data ? toTermsBody(paymentDraft) : null;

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
        paymentTerms,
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
        description: paymentTerms?.method === 'fiado'
          ? 'Fiado lançado em Contas a receber.'
          : sendProductsToClient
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

  const clientModes = [
    { mode: 'existing' as const, label: 'Buscar cliente', icon: <Search className="h-3.5 w-3.5" /> },
    { mode: 'create' as const, label: 'Novo cliente', icon: <UserPlus className="h-3.5 w-3.5" /> },
    { mode: 'whatsapp' as const, label: 'Enviar cadastro', icon: <img src={whatsappLogo} alt="" className="h-3.5 w-3.5" /> },
  ];

  const selectClientMode = (mode: 'existing' | 'create' | 'whatsapp') => {
    if (mode === 'existing') {
      setClientMode('existing');
      setError(null);
    } else if (mode === 'create') {
      setClientMode('create');
      setSelectedClient(null);
      setError(null);
      setShowAdditionalClientDetails(true);
    } else {
      setClientMode('whatsapp');
      setSelectedClient(null);
      setError(null);
    }
  };

  const errorAlert = error ? (
    <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">{error}</p>
  ) : null;

  return (
    <ModalShell
      open={open}
      onClose={() => {
        if (!submitting && !savingClient) onClose();
      }}
      title="Registrar venda manual"
      panelClassName="w-full bg-background sm:w-[min(900px,96vw)] lg:w-[min(1180px,94vw)]"
    >
      <div className="space-y-6">
        <ol className="flex items-center gap-3 text-[13px]" aria-label="Etapas">
          {[
            { number: 1 as const, label: 'Cliente' },
            { number: 2 as const, label: 'Venda' },
          ].map((item, index) => {
            const active = step === item.number;
            const complete = item.number === 1 && step === 2;
            return (
              <li key={item.number} className="flex items-center gap-3" aria-current={active ? 'step' : undefined}>
                {index > 0 ? <span className="h-px w-6 bg-line" aria-hidden="true" /> : null}
                <span
                  className={`flex items-center gap-2 ${
                    active ? 'font-medium text-text-primary' : complete ? 'text-ok' : 'text-text-muted'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums ${
                      active ? 'bg-primary text-background' : complete ? 'bg-ok/15 text-ok' : 'bg-white/[0.06] text-text-muted'
                    }`}
                  >
                    {complete ? <Check className="h-3 w-3" strokeWidth={3} /> : item.number}
                  </span>
                  {item.label}
                </span>
              </li>
            );
          })}
        </ol>

        {step === 1 ? (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h4 className="text-[15px] font-semibold text-text-primary">Quem está comprando?</h4>
                <p className="mt-0.5 text-[13px] text-text-secondary">
                  Selecione um cadastro para liberar a venda.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-1 sm:flex sm:items-center" role="radiogroup" aria-label="Como identificar o cliente">
                {clientModes.map((item) => (
                  <button
                    key={item.mode}
                    type="button"
                    role="radio"
                    aria-checked={clientMode === item.mode}
                    onClick={() => selectClientMode(item.mode)}
                    className={`inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-[13px] transition-colors sm:h-8 sm:px-3 ${
                      clientMode === item.mode
                        ? 'bg-white/[0.08] font-medium text-text-primary'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <span className="hidden shrink-0 sm:inline-flex">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {clientMode === 'existing' ? (
              <div className="space-y-2">
                {selectedClient ? (
                  <div className={`flex items-center gap-3 px-3.5 py-3 ${GLASS_CARD}`}>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ok/15 text-sm font-semibold text-ok">
                      {selectedClient.full_name.charAt(0).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-text-primary">{selectedClient.full_name}</p>
                      <p className="text-[12.5px] tabular-nums text-text-secondary">{formatPhoneDisplay(selectedClient.phone)}</p>
                    </div>
                    <span className="hidden items-center gap-1.5 text-[13px] text-ok sm:inline-flex">
                      <Check className="h-3.5 w-3.5" /> Confirmado
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      onClick={() => setSelectedClient(null)}
                      aria-label="Trocar cliente"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" />
                      <input
                        className={`${inputClassName} pl-9`}
                        value={clientSearch}
                        onChange={(event) => setClientSearch(event.target.value)}
                        placeholder="Digite o nome ou telefone do cliente"
                        aria-label="Buscar cliente por nome ou telefone"
                        autoFocus
                      />
                    </div>
                    <div className={`max-h-56 overflow-y-auto px-2 ${GLASS_CARD}`}>
                      {loadingClients ? (
                        <div className="flex items-center justify-center gap-2 py-8 text-sm text-text-secondary">
                          <ButtonSpinner className="text-primary" />
                          Buscando clientes…
                        </div>
                      ) : filteredClients.length > 0 ? (
                        <ul>
                          {filteredClients.map((client) => (
                            <li key={`${client.client_id}-${client.phone}`} className="border-b border-white/[0.06] last:border-b-0">
                              <button
                                type="button"
                                onClick={() => { setSelectedClient(client); setError(null); }}
                                className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
                              >
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-xs font-semibold text-text-secondary">
                                  {client.full_name.charAt(0).toUpperCase()}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm text-text-primary">{client.full_name}</span>
                                  <span className="block text-[12.5px] tabular-nums text-text-secondary">{formatPhoneDisplay(client.phone)}</span>
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="py-8 text-center">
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
                            className="mt-1.5 text-sm font-medium text-primary hover:underline"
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
              <div className="space-y-5">
                <div>
                  <h5 className="text-sm font-medium text-text-primary">Pedido com cadastro pelo WhatsApp</h5>
                  <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-text-secondary">
                    O backend verifica o cadastro antes de enviar as orientações ao cliente. O Melhor Envio só será liberado após o endereço estar completo.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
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
                    <PhoneNumberField
                      value={clientForm.phone}
                      onChange={(value) => updateClientForm('phone', value)}
                    />
                    <span className={hintClassName} aria-live="polite">
                      {getPhoneFieldFeedback(clientForm.phone)}
                    </span>
                  </label>
                </div>
                {errorAlert}
                <div className="flex justify-end border-t border-white/[0.06] pt-4">
                  <Button variant="primary" onClick={goToSaleWithWhatsAppRegistration} className="w-full sm:w-auto">
                    Enviar cadastro ao cliente <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <div>
                    <h5 className="text-sm font-medium text-text-primary">Dados essenciais</h5>
                    <p className="mt-0.5 text-[13px] text-text-secondary">Preencha somente o necessário para liberar a venda.</p>
                  </div>
                  <span className="text-[12.5px] text-text-muted">* obrigatório</span>
                </div>
                <div className="grid gap-4 min-[430px]:grid-cols-2">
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
                    <PhoneNumberField
                      value={clientForm.phone}
                      onChange={(value) => updateClientForm('phone', value)}
                    />
                    <span className={hintClassName} aria-live="polite">
                      {getPhoneFieldFeedback(clientForm.phone)}
                    </span>
                  </label>
                  <div>
                    <span className={labelClassName}>Vendedor responsável *</span>
                    <SelectDropdown
                      value={clientForm.sellerId}
                      options={sellerOptions}
                      placeholder="Nenhum vendedor disponível"
                      ariaLabel="Selecionar vendedor responsável"
                      disabled={sellerOptions.length === 0}
                      onChange={(value) => updateClientForm('sellerId', value)}
                    />
                  </div>
                  <div>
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
                  <div>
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
                      <p className={`${hintClassName} flex items-center gap-1.5`} aria-live="polite">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        Consultando municípios oficiais do IBGE.
                      </p>
                    ) : null}
                    {!loadingMunicipalities && !municipalitiesError && selectedState && municipalities.length > 0 ? (
                      <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-ok">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{municipalities.length.toLocaleString('pt-BR')} cidades disponíveis em {selectedState.name}.</span>
                      </p>
                    ) : null}
                    {municipalitiesError && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-danger/10 px-3 py-2 text-[12.5px] text-danger">
                        <span className="min-w-0 leading-4">{municipalitiesError}</span>
                        <button
                          type="button"
                          onClick={() => setMunicipalitiesRequest((current) => current + 1)}
                          className="shrink-0 font-medium text-primary hover:underline"
                        >
                          Tentar novamente
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="border-t border-white/[0.06]">
                  <button
                    type="button"
                    onClick={() => setShowAdditionalClientDetails((current) => !current)}
                    aria-expanded={showAdditionalClientDetails}
                    aria-controls="additional-client-details"
                    className="flex w-full items-center justify-between gap-3 py-3.5 text-left"
                  >
                    <span>
                      <span className="block text-sm font-medium text-text-primary">Dados complementares</span>
                      <span className="mt-0.5 block text-[12.5px] text-text-secondary">CPF, nascimento, origem, endereços e observações. Todos obrigatórios.</span>
                    </span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-text-secondary transition-transform ${showAdditionalClientDetails ? 'rotate-180' : ''}`} />
                  </button>

                  {showAdditionalClientDetails && (
                    <div id="additional-client-details" className="grid gap-4 pb-2 pt-1 min-[430px]:grid-cols-2">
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

                      <section className="grid gap-4 border-t border-white/[0.06] pt-5 min-[430px]:col-span-2 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <h5 className="text-sm font-medium text-text-primary">Endereço principal</h5>
                          <p className="mt-0.5 text-[12.5px] text-text-secondary">Use o CEP para preencher os dados automaticamente.</p>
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
                            <Button
                              variant="secondary"
                              iconOnly
                              onClick={() => void lookupAddressByCep('main')}
                              disabled={addressLookup.mainLoading || !isValidZipCodeBR(clientForm.mainZipCode)}
                              aria-label="Consultar CEP principal"
                            >
                              {addressLookup.mainLoading ? <ButtonSpinner className="text-primary" /> : <Search className="h-4 w-4" />}
                            </Button>
                          </div>
                          {addressLookup.mainError ? <p className={errorHintClassName}>{addressLookup.mainError}</p> : null}
                        </label>

                        <label className="sm:col-span-2">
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
                        <label className="sm:col-span-2">
                          <span className={labelClassName}>Complemento *</span>
                          <input className={inputClassName} value={clientForm.mainComplement} onChange={(event) => updateClientForm('mainComplement', event.target.value)} placeholder="Apartamento, bloco, referência" />
                        </label>
                      </section>

                      <section className="space-y-4 border-t border-white/[0.06] pt-5 min-[430px]:col-span-2">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h5 className="text-sm font-medium text-text-primary">Endereço de entrega</h5>
                            <p className="mt-0.5 text-[12.5px] text-text-secondary">
                              {deliverySameAsMain ? 'Usando o endereço principal para entrega.' : 'Preencha o endereço de entrega abaixo.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDeliverySameAsMain((current) => !current)}
                            className={`mt-0.5 h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors ${deliverySameAsMain ? 'bg-primary' : 'bg-white/15'}`}
                            aria-pressed={deliverySameAsMain}
                            aria-label="Usar endereço principal para entrega"
                          >
                            <span className={`block h-4 w-4 rounded-full bg-[#fff] transition-transform ${deliverySameAsMain ? 'translate-x-4' : ''}`} />
                          </button>
                        </div>

                        {!deliverySameAsMain && (
                          <div className="grid gap-4 sm:grid-cols-2">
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
                                <Button
                                  variant="secondary"
                                  iconOnly
                                  onClick={() => void lookupAddressByCep('delivery')}
                                  disabled={addressLookup.deliveryLoading || !isValidZipCodeBR(clientForm.deliveryZipCode)}
                                  aria-label="Consultar CEP de entrega"
                                >
                                  {addressLookup.deliveryLoading ? <ButtonSpinner className="text-primary" /> : <Search className="h-4 w-4" />}
                                </Button>
                              </div>
                              {addressLookup.deliveryError ? <p className={errorHintClassName}>{addressLookup.deliveryError}</p> : null}
                            </label>
                            <label className="sm:col-span-2"><span className={labelClassName}>Rua *</span><input className={inputClassName} value={clientForm.deliveryStreet} onChange={(event) => updateClientForm('deliveryStreet', event.target.value)} placeholder="Rua, avenida ou logradouro" /></label>
                            <label><span className={labelClassName}>Número *</span><input className={inputClassName} value={clientForm.deliveryNumber} onChange={(event) => updateClientForm('deliveryNumber', event.target.value)} placeholder="Número" /></label>
                            <label><span className={labelClassName}>Bairro *</span><input className={inputClassName} value={clientForm.deliveryNeighborhood} onChange={(event) => updateClientForm('deliveryNeighborhood', event.target.value)} placeholder="Bairro" /></label>
                            <label><span className={labelClassName}>Cidade *</span><input className={inputClassName} value={clientForm.deliveryCity} onChange={(event) => updateClientForm('deliveryCity', event.target.value)} placeholder="Cidade" /></label>
                            <label><span className={labelClassName}>UF *</span><input className={inputClassName} value={clientForm.deliveryState} onChange={(event) => updateClientForm('deliveryState', event.target.value.toUpperCase().slice(0, 2))} maxLength={2} placeholder="SP" /></label>
                            <label className="sm:col-span-2"><span className={labelClassName}>Complemento *</span><input className={inputClassName} value={clientForm.deliveryComplement} onChange={(event) => updateClientForm('deliveryComplement', event.target.value)} placeholder="Apartamento, bloco, referência" /></label>
                          </div>
                        )}
                      </section>

                      <label className="border-t border-white/[0.06] pt-5 min-[430px]:col-span-2">
                        <span className={labelClassName}>Observações *</span>
                        <textarea
                          className={`${fieldClassName} min-h-24 resize-y py-2.5`}
                          value={clientForm.notes}
                          onChange={(event) => updateClientForm('notes', event.target.value)}
                          placeholder="Observações comerciais e operacionais"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {errorAlert}

                <div className={`${STICKY_FOOTER} flex justify-end`}>
                  <Button
                    variant="primary"
                    onClick={() => void handleCreateClient()}
                    disabled={savingClient}
                    className="w-full sm:w-auto"
                  >
                    {savingClient ? <ButtonSpinner /> : <UserPlus className="h-4 w-4" />}
                    {savingClient ? 'Salvando cadastro…' : 'Salvar e continuar'}
                  </Button>
                </div>
              </div>
            )}

            {clientMode === 'existing' ? (
              <>
                {errorAlert}
                <div className={`${STICKY_FOOTER} flex justify-end`}>
                  <Button
                    variant="primary"
                    onClick={goToSale}
                    disabled={!selectedClient}
                    className="w-full sm:w-auto"
                  >
                    Configurar venda <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center gap-3 border-b border-white/[0.06] pb-4">
              <UserCheck className="h-5 w-5 shrink-0 text-ok" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-text-primary">{selectedClient?.full_name}</p>
                <p className="text-[12.5px] tabular-nums text-text-secondary">{formatPhoneDisplay(selectedClient?.phone ?? '')}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setStep(1)}>
                Trocar cliente
              </Button>
            </div>

            <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_15rem] md:items-start">
              <div className="min-w-0 space-y-7">
                <section>
                  <h4 className={labelClassName}>Vendedor responsável</h4>
                  <SelectDropdown
                    value={selectedSellerId}
                    options={sellerOptions}
                    placeholder="Selecione o vendedor responsável"
                    ariaLabel="Selecionar vendedor responsável"
                    disabled={sellerOptions.length === 0}
                    onChange={setSelectedSellerId}
                  />
                </section>

                <section>
                  <h4 className="text-[15px] font-semibold text-text-primary">Produtos</h4>
                  <ul className={`mt-2 px-3 ${GLASS_CARD}`}>
                    {products.map((product) => {
                      const quantity = quantities[product.product_id] ?? 1;
                      const maxQuantity = Math.max(1, product.stock || 1);
                      return (
                        <li key={product.product_id} className="flex items-center gap-3 border-b border-white/[0.06] py-2.5 last:border-b-0">
                          {product.image_link ? (
                            <img src={product.image_link} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-white/[0.04] object-contain" />
                          ) : (
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] text-text-muted"><Package className="h-4 w-4" strokeWidth={1.6} /></span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-text-primary">{product.title}</p>
                            <p className="truncate text-[12.5px] text-text-secondary">
                              <span className="tabular-nums">{formatCurrency(parsePrice(product.price))}</span>
                              {' · '}
                              <span className={`tabular-nums ${product.stock <= 0 ? 'text-danger' : ''}`}>{product.stock} em estoque</span>
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center rounded-lg border border-white/[0.06] bg-white/[0.025]">
                            <button type="button" onClick={() => changeQuantity(product, -1)} disabled={quantity <= 1} className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35" aria-label={`Diminuir ${product.title}`}><Minus className="h-3.5 w-3.5" /></button>
                            <span className="w-6 text-center text-sm font-medium tabular-nums text-text-primary">{quantity}</span>
                            <button type="button" onClick={() => changeQuantity(product, 1)} disabled={quantity >= maxQuantity} className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35" aria-label={`Aumentar ${product.title}`}><Plus className="h-3.5 w-3.5" /></button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>

                <section>
                  <h4 className="text-[15px] font-semibold text-text-primary">Opções da venda</h4>
                  <div className={`mt-3 px-4 ${GLASS_CARD}`}>
                    <button
                      type="button"
                      onClick={() => setIncludeInsurance((current) => !current)}
                      aria-pressed={includeInsurance}
                      className="flex w-full items-center gap-3 border-b border-white/[0.06] py-3 text-left"
                    >
                      <ShieldCheck className={`h-5 w-5 shrink-0 ${includeInsurance ? 'text-primary' : 'text-text-secondary'}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-text-primary">Seguro da venda</span>
                        <span className="block text-[12.5px] text-text-secondary">Informe o valor exato que será cobrado pelo seguro.</span>
                      </span>
                      <Switch checked={includeInsurance} />
                    </button>

                    {includeInsurance && (
                      <div className="border-b border-white/[0.06] pb-4 pl-8 pt-3">
                        <label className="block sm:max-w-xs">
                          <span className={labelClassName}>Valor do seguro *</span>
                          <div className="relative">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-secondary">R$</span>
                            <input
                              className={`${inputClassName} pl-10 tabular-nums`}
                              value={insuranceValueInput ? (Number(insuranceValueInput) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''}
                              onChange={(event) => setInsuranceValueInput(event.target.value.replace(/\D/g, ''))}
                              inputMode="decimal"
                              placeholder="0,00"
                              aria-describedby="insurance-base-help"
                            />
                          </div>
                        </label>
                        <p id="insurance-base-help" className={hintClassName}>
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
                      className="flex w-full items-center gap-3 border-b border-white/[0.06] py-3 text-left disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Send className={`h-5 w-5 shrink-0 ${sendProductsToClient ? 'text-primary' : 'text-text-secondary'}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-text-primary">Enviar pelo Melhor Envio</span>
                        <span className="block text-[12.5px] text-text-secondary">
                          {requiresWhatsAppRegistration
                            ? 'Conclua o cadastro e o endereço do cliente antes de gerar o envio.'
                            : 'Gere o envio pelo Melhor Envio somente quando houver frete.'}
                        </span>
                      </span>
                      <Switch checked={sendProductsToClient} />
                    </button>
                    {sendProductsToClient && (
                      <div className="border-b border-white/[0.06] pb-4 pl-8 pt-3">
                        <label className="block sm:max-w-xs">
                          <span className={labelClassName}>Valor do frete *</span>
                          <div className="relative">
                            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-secondary">R$</span>
                            <input
                              className={`${inputClassName} pl-10 tabular-nums ${shippingValidationError ? 'ring-1 ring-danger/60' : ''}`}
                              value={shippingValueInput ? (Number(shippingValueInput) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : ''}
                              onChange={(event) => {
                                setShippingValueInput(event.target.value.replace(/\D/g, ''));
                                setShippingTouched(true);
                                setError(null);
                              }}
                              inputMode="decimal"
                              placeholder="0,00"
                              aria-invalid={Boolean(shippingValidationError)}
                              aria-describedby={shippingValidationError ? 'manual-sale-shipping-error' : undefined}
                            />
                          </div>
                        </label>
                        {shippingSuggestion && !shippingValidationError && (
                          <p className="mt-1.5 text-[12.5px] text-text-secondary">
                            {shippingTouched
                              ? `Tabela de frete: ${shippingSuggestion.value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. `
                              : shippingSuggestion.source === 'city'
                                ? `Preenchido pela tabela de frete de ${shippingSuggestion.city}. `
                                : `Preenchido pelo valor do estado ${destinationState}. `}
                            {shippingTouched && (
                              <button type="button" onClick={() => setShippingTouched(false)} className="font-medium text-primary hover:underline">
                                Usar este valor
                              </button>
                            )}
                          </p>
                        )}
                        {shippingValidationError ? (
                          <p id="manual-sale-shipping-error" className={errorHintClassName}>{shippingValidationError}</p>
                        ) : (
                          <p className={hintClassName}>Informe o valor cobrado pelo envio.</p>
                        )}
                        <div className="mt-4 sm:max-w-md">
                          <CarrierPicker
                            selected={selectedCarrier}
                            suggested={suggestedCarrier}
                            state={destinationState}
                            onSelect={(carrier) => { setCarrierOverride(carrier); setError(null); }}
                            emptyHint="Sem UF de entrega: sem escolha, vale a regra do estado do cadastro."
                          />
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => { setDiscountEnabled((current) => !current); setError(null); }}
                      aria-pressed={discountEnabled}
                      className={`flex w-full items-center gap-3 py-3 text-left ${discountEnabled ? 'border-b border-white/[0.06]' : ''}`}
                    >
                      <Tag className={`h-5 w-5 shrink-0 ${discountEnabled ? 'text-primary' : 'text-text-secondary'}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-text-primary">Desconto opcional</span>
                        <span className="block text-[12.5px] text-text-secondary">Aplicado sobre produtos, seguro e frete.</span>
                      </span>
                      <Switch checked={discountEnabled} />
                    </button>

                    {discountEnabled && (
                      <div className="space-y-2 pb-4 pl-8 pt-3">
                        <div className="flex items-center gap-1" role="radiogroup" aria-label="Tipo de desconto">
                          {([
                            { type: 'fixed' as const, label: 'Valor fixo', icon: <span className="text-xs font-semibold">R$</span> },
                            { type: 'percentage' as const, label: 'Percentual', icon: <Percent className="h-3.5 w-3.5" /> },
                          ]).map((option) => (
                            <button
                              key={option.type}
                              type="button"
                              role="radio"
                              aria-checked={discountType === option.type}
                              onClick={() => { setDiscountType(option.type); setDiscountValue(''); }}
                              className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] transition-colors ${
                                discountType === option.type
                                  ? 'bg-white/[0.08] font-medium text-text-primary'
                                  : 'text-text-secondary hover:text-text-primary'
                              }`}
                            >
                              {option.icon}
                              {option.label}
                            </button>
                          ))}
                        </div>
                        <div className="relative sm:max-w-xs">
                          {discountType === 'fixed'
                            ? <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-text-secondary">R$</span>
                            : <Percent className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary" />}
                          <input
                            className={`${inputClassName} pl-10 tabular-nums ${discountValidationError ? 'ring-1 ring-danger/60' : ''}`}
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
                            aria-label="Valor do desconto"
                            aria-invalid={Boolean(discountValidationError)}
                            aria-describedby={discountValidationError ? 'manual-sale-discount-error' : undefined}
                          />
                        </div>
                        {discountValidationError ? (
                          <p id="manual-sale-discount-error" className="text-[12.5px] text-danger">
                            {discountValidationError}
                          </p>
                        ) : (
                          <p className="text-[12.5px] text-text-secondary">
                            {discountType === 'percentage'
                              ? 'Percentual entre 0 e 100%, aplicado sobre o valor total.'
                              : 'Valor fixo descontado do valor total.'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </section>
                {paymentOptions.data && (
                  <SalePaymentSection
                    draft={paymentDraft}
                    onChange={(draft) => { setPaymentDraft(draft); setError(null); }}
                    accounts={paymentOptions.data.accounts}
                    fees={paymentOptions.data.fees}
                    today={paymentOptions.data.today}
                    includeDelivery={sendProductsToClient}
                    orderTotal={manualSaleGrandTotal}
                  />
                )}
              </div>

              <aside className={`p-5 md:sticky md:top-0 ${GLASS_CARD}`} aria-label="Resumo da venda">
                <h4 className="text-[15px] font-semibold text-text-primary">Resumo</h4>
                <dl className="mt-3 space-y-2.5 text-sm">
                  <div className="flex justify-between gap-3"><dt className="text-text-secondary">Subtotal</dt><dd className="tabular-nums text-text-primary">{formatCurrency(totals.subtotal)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-text-secondary">Seguro</dt><dd className="tabular-nums text-text-primary">{formatCurrency(insuranceValuePreview ?? 0)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-text-secondary">Frete</dt><dd className={`tabular-nums ${shippingValidationError ? 'text-danger' : 'text-text-primary'}`}>{shippingValidationError ? 'Valor inválido' : formatCurrency(shippingValuePreview)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-text-secondary">Desconto</dt><dd className={`tabular-nums ${hasInvalidDiscount ? 'text-danger' : 'text-text-primary'}`}>{hasInvalidDiscount ? 'Valor inválido' : `− ${formatCurrency(manualSaleDiscount)}`}</dd></div>
                  <div className="flex items-baseline justify-between gap-3 border-t border-white/[0.06] pt-3">
                    <dt className="font-medium text-text-primary">Valor final</dt>
                    <dd className="text-2xl font-semibold tabular-nums text-text-primary">{formatCurrency(manualSaleGrandTotal)}</dd>
                  </div>
                  {paymentOptions.data && paymentDraft.method !== 'fiado' && paymentCharge.fee > 0 && (
                    <>
                      <div className="flex justify-between gap-3"><dt className="text-text-secondary">Taxa ({paymentFeePct.toLocaleString('pt-BR')}%)</dt><dd className="whitespace-nowrap tabular-nums text-text-primary">+ {formatCurrency(paymentCharge.fee)}</dd></div>
                      <div className="flex items-baseline justify-between gap-3 border-t border-white/[0.06] pt-3">
                        <dt className="font-medium text-text-primary">Cobrar</dt>
                        <dd className="whitespace-nowrap text-lg font-semibold tabular-nums text-primary">{formatCurrency(paymentCharge.total)}</dd>
                      </div>
                    </>
                  )}
                  {paymentOptions.data && paymentDraft.method === 'fiado' && (
                    <p className="text-[12.5px] text-warn">
                      Fiado{paymentDraft.dueDate ? ` · vence ${paymentDraft.dueDate.split('-').reverse().join('/')}` : ''}. Entra no faturamento quando for recebido.
                    </p>
                  )}
                </dl>
              </aside>
            </div>

            {errorAlert}

            <div className={STICKY_FOOTER}>
              {/* Celular: o resumo fica abaixo das opções, então o total acompanha a ação. */}
              <div className="mb-2.5 flex items-baseline justify-between gap-3 md:hidden">
                <span className="text-[13px] text-text-secondary">Valor final</span>
                <span className="text-lg font-semibold tabular-nums text-text-primary">{formatCurrency(manualSaleGrandTotal)}</span>
              </div>
              <div className="flex items-center gap-2 sm:justify-end">
                <Button variant="ghost" onClick={() => setStep(1)} disabled={submitting}>
                  <ArrowLeft className="h-4 w-4" />
                  Voltar
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void handleSubmit()}
                  disabled={submitting || !selectedClient || hasInvalidDiscount || Boolean(shippingValidationError)}
                  className="flex-1 sm:flex-none"
                >
                  {submitting ? <ButtonSpinner /> : <ShoppingBag className="h-4 w-4" />}
                  {submitting ? 'Registrando venda…' : 'Registrar venda manual'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};

export default ManualSaleDialog;
