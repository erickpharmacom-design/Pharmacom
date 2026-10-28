import { useEffect, useState } from 'react';
import { AlertCircle, ShieldAlert } from 'lucide-react';
import Button from '@/components/ui/Button';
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

  const labelCls = 'text-[13px] text-text-secondary';

  return (
    <ModalShell
      open
      onClose={() => {
        if (saving) return;
        onClose();
      }}
      title={overrideMode ? 'Forçar vínculo manual' : 'Vincular parceiro à venda'}
      panelClassName="w-[min(480px,94vw)]"
    >
      <div className="space-y-5">
        <div className="text-sm">
          <p className="text-[15px] font-medium text-text-primary">Pedido #{order.saleOrderId}</p>
          <p className="mt-0.5 text-text-secondary">{order.clientName}</p>
          <p className="mt-0.5 flex items-center gap-2 tabular-nums text-text-secondary">
            <span className="font-semibold text-text-primary">{formatCurrency(order.amount)}</span>
            {order.date && <span>· {formatDateOnly(order.date)}</span>}
          </p>
        </div>

        {overrideMode && (
          <div className="flex items-start gap-2 rounded-lg bg-warn/10 px-3 py-2 text-[13px] text-warn">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Esta venda não atende às regras automáticas de elegibilidade. O vínculo manual ignora essa validação
              — use apenas quando a equipe confirmar que a atribuição está correta.
            </span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {overrideMode && loadingPartners ? (
          <div className="space-y-2" aria-busy="true">
            <div className="h-3.5 w-32 animate-pulse rounded bg-white/[0.07]" />
            <div className="h-10 animate-pulse rounded-lg bg-white/[0.05]" />
          </div>
        ) : overrideMode && partnersError ? (
          <p className="text-sm text-danger">{partnersError}</p>
        ) : partnerOptions.length > 1 ? (
          <label className="block space-y-1.5">
            <span className={labelCls}>Selecionar parceiro</span>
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
          <div>
            <p className={labelCls}>Este pedido será atribuído a</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-medium text-text-primary">{selectedPartner.name}</span>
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
          <p className="text-sm text-text-secondary">Nenhum parceiro elegível disponível.</p>
        )}

        {overrideMode && (
          <label className="block space-y-1.5">
            <span className={labelCls}>Motivo do vínculo manual</span>
            <textarea
              value={overrideReason}
              onChange={(event) => setOverrideReason(event.target.value)}
              placeholder="Explique por que esta venda deve ser atribuída manualmente a este parceiro"
              rows={3}
              className="w-full rounded-lg bg-white/[0.045] px-3 py-2 text-sm text-text-primary placeholder:text-text-muted transition-colors hover:bg-white/[0.07] focus:outline-none focus:ring-1 focus:ring-primary/60"
            />
            {!overrideReasonValid && (
              <p className="text-[12.5px] text-warn">
                {overrideReason.trim().length === 0
                  ? `Obrigatório — escreva pelo menos ${MIN_OVERRIDE_REASON_LENGTH} caracteres para habilitar o botão "Forçar vínculo".`
                  : `Faltam ${MIN_OVERRIDE_REASON_LENGTH - overrideReason.trim().length} caracteres para habilitar o botão "Forçar vínculo".`}
              </p>
            )}
          </label>
        )}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose} disabled={saving} className="w-full sm:w-auto">
            Cancelar
          </Button>
          <Button
            variant="primary"
            onClick={() => void handleConfirm()}
            disabled={saving || !canSubmit}
            className="w-full sm:w-auto sm:min-w-[170px]"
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
          </Button>
        </div>
      </div>
    </ModalShell>
  );
};

export default LinkPartnerConfirmModal;
