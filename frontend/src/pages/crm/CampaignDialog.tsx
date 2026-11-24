import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, X } from 'lucide-react';
import ModalShell from '@/components/ui/ModalShell';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { formatPhoneBR } from '@/utils/format';
import { GLASS_CARD, MODAL_BG } from '@/styles/glass';
import { createCampaign, getCrmSettings, previewAudience, type ClientFilters, type Objective, type SkipReason, type TemplateVariable } from '@/services/crm.service';
import { num } from '../dashboard/bi/format';
import { activeFilterCount, OBJECTIVE_LABEL, previewVariables, SKIP_LABEL, VARIABLE_LABEL } from './crm';
import { inputCls, Notice, SegmentBadge } from './CrmUi';

const Field = ({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) => (
  <label className="block min-w-0">
    <span className="mb-1 block text-[13px] font-medium text-text-primary">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-[12px] text-text-muted">{hint}</span>}
  </label>
);

const VARIABLES: TemplateVariable[] = ['first_name', 'full_name', 'segment'];

/**
 * Monta a campanha a partir do público filtrado: prévia de quem recebe e por que os outros ficam
 * de fora. Criar só salva o rascunho; o envio exige aprovação e o disparo ligado.
 */
const CampaignDialog = ({ open, filters, onClose, onCreated }: { open: boolean; filters: ClientFilters; onClose: () => void; onCreated?: (id: number) => void }) => {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [objective, setObjective] = useState<Objective>('reactivation');
  const [templateName, setTemplateName] = useState('');
  const [templateLanguage, setTemplateLanguage] = useState('pt_BR');
  const [variables, setVariables] = useState<TemplateVariable[]>(['first_name']);
  const [requireOptIn, setRequireOptIn] = useState(true);
  const [cooldownDays, setCooldownDays] = useState(7);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    setName('');
    setObjective('reactivation');
    setTemplateName('');
    setTemplateLanguage('pt_BR');
    setVariables(['first_name']);
    setRequireOptIn(true);
    setCooldownDays(7);
    setNotes('');
  }, [open]);

  const settings = useQuery({ queryKey: ['crm', 'settings'], queryFn: getCrmSettings, enabled: open, staleTime: 60_000 });
  const audienceInput = { filters, requireOptIn, cooldownDays, templateVariables: variables };
  const preview = useQuery({
    queryKey: ['crm', 'audience', audienceInput],
    queryFn: () => previewAudience(audienceInput),
    enabled: open,
    staleTime: 15_000
  });

  const create = useMutation({
    mutationFn: () =>
      createCampaign({
        name: name.trim(),
        objective,
        templateName: templateName.trim(),
        templateLanguage,
        templateVariables: variables,
        filters,
        requireOptIn,
        cooldownDays,
        notes: notes.trim() || null
      }),
    onSuccess: (result) => {
      toast.success('Campanha criada como rascunho', { description: `${num(result.eligible)} cliente(s) vão receber. Revise e aprove na aba Campanhas.` });
      void queryClient.invalidateQueries({ queryKey: ['crm', 'campaigns'] });
      onCreated?.(result.campaignId);
      onClose();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Falha ao criar a campanha.')
  });

  const objectiveInfo = settings.data?.objectives.find((item) => item.key === objective);
  const category = objectiveInfo?.category ?? (objective === 'service_notice' ? 'utility' : 'marketing');
  const templateValid = /^[a-z0-9_]{1,512}$/.test(templateName.trim());
  const canSubmit = name.trim().length > 0 && templateValid && (preview.data?.eligible ?? 0) > 0 && !create.isPending;
  const data = preview.data;

  return (
    <ModalShell open={open} title="Nova campanha" onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(760px,96vw)]')}>
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit) create.mutate();
        }}
      >
        {settings.data && !settings.data.dispatchEnabled && (
          <Notice tone="warn">
            O disparo de campanhas ainda está desligado: dá para montar e aprovar, mas o envio só liga depois da configuração na Hyperflow (rota, template aprovado na Meta e opt-out).
          </Notice>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Nome da campanha">
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="Ex.: Reativação Prata novembro" className={inputCls} autoFocus />
          </Field>
          <Field
            label="Objetivo"
            hint={
              category === 'marketing'
                ? 'Categoria do template: Marketing (toda oferta, promoção ou reativação é Marketing).'
                : 'Categoria do template: Utilidade. Só para aviso de serviço, sem oferta nem promoção.'
            }
          >
            <Select value={objective} onChange={(event) => setObjective(event.target.value as Objective)} className={inputCls}>
              {(Object.keys(OBJECTIVE_LABEL) as Objective[]).map((key) => (
                <option key={key} value={key}>
                  {OBJECTIVE_LABEL[key]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Template aprovado na Meta" hint={templateName && !templateValid ? 'Use o nome exato do template: letras minúsculas, números e _.' : 'Nome exato do template no canal phc brazil.'}>
            <input
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value.toLowerCase())}
              placeholder="ex.: campanha_ouro"
              className={clsx(inputCls, templateName && !templateValid && 'ring-1 ring-danger/60')}
            />
          </Field>
          <Field label="Idioma do template">
            <Select value={templateLanguage} onChange={(event) => setTemplateLanguage(event.target.value)} className={inputCls}>
              <option value="pt_BR">Português (pt_BR)</option>
              <option value="es">Espanhol (es)</option>
              <option value="en_US">Inglês (en_US)</option>
            </Select>
          </Field>
        </div>

        <div>
          <span className="mb-1 block text-[13px] font-medium text-text-primary">Variáveis do template</span>
          <span className="mb-2 block text-[12px] text-text-muted">Na ordem do template: a primeira vira {'{{1}}'}, a segunda {'{{2}}'}…</span>
          <div className="flex flex-wrap items-center gap-2">
            {variables.map((variable, index) => (
              <span key={index} className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1 text-[12.5px] text-text-primary">
                {`{{${index + 1}}}`} {VARIABLE_LABEL[variable]}
                <button type="button" onClick={() => setVariables(variables.filter((_, position) => position !== index))} aria-label="Remover variável" className="text-text-muted hover:text-danger">
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
            {variables.length < 5 && (
              <Select value="" onChange={(event) => event.target.value && setVariables([...variables, event.target.value as TemplateVariable])} className="h-8 w-[200px] text-[12.5px]">
                <option value="">+ Adicionar variável</option>
                {VARIABLES.map((variable) => (
                  <option key={variable} value={variable}>
                    {VARIABLE_LABEL[variable]}
                  </option>
                ))}
              </Select>
            )}
            {variables.length === 0 && <span className="text-[12.5px] text-text-muted">Sem variáveis (template fixo).</span>}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex items-start gap-2 text-[13px] text-text-secondary">
            <input type="checkbox" checked={requireOptIn} onChange={(event) => setRequireOptIn(event.target.checked)} className="mt-0.5" />
            <span>
              Só quem deu opt-in
              <span className="block text-[12px] text-text-muted">
                {requireOptIn ? 'Recomendado (LGPD e política da Meta).' : 'Atenção: inclui quem não tem consentimento registrado. Opt-out nunca recebe.'}
              </span>
            </span>
          </label>
          <Field label="Intervalo mínimo entre campanhas (dias)" hint="Quem recebeu campanha de Marketing nesse intervalo fica de fora.">
            <input type="number" min={0} max={90} value={cooldownDays} onChange={(event) => setCooldownDays(Math.min(90, Math.max(0, Number(event.target.value) || 0)))} className={inputCls} />
          </Field>
        </div>

        <Field label="Observações (opcional)">
          <input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} className={inputCls} placeholder="Ex.: oferta de 10% válida até 30/11" />
        </Field>

        <section className={clsx('space-y-3 p-3.5', GLASS_CARD)}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-text-primary">Prévia do público</h3>
            <span className="text-[12px] text-text-muted">
              {activeFilterCount(filters) > 0 ? `${activeFilterCount(filters)} filtro(s) da lista` : 'Todos os clientes (sem filtro)'}
              {data?.referenceDate && ` · classificação de ${data.referenceDate.split('-').reverse().join('/')}`}
            </span>
          </div>
          {preview.isPending ? (
            <div className="h-20 animate-pulse rounded-lg bg-white/[0.03]" />
          ) : preview.error || !data ? (
            <p className="text-[13px] text-danger">{preview.error instanceof Error ? preview.error.message : 'Falha ao calcular o público.'}</p>
          ) : (
            <>
              <p className="text-[13px] text-text-secondary">
                <strong className="text-[18px] font-semibold tabular-nums text-ok">{num(data.eligible)}</strong> de {num(data.total)} cliente(s) vão receber.
              </p>
              {data.total > data.eligible && (
                <ul className="grid grid-cols-1 gap-x-4 gap-y-0.5 text-[12.5px] text-text-secondary sm:grid-cols-2">
                  {(Object.keys(data.skipped) as SkipReason[])
                    .filter((reason) => data.skipped[reason] > 0)
                    .map((reason) => (
                      <li key={reason}>
                        {SKIP_LABEL[reason]}: <span className="tabular-nums text-text-primary">{num(data.skipped[reason])}</span>
                      </li>
                    ))}
                </ul>
              )}
              {data.sample.length > 0 && (
                <ul className="space-y-1 border-t border-white/[0.06] pt-2 text-[12.5px]">
                  {data.sample.map((client) => (
                    <li key={client.clientId} className="flex flex-wrap items-center gap-2 text-text-secondary">
                      <span className="text-text-primary">{client.name}</span>
                      <span className="text-text-muted">{formatPhoneBR(client.phone)}</span>
                      {client.segment && <SegmentBadge segment={client.segment} />}
                      {client.variables.length > 0 && <span className="text-text-muted">{previewVariables(client.variables)}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {data.eligible === 0 && (
                <Notice tone="warn">
                  Ninguém desse público pode receber.{requireOptIn && data.skipped.no_opt_in > 0 ? ' Registre o opt-in dos clientes (lista → cliente → WhatsApp) ou revise os filtros.' : ''}
                </Notice>
              )}
            </>
          )}
        </section>

        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" disabled={!canSubmit}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {create.isPending ? 'Criando…' : 'Criar rascunho'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
};

export default CampaignDialog;
