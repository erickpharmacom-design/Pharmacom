import { Fragment, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ImageOff, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import Button from '@/components/ui/Button';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import SearchInput from '@/components/ui/SearchInput';
import { getCurrentUserId } from '@/lib/api';
import {
  createPartnerProductPayment,
  getPartnerPaymentProducts,
  type PartnerAgreementSummary,
  type PartnerPaymentProduct
} from '@/services/partnerPayments.service';
import { formatCurrency } from '@/utils/format';

interface PartnerProductPaymentFormProps {
  partnerId: string;
  agreement: PartnerAgreementSummary;
  onBack: () => void;
  onCancel: () => void;
  onSuccess: () => void;
}

const COMBINING_MARKS_REGEX = new RegExp(
  `[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`,
  'g'
);

const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(COMBINING_MARKS_REGEX, '')
    .toLocaleLowerCase('pt-BR');

const labelClassName = 'block text-[13px] text-text-secondary';
const fieldClassName =
  'w-full rounded-lg bg-white/[0.045] px-3 text-sm text-text-primary placeholder:text-text-muted outline-none transition-colors hover:bg-white/[0.07] focus:ring-1 focus:ring-primary/60 disabled:opacity-50';

const PartnerProductPaymentForm = ({
  partnerId,
  agreement,
  onBack,
  onCancel,
  onSuccess
}: PartnerProductPaymentFormProps) => {
  const [products, setProducts] = useState<PartnerPaymentProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const result = await getPartnerPaymentProducts();
        if (!cancelled) setProducts(result);
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : 'Falha ao carregar produtos.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const term = normalizeSearchText(searchTerm.trim());
    if (!term) return products;
    return products.filter((product) =>
      normalizeSearchText(`${product.productName} ${product.brandName}`).includes(term)
    );
  }, [products, searchTerm]);

  const productsById = useMemo(() => new Map(products.map((product) => [product.productId, product])), [products]);

  const selectedEntries = useMemo(
    () =>
      Object.entries(quantities)
        .filter(([, quantity]) => quantity > 0)
        .map(([productId, quantity]) => ({ product: productsById.get(productId), productId, quantity }))
        .filter((entry): entry is { product: PartnerPaymentProduct; productId: string; quantity: number } =>
          Boolean(entry.product)
        ),
    [quantities, productsById]
  );

  const previewTotal = selectedEntries.reduce((sum, entry) => sum + entry.quantity * entry.product.costPrice, 0);
  const remainingAfter = agreement.remainingBalance - previewTotal;
  const hasStockIssue = selectedEntries.some((entry) => entry.quantity > entry.product.stockQuantity);
  const canConfirm =
    selectedEntries.length > 0 && previewTotal <= agreement.remainingBalance && !hasStockIssue && !isSubmitting;

  const setQuantity = (product: PartnerPaymentProduct, quantity: number) => {
    const clamped = Math.max(0, Math.min(quantity, Math.max(product.stockQuantity, 0)));
    setQuantities((current) => ({ ...current, [product.productId]: clamped }));
  };

  const handleConfirm = async () => {
    if (!canConfirm || isSubmitting) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await createPartnerProductPayment({
        agreementId: agreement.agreementId,
        partnerId,
        items: selectedEntries.map((entry) => ({ productId: entry.productId, quantity: entry.quantity })),
        notes,
        userId: getCurrentUserId()
      });
      toast.success('Pagamento registrado', { description: 'O pagamento em produtos foi registrado com sucesso.' });
      onSuccess();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao registrar o pagamento.';
      setSubmitError(message);
      toast.error('Não foi possível registrar o pagamento', { description: message });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        disabled={isSubmitting}
        className="-ml-1 inline-flex h-8 items-center gap-1.5 rounded-md px-1 text-[13px] text-text-secondary transition-colors hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
      >
        <ArrowLeft className="h-4 w-4" />
        Voltar
      </button>

      {submitError ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{submitError}</p> : null}

      <div className="sm:[&>label]:w-full">
        <SearchInput
          placeholder="Buscar produto ou marca"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
        />
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="h-14 w-full animate-pulse rounded-lg bg-white/[0.05]" />
          ))}
        </div>
      ) : loadError ? (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{loadError}</p>
      ) : !filteredProducts.length ? (
        <p className="border-t border-line py-6 text-sm text-text-secondary">
          {products.length ? 'Nenhum produto encontrado para essa busca.' : 'Nenhum produto disponível para pagamento.'}
        </p>
      ) : (
        <ul className="max-h-[22rem] overflow-y-auto overscroll-contain border-t border-line">
          {filteredProducts.map((product) => {
            const disabled = !product.isAvailable || product.stockQuantity <= 0;
            const quantity = quantities[product.productId] ?? 0;

            return (
              <li
                key={product.productId}
                className={`flex items-center gap-3 border-b border-line py-3 last:border-b-0 ${disabled ? 'opacity-50' : ''}`}
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.04]">
                  {product.imageUrl ? (
                    <img src={product.imageUrl} alt={product.productName} className="h-full w-full object-cover" />
                  ) : (
                    <ImageOff className="h-[18px] w-[18px] text-text-muted" strokeWidth={1.6} />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-text-primary" title={product.productName}>
                    {product.productName}
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] text-text-secondary">{product.brandName}</p>
                  <p className="text-[12.5px] text-text-muted">
                    Custo <span className="tabular-nums">{formatCurrency(product.costPrice)}</span>
                    {' · '}
                    <span className="tabular-nums">{product.stockQuantity}</span> em estoque
                    {disabled ? <span className="text-warn"> · indisponível</span> : null}
                  </p>
                  {/* Celular: subtotal abaixo, para caber o seletor de quantidade. */}
                  {quantity > 0 ? (
                    <p className="mt-0.5 text-[13px] font-medium tabular-nums text-text-primary sm:hidden">
                      {formatCurrency(quantity * product.costPrice)}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    disabled={disabled || quantity <= 0}
                    onClick={() => setQuantity(product, quantity - 1)}
                    className="h-9 w-9"
                    aria-label={`Diminuir quantidade de ${product.productName}`}
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
                  <span className="w-6 text-center text-sm font-medium tabular-nums text-text-primary">{quantity}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    disabled={disabled || quantity >= product.stockQuantity}
                    onClick={() => setQuantity(product, quantity + 1)}
                    className="h-9 w-9"
                    aria-label={`Aumentar quantidade de ${product.productName}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <span className={`hidden w-24 shrink-0 text-right text-sm font-medium tabular-nums sm:block ${quantity > 0 ? 'text-text-primary' : 'text-text-muted'}`}>
                  {quantity > 0 ? formatCurrency(quantity * product.costPrice) : '—'}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <label className="block space-y-1.5">
        <span className={labelClassName}>Observações (opcional)</span>
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          disabled={isSubmitting}
          className={`${fieldClassName} resize-none py-2`}
        />
      </label>

      <dl className="space-y-1.5 border-t border-line pt-4 text-sm">
        <div className="flex justify-between gap-3 text-text-secondary">
          <dt>Saldo disponível do acordo</dt>
          <dd className="tabular-nums text-text-primary">{formatCurrency(agreement.remainingBalance)}</dd>
        </div>
        <div className="flex justify-between gap-3 text-text-secondary">
          <dt>Pagamento estimado</dt>
          <dd className="tabular-nums text-text-primary">{formatCurrency(previewTotal)}</dd>
        </div>
        <div className="flex justify-between gap-3 text-text-secondary">
          <dt>Saldo estimado após</dt>
          <dd className={`font-semibold tabular-nums ${remainingAfter < 0 ? 'text-danger' : 'text-text-primary'}`}>
            {formatCurrency(remainingAfter)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onCancel} disabled={isSubmitting} className="w-full sm:w-auto">
          Cancelar
        </Button>
        <Button
          variant="primary"
          onClick={() => void handleConfirm()}
          disabled={!canConfirm}
          className="w-full sm:w-auto sm:min-w-[160px]"
        >
          {isSubmitting ? (
            <Fragment>
              <ButtonSpinner />
              Confirmando…
            </Fragment>
          ) : (
            'Confirmar pagamento'
          )}
        </Button>
      </div>
    </div>
  );
};

export default PartnerProductPaymentForm;
