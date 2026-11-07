import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import ModalShell from '@/components/ui/ModalShell';
import Button from '@/components/ui/Button';
import MoneyInput from '@/components/ui/MoneyInput';
import { MODAL_BG } from '@/styles/glass';
import { DecimalInput } from '@/pages/purchases/PurchaseDialogs';
import { getFinanceGoals, saveFinanceGoals, type FinanceGoals } from '@/services/finance-reports.service';
import { Field } from './AccountDialogs';

const EMPTY: FinanceGoals = { grossMarginMin: null, ebitdaMarginMin: null, cashMin: null, runwayMinMonths: null, cacMax: null, merMin: null };

/** Metas financeiras (RN-110, RN-111): começam em branco; meta em branco não gera alerta. */
const FinanceGoalsDialog = ({ open, canEdit, onClose }: { open: boolean; canEdit: boolean; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const [goals, setGoals] = useState<FinanceGoals>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    getFinanceGoals()
      .then(setGoals)
      .catch((error) => toast.error(error instanceof Error ? error.message : 'Falha ao carregar as metas.'))
      .finally(() => setLoading(false));
  }, [open]);

  const set = (key: keyof FinanceGoals) => (value: number | null) => setGoals((current) => ({ ...current, [key]: value }));

  const save = async () => {
    setBusy(true);
    try {
      await saveFinanceGoals(goals);
      toast.success('Metas salvas.');
      await queryClient.invalidateQueries({ queryKey: ['finance'] });
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell open={open} title="Metas financeiras" onClose={onClose} panelClassName={MODAL_BG}>
      <div className="space-y-4">
        <p className="text-[13px] text-text-secondary">
          Deixe em branco o que não quiser acompanhar: meta em branco não gera alerta. Os alertas aparecem no sino de pontos de atenção.
        </p>
        <fieldset disabled={!canEdit || loading} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Margem bruta mínima (%)" hint="Do último mês fechado">
            <DecimalInput value={goals.grossMarginMin} onChange={set('grossMarginMin')} placeholder="Em branco" />
          </Field>
          <Field label="Margem EBITDA mínima (%)" hint="Do último mês fechado">
            <DecimalInput value={goals.ebitdaMarginMin} onChange={set('ebitdaMarginMin')} placeholder="Em branco" />
          </Field>
          <Field label="Saldo mínimo de caixa" hint="Previsão dos próximos 91 dias">
            <MoneyInput value={goals.cashMin} onChange={set('cashMin')} placeholder="Em branco" />
          </Field>
          <Field label="Runway mínimo (meses)">
            <DecimalInput value={goals.runwayMinMonths} onChange={set('runwayMinMonths')} placeholder="Em branco" />
          </Field>
          <Field label="CAC máximo" hint="Custo por cliente novo">
            <MoneyInput value={goals.cacMax} onChange={set('cacMax')} placeholder="Em branco" />
          </Field>
          <Field label="MER mínimo" hint="Receita ÷ marketing, ex.: 4">
            <DecimalInput value={goals.merMin} onChange={set('merMin')} placeholder="Em branco" />
          </Field>
        </fieldset>
        <p className="text-[12.5px] text-text-muted">A meta de faturamento do mês continua no painel, em Visão executiva.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {canEdit ? 'Cancelar' : 'Fechar'}
          </Button>
          {canEdit && (
            <Button variant="primary" onClick={() => void save()} disabled={busy || loading}>
              {busy ? 'Salvando…' : 'Salvar metas'}
            </Button>
          )}
        </div>
      </div>
    </ModalShell>
  );
};

export default FinanceGoalsDialog;
