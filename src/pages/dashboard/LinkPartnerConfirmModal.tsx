import { useEffect, useState } from 'react';
import { AlertCircle, ShieldAlert } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import SelectDropdown from '@/components/ui/SelectDropdown';
import PartnerTypeBadge, { getPartnerTypeLabel } from '@/components/ui/PartnerTypeBadge';
import ColorTag from '@/components/ui/ColorTag';
import {
  linkSaleToPartnerManual,
  listAthletes,
  type EligiblePartner,
  type LinkSaleToPartnerResult,
} from '@/services/athletes.service';
import { formatCurrency } from '@/utils/format';
import { formatDateOnly } from './orderFormatting';
import { getLinkReasonMessage } from './linkReasonMessages';
import type { LinkableOrderSummary } from './orderSummaryTypes';

const MIN_OVERRIDE_REASON_LENGTH = 8;

interface LinkPartnerConfirmModalProps {
  order: LinkableOrderSummary;
  eligiblePartners: EligiblePartner[];
  overrideMode?: boolean;
  onClose: () => void;
  onLinked: (result: LinkSaleToPartnerResult) => void;
}

const LinkPartnerConfirmModal = ({
  order,
  eligiblePartners,
  overrideMode = false,
  onClose,
  onLinked,
}: LinkPartnerConfirmModalProps) => {
  const [allPartners, setAllPartners] = useState<EligiblePartner[]>([]);
  const [loadingPartners, setLoadingPartners] = useState(overrideMode);
  const [partnersError, setPartnersError] = useState<string | null>(null);
  const [selectedPartnerId, setSelectedPartnerId] = useState(
    !overrideMode && eligiblePartners.length === 1 ? eligiblePartners[0].partnerId : ''
  );
  const [overrideReason, setOverrideReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!overrideMode) return;
    let cancelled = false;
    setLoadingPartners(true);
    setPartnersError(null);

    void listAthletes()
      .then((athletes) => {
        if (cancelled) return;
        setAllPartners(
          athletes
            .filter((athlete) => athlete.isActive)
            .map((athlete) => ({
              partnerId: athlete.id,
              name: athlete.name,
              profileType: athlete.profileType,
              productBrands: athlete.brands,
            }))
        );
      })
      .catch((loadError) => {
        if (cancelled) return;
        setPartnersError(
          loadError instanceof Error ? loadError.message : 'Não foi possível carregar a lista de parceiros.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingPartners(false);
      });

    return () => {
      cancelled = true;
    };
  }, [overrideMode]);

  const partnerOptions = overrideMode ? allPartners : eligiblePartners;
  const selectedPartner = partnerOptions.find((partner) => partner.partnerId === selectedPartnerId) ?? null;
  const overrideReasonValid = overrideReason.trim().length >= MIN_OVERRIDE_REASON_LENGTH;
  const canSubmit = Boolean(selectedPartnerId) && (!overrideMode || overrideReasonValid);

  useEffect(() => {
    if (!selectedPartnerId && partnerOptions.length === 1) {
      setSelectedPartnerId(partnerOptions[0].partnerId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerOptions]);

  const handleConfirm = async () => {
    if (!canSubmit || saving) return;
    setSaving(true);
    setError(null);

    try {
      const result = await linkSaleToPartnerManual(
        order.saleOrderId,
        selectedPartnerId,
        overrideMode ? { reason: overrideReason.trim() } : undefined
      );
      if (result.linked || result.alreadyLinked) {
        onLinked(result);
        return;
      }
      setError(getLinkReasonMessage(result.reason, { firstSaleOrderId: result.firstSaleOrderId }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao vincular parceiro a esta venda.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      open
      onClose={() => {
        if (saving) return;
        onClose();
      }}
      title={overrideMode ? 'Forçar vínculo manual' : 'Vincular parceiro à venda'}
      panelClassName="w-[min(480px,94vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
    >
      <div className="space-y-5">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm">
          <p className="font-semibold text-[#eef5ff]">Pedido #{order.saleOrderId}</p>
          <p className="mt-1 text-[#b9c8d8]">{order.clientName}</p>
          <p className="mt-1 flex items-center gap-2 tabular-nums text-[#9db2c8]">
            <span className="font-semibold text-primary">{formatCurrency(order.amount)}</span>
            {order.date && <span>· {formatDateOnly(order.date)}</span>}
          </p>
        </div>

        {overrideMode && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-100/90">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Esta venda não atende às regras automáticas de elegibilidade. O vínculo manual ignora essa validação
              — use apenas quando a equipe confirmar que a atribuição está correta.
            </span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {overrideMode && loadingPartners ? (
          <div className="space-y-2">
            <div className="h-3.5 w-32 animate-pulse rounded-full bg-white/[0.07]" />
            <div className="h-9 animate-pulse rounded-lg bg-white/[0.05]" />
          </div>
        ) : overrideMode && partnersError ? (
          <p className="text-sm text-rose-200/70">{partnersError}</p>
        ) : partnerOptions.length > 1 ? (
          <label className="block space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">
              Selecionar parceiro
            </span>
            <SelectDropdown
              value={selectedPartnerId}
              onChange={setSelectedPartnerId}
              placeholder="Selecione um parceiro"
              ariaLabel="Selecionar parceiro para vincular à venda"
              searchable
              searchPlaceholder="Buscar parceiro"
              options={partnerOptions.map((partner) => ({
                value: partner.partnerId,
                label: partner.name,
                badge: getPartnerTypeLabel(partner.profileType),
              }))}
            />
          </label>
        ) : selectedPartner ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">
              Este pedido será atribuído a
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[#eef5ff]">{selectedPartner.name}</span>
              <PartnerTypeBadge profileType={selectedPartner.profileType} />
            </div>
            {selectedPartner.productBrands.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedPartner.productBrands.map((brand) => (
                  <ColorTag key={brand} label={brand} />
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-[#8fa0b8]">Nenhum parceiro elegível disponível.</p>
        )}

        {overrideMode && (
          <label className="block space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]">
              Motivo do vínculo manual
            </span>
            <textarea
              value={overrideReason}
              onChange={(event) => setOverrideReason(event.target.value)}
              placeholder="Explique por que esta venda deve ser atribuída manualmente a este parceiro"
              rows={3}
              className="w-full rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-sm text-[#eef5ff] placeholder:text-[#5c6b80] focus:border-primary/50 focus:outline-none"
            />
            {!overrideReasonValid && (
              <p className="text-[11px] text-amber-300/70">
                {overrideReason.trim().length === 0
                  ? `Obrigatório — escreva pelo menos ${MIN_OVERRIDE_REASON_LENGTH} caracteres para habilitar o botão "Forçar vínculo".`
                  : `Faltam ${MIN_OVERRIDE_REASON_LENGTH - overrideReason.trim().length} caracteres para habilitar o botão "Forçar vínculo".`}
              </p>
            )}
          </label>
        )}

        <div className="flex flex-col-reverse gap-3 border-t border-white/10 pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="w-full rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={saving || !canSubmit}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[170px]"
          >
            {saving ? (
              <>
                <ButtonSpinner className="text-background" />
                Vinculando...
              </>
            ) : overrideMode ? (
              'Forçar vínculo'
            ) : (
              'Vincular parceiro'
            )}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

export default LinkPartnerConfirmModal;
