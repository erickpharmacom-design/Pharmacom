import { Fragment, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ImageOff, Minus, Plus } from 'lucide-react';
import { toast } from 'sonner';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import SearchInput from '@/components/ui/SearchInput';
import ColorTag from '@/components/ui/ColorTag';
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
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        disabled={isSubmitting}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8fa0b8] transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Voltar
      </button>

      {submitError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {submitError}
        </div>
      ) : null}

      <SearchInput
        placeholder="Buscar produto..."
        value={searchTerm}
        onChange={(event) => setSearchTerm(event.target.value)}
      />

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="h-16 w-full animate-pulse rounded-xl bg-white/[0.06]" />
          ))}
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {loadError}
        </div>
      ) : !filteredProducts.length ? (
        <p className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-8 text-center text-sm text-[#8fa0b8]">
          {products.length ? 'Nenhum produto encontrado para essa busca.' : 'Nenhum produto disponível para pagamento.'}
        </p>
      ) : (
        <div className="max-h-[22rem] space-y-2 overflow-y-auto pr-1">
          {filteredProducts.map((product) => {
            const disabled = !product.isAvailable || product.stockQuantity <= 0;
            const quantity = quantities[product.productId] ?? 0;

            return (
              <div
                key={product.productId}
                className={`flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 ${
                  disabled ? 'opacity-50' : ''
                }`}
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.04]">
                  {product.imageUrl ? (
                    <img src={product.imageUrl} alt={product.productName} className="h-full w-full object-cover" />
                  ) : (
                    <ImageOff className="h-5 w-5 text-[#8fa0b8]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[#eef5ff]" title={product.productName}>
                    {product.productName}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <ColorTag label={product.brandName} />
                    <span className="text-xs text-[#8fa0b8]">Custo {formatCurrency(product.costPrice)}</span>
                    <span className="text-xs text-[#8fa0b8]">
                      Estoque {product.stockQuantity}
                      {disabled ? ' · indisponível' : ''}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={disabled || quantity <= 0}
                    onClick={() => setQuantity(product, quantity - 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 text-[#d5e2f2] transition-colors hover:border-primary/60 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={`Diminuir quantidade de ${product.productName}`}
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="w-6 text-center text-sm font-medium tabular-nums text-[#eef5ff]">{quantity}</span>
                  <button
                    type="button"
                    disabled={disabled || quantity >= product.stockQuantity}
                    onClick={() => setQuantity(product, quantity + 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 text-[#d5e2f2] transition-colors hover:border-primary/60 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={`Aumentar quantidade de ${product.productName}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <span className="w-20 shrink-0 text-right text-sm font-semibold tabular-nums text-[#eef5ff]">
                  {quantity > 0 ? formatCurrency(quantity * product.costPrice) : '—'}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <label className="block space-y-1.5">
        <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">
          Observações (opcional)
        </span>
        <textarea
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={2}
          disabled={isSubmitting}
          className="w-full resize-none rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-[#eef5ff] outline-none transition-colors focus:border-primary/45"
        />
      </label>

      <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-3.5 text-sm">
        <div className="flex justify-between text-[#9fb2ca]">
          <span>Saldo disponível do acordo</span>
          <span className="font-medium text-[#eef5ff]">{formatCurrency(agreement.remainingBalance)}</span>
        </div>
        <div className="flex justify-between text-[#9fb2ca]">
          <span>Pagamento estimado</span>
          <span className="font-medium text-[#eef5ff]">{formatCurrency(previewTotal)}</span>
        </div>
        <div className="flex justify-between border-t border-white/10 pt-1.5 text-[#9fb2ca]">
          <span>Saldo estimado após</span>
          <span className={`font-semibold ${remainingAfter < 0 ? 'text-rose-300' : 'text-[#eef5ff]'}`}>
            {formatCurrency(remainingAfter)}
          </span>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-white/10 pt-3 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="w-full rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => void handleConfirm()}
          disabled={!canConfirm}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[160px]"
        >
          {isSubmitting ? (
            <Fragment>
              <ButtonSpinner className="text-background" />
              Confirmando...
            </Fragment>
          ) : (
            'Confirmar pagamento'
          )}
        </button>
      </div>
    </div>
  );
};

export default PartnerProductPaymentForm;
