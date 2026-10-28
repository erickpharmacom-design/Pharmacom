import { FormEvent, Fragment, useEffect, useMemo, useState } from 'react';
import { Plus, ShoppingBag, X } from 'lucide-react';
import { toast } from 'sonner';
import ModalShell from '@/components/ui/ModalShell';
import Button from '@/components/ui/Button';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import Tooltip from '@/components/ui/Tooltip';
import PhoneNumberField, {
  DEFAULT_PHONE_COUNTRY,
  formatPhoneDisplay,
  getPhoneFieldFeedback,
  phoneFieldValueToDigits,
  type PhoneFieldValue
} from '@/components/ui/PhoneNumberField';
import { Athlete, AthleteLead, createAthleteLead, deactivateAthleteLead } from '@/services/athletes.service';
import { getPartnerTypeLabel } from '@/components/ui/PartnerTypeBadge';
import { formatShortDate } from '@/utils/format';
import ClientOrdersSearchModal from '@/pages/dashboard/ClientOrdersSearchModal';
import { GLASS_CARD, MODAL_BG } from '@/styles/glass';

interface AthleteLeadsModalProps {
  athlete: Athlete | null;
  leads: AthleteLead[];
  onClose: () => void;
  onMutated: () => Promise<void> | void;
}

const labelClassName = 'block text-[13px] text-text-secondary';


const EMPTY_PHONE_VALUE: PhoneFieldValue = { country: DEFAULT_PHONE_COUNTRY, nationalNumber: '' };

const getFriendlyLeadError = (message: string): string => {
  const normalized = message.toLowerCase();
  if (normalized.includes('duplic') || normalized.includes('já está cadastrado') || normalized.includes('já cadastrado') || normalized.includes('já existe')) {
    return 'Este telefone já está vinculado a este parceiro.';
  }
  return message;
};

const AthleteLeadsModal = ({ athlete, leads, onClose, onMutated }: AthleteLeadsModalProps) => {
  const [formOpen, setFormOpen] = useState(false);
  const [phoneValue, setPhoneValue] = useState<PhoneFieldValue>(EMPTY_PHONE_VALUE);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [leadToDeactivate, setLeadToDeactivate] = useState<AthleteLead | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);

  const [salesSearchLead, setSalesSearchLead] = useState<AthleteLead | null>(null);

  const resetForm = () => {
    setFormOpen(false);
    setPhoneValue(EMPTY_PHONE_VALUE);
    setFormError(null);
  };

  useEffect(() => {
    resetForm();
    setLeadToDeactivate(null);
    setDeactivateError(null);
    setSalesSearchLead(null);
  }, [athlete?.id]);

  const athleteLeads = useMemo(() => {
    if (!athlete) return [];
    return leads.filter((lead) => String(lead.athleteId) === String(athlete.id));
  }, [leads, athlete]);

  const openCreateForm = () => {
    setPhoneValue(EMPTY_PHONE_VALUE);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !athlete) return;

    const digits = phoneFieldValueToDigits(phoneValue);
    if (!digits) {
      setFormError('Número incompleto ou inválido para o país selecionado.');
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      await createAthleteLead({ athleteId: athlete.id, phone: digits });
      toast.success('Lead cadastrado', { description: 'Lead vinculado ao parceiro com sucesso.' });
      await onMutated();
      resetForm();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao salvar lead.';
      setFormError(getFriendlyLeadError(message));
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivateLead = async () => {
    if (!leadToDeactivate || deactivating) return;

    setDeactivating(true);
    setDeactivateError(null);

    try {
      await deactivateAthleteLead(leadToDeactivate.id);
      toast.success('Lead removido', { description: 'O vínculo do lead com o parceiro foi desativado.' });
      await onMutated();
      setLeadToDeactivate(null);
    } catch (error) {
      setDeactivateError(error instanceof Error ? error.message : 'Falha ao desativar lead.');
    } finally {
      setDeactivating(false);
    }
  };

  return (
    <Fragment>
      <ModalShell
        open={Boolean(athlete)}
        onClose={() => {
          if (saving) return;
          onClose();
        }}
        title={athlete ? `Leads de ${athlete.name} · ${getPartnerTypeLabel(athlete.profileType)}` : 'Leads'}
        panelClassName={`w-[min(640px,96vw)] lg:w-[min(820px,94vw)] ${MODAL_BG}`}
      >
        {athlete ? (
          formOpen ? (
            <form onSubmit={handleSubmit} className="space-y-5">
              <p className="text-sm text-text-secondary">
                Cadastre o telefone de um novo lead vinculado a este parceiro. Selecione o país para aplicar o DDI
                correto automaticamente.
              </p>

              {formError ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{formError}</p> : null}

              <label className="block space-y-1.5">
                <span className={labelClassName}>Telefone</span>
                <PhoneNumberField value={phoneValue} onChange={setPhoneValue} disabled={saving} />
                <p className="min-h-5 text-[12.5px] leading-5 text-text-muted" aria-live="polite">
                  {getPhoneFieldFeedback(phoneValue)}
                </p>
              </label>

              <div className="flex flex-col-reverse gap-2 border-t border-white/[0.06] pt-4 sm:flex-row sm:justify-end">
                <Button variant="ghost" onClick={resetForm} disabled={saving} className="w-full sm:w-auto">
                  Cancelar
                </Button>
                <Button type="submit" variant="primary" disabled={saving} className="w-full sm:w-auto sm:min-w-[160px]">
                  {saving ? (
                    <Fragment>
                      <ButtonSpinner />
                      Adicionando…
                    </Fragment>
                  ) : (
                    'Adicionar lead'
                  )}
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[13px] text-text-secondary">
                  {athleteLeads.length} lead{athleteLeads.length === 1 ? '' : 's'} vinculado{athleteLeads.length === 1 ? '' : 's'}
                </p>
                {athleteLeads.length ? (
                  <Button variant="primary" size="sm" onClick={openCreateForm}>
                    <Plus className="h-4 w-4" />
                    Adicionar lead
                  </Button>
                ) : null}
              </div>

              {athleteLeads.length ? (
                <ul className={`px-3 ${GLASS_CARD}`}>
                  {athleteLeads.map((lead) => (
                    <li key={lead.id} className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-3 last:border-b-0">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-medium tabular-nums text-text-primary">{formatPhoneDisplay(lead.phone)}</p>
                        {lead.createdAt ? (
                          <p className="truncate text-[13px] text-text-secondary">Adicionado em {formatShortDate(lead.createdAt)}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Tooltip content="Vincular venda deste telefone a este parceiro">
                          <Button
                            variant="ghost"
                            iconOnly
                            onClick={() => setSalesSearchLead(lead)}
                            aria-label={`Vincular venda do telefone ${formatPhoneDisplay(lead.phone)} a este parceiro`}
                          >
                            <ShoppingBag className="h-4 w-4" />
                          </Button>
                        </Tooltip>
                        <Tooltip content="Remover lead">
                          <Button
                            variant="ghost"
                            iconOnly
                            onClick={() => {
                              setDeactivateError(null);
                              setLeadToDeactivate(lead);
                            }}
                            className="hover:bg-danger/10 hover:text-danger"
                            aria-label={`Remover lead ${formatPhoneDisplay(lead.phone)}`}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </Tooltip>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className={`py-10 text-center ${GLASS_CARD}`}>
                  <p className="text-[15px] font-medium text-text-primary">Nenhum lead vinculado a este parceiro.</p>
                  <p className="mt-1 text-sm text-text-secondary">Adicione o telefone do primeiro contato interessado.</p>
                  <Button variant="primary" onClick={openCreateForm} className="mt-5 w-full sm:w-auto">
                    <Plus className="h-4 w-4" />
                    Adicionar lead
                  </Button>
                </div>
              )}
            </div>
          )
        ) : null}
      </ModalShell>

      <ModalShell
        open={Boolean(leadToDeactivate)}
        onClose={() => {
          if (deactivating) return;
          setLeadToDeactivate(null);
          setDeactivateError(null);
        }}
        title="Desativar lead"
        panelClassName={`w-[min(480px,94vw)] ${MODAL_BG}`}
      >
        <div className="space-y-5">
          {deactivateError ? (
            <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{deactivateError}</p>
          ) : null}

          <div className="space-y-2 text-sm text-text-primary">
            <p>
              Deseja realmente desativar o lead{' '}
              <span className="font-semibold tabular-nums">
                {leadToDeactivate ? formatPhoneDisplay(leadToDeactivate.phone) : ''}
              </span>
              ?
            </p>
            <p className="text-text-secondary">
              Ele deixará de aparecer na listagem de leads ativos, mas o registro não será apagado.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              onClick={() => {
                setLeadToDeactivate(null);
                setDeactivateError(null);
              }}
              disabled={deactivating}
              className="w-full sm:w-auto"
            >
              Cancelar
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void handleDeactivateLead();
              }}
              disabled={deactivating}
              className="w-full bg-danger/10 sm:w-auto sm:min-w-[170px]"
            >
              {deactivating ? (
                <Fragment>
                  <ButtonSpinner />
                  Removendo…
                </Fragment>
              ) : (
                'Desativar lead'
              )}
            </Button>
          </div>
        </div>
      </ModalShell>

      {salesSearchLead && (
        <ClientOrdersSearchModal
          initialPhone={salesSearchLead.phone}
          onClose={() => setSalesSearchLead(null)}
        />
      )}
    </Fragment>
  );
};

export default AthleteLeadsModal;
