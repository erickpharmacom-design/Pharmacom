import { FormEvent, Fragment, useEffect, useMemo, useState } from 'react';
import { Phone, Plus, ShoppingBag, X } from 'lucide-react';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { toast } from 'sonner';
import ModalShell from '@/components/ui/ModalShell';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import Tooltip from '@/components/ui/Tooltip';
import PhoneNumberField, {
  DEFAULT_PHONE_COUNTRY,
  getPhoneFieldFeedback,
  phoneFieldValueToDigits,
  type PhoneFieldValue
} from '@/components/ui/PhoneNumberField';
import { Athlete, AthleteLead, createAthleteLead, deactivateAthleteLead } from '@/services/athletes.service';
import { getPartnerTypeLabel } from '@/components/ui/PartnerTypeBadge';
import { formatShortDate } from '@/utils/format';
import ClientOrdersSearchModal from '@/pages/dashboard/ClientOrdersSearchModal';

interface AthleteLeadsModalProps {
  athlete: Athlete | null;
  leads: AthleteLead[];
  onClose: () => void;
  onMutated: () => Promise<void> | void;
}

const labelClassName = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]';

const iconButtonClassName =
  'inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-colors';

const EMPTY_PHONE_VALUE: PhoneFieldValue = { country: DEFAULT_PHONE_COUNTRY, nationalNumber: '' };

const formatLeadPhoneDisplay = (digits: string) => {
  const parsed = parsePhoneNumberFromString(`+${digits}`);
  return parsed ? parsed.formatInternational() : `+${digits}`;
};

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
        panelClassName="w-[min(640px,96vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        {athlete ? (
          formOpen ? (
            <form onSubmit={handleSubmit} className="space-y-6">
              <p className="text-sm text-[#9fb2ca]">
                Cadastre o telefone de um novo lead vinculado a este parceiro. Selecione o país para aplicar o DDI
                correto automaticamente.
              </p>

              {formError ? (
                <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
                  {formError}
                </div>
              ) : null}

              <label className="space-y-2">
                <span className={labelClassName}>Telefone</span>
                <p className="min-h-5 text-xs leading-5 text-[#8fa5bb]" aria-live="polite">
                  {getPhoneFieldFeedback(phoneValue)}
                </p>
                <PhoneNumberField value={phoneValue} onChange={setPhoneValue} disabled={saving} />
              </label>

              <div className="flex flex-col-reverse gap-3 border-t border-white/10 pt-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={resetForm}
                  disabled={saving}
                  className="w-full rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[160px]"
                >
                  {saving ? (
                    <Fragment>
                      <ButtonSpinner className="text-background" />
                      Adicionando...
                    </Fragment>
                  ) : (
                    'Adicionar lead'
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-[#9fb2ca]">
                  {athleteLeads.length} lead{athleteLeads.length === 1 ? '' : 's'} vinculado{athleteLeads.length === 1 ? '' : 's'}
                </p>
                {athleteLeads.length ? (
                  <button
                    type="button"
                    onClick={openCreateForm}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark"
                  >
                    <Plus className="h-4 w-4" />
                    Adicionar lead
                  </button>
                ) : null}
              </div>

              {athleteLeads.length ? (
                <div className="overflow-hidden rounded-xl border border-white/10 divide-y divide-white/5">
                  {athleteLeads.map((lead) => (
                    <div key={lead.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-sm font-medium text-[#edf5ff]">{formatLeadPhoneDisplay(lead.phone)}</p>
                        {lead.createdAt ? (
                          <p className="truncate text-xs text-[#8fa0b8]">Adicionado em {formatShortDate(lead.createdAt)}</p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Tooltip content="Vincular venda deste telefone a este parceiro">
                          <button
                            type="button"
                            onClick={() => setSalesSearchLead(lead)}
                            className={`${iconButtonClassName} hover:border-emerald-400/60 hover:bg-emerald-500/10 hover:text-emerald-300`}
                            aria-label={`Vincular venda do telefone ${formatLeadPhoneDisplay(lead.phone)} a este parceiro`}
                          >
                            <ShoppingBag className="h-4 w-4" />
                          </button>
                        </Tooltip>
                        <Tooltip content="Remover lead">
                          <button
                            type="button"
                            onClick={() => {
                              setDeactivateError(null);
                              setLeadToDeactivate(lead);
                            }}
                            className={`${iconButtonClassName} hover:border-rose-400/70 hover:bg-rose-500/10 hover:text-rose-300`}
                            aria-label={`Remover lead ${formatLeadPhoneDisplay(lead.phone)}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </Tooltip>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-10 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                    <Phone className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-base font-semibold text-[#eef5ff]">Nenhum lead vinculado a este parceiro.</p>
                    <p className="text-sm text-[#8fa0b8]">Adicione o telefone do primeiro contato interessado.</p>
                  </div>
                  <button
                    type="button"
                    onClick={openCreateForm}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark"
                  >
                    <Plus className="h-4 w-4" />
                    Adicionar lead
                  </button>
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
        panelClassName="w-[min(480px,94vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <div className="space-y-5">
          {deactivateError ? (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {deactivateError}
            </div>
          ) : null}

          <div className="space-y-2 text-sm text-[#d8e5f4]">
            <p>
              Deseja realmente desativar o lead{' '}
              <span className="font-semibold text-white">
                {leadToDeactivate ? formatLeadPhoneDisplay(leadToDeactivate.phone) : ''}
              </span>
              ?
            </p>
            <p className="text-[#9fb2ca]">
              Ele deixará de aparecer na listagem de leads ativos, mas o registro não será apagado.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setLeadToDeactivate(null);
                setDeactivateError(null);
              }}
              disabled={deactivating}
              className="w-full rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                void handleDeactivateLead();
              }}
              disabled={deactivating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(244,63,94,0.28)] transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-[170px]"
            >
              {deactivating ? (
                <Fragment>
                  <ButtonSpinner className="text-white" />
                  Removendo...
                </Fragment>
              ) : (
                'Desativar lead'
              )}
            </button>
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
