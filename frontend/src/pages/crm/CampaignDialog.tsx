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
import { activeFilterCount, cleanFilters, OBJECTIVE_LABEL, previewVariables, SEGMENT_INFO, SKIP_LABEL, VARIABLE_LABEL } from './crm';
import { ChipGroup, inputCls, Notice, RangeField, SegmentBadge } from './CrmUi';

const Field = ({ label, hint, aside, children }: { label: string; hint?: string; aside?: React.ReactNode; children: React.ReactNode }) => (
  <label className="block min-w-0">
    <span className="mb-1.5 flex items-center justify-between gap-2 text-[12.5px] font-medium text-text-secondary">
      {label}
      {aside}
    </span>
    {children}
    {hint && <span className="mt-1 block text-[12px] text-text-muted">{hint}</span>}
  </label>
);

/** Bloco numerado do formulário: título forte, descrição curta e o conteúdo logo abaixo. */
const Step = ({ n, title, description, children }: { n: number; title: string; description: string; children: React.ReactNode }) => (
  <section className="space-y-4 border-t border-white/[0.06] pt-5 first:border-t-0 first:pt-0">
    <header className="flex items-start gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[12px] font-semibold text-primary">{n}</span>
      <div>
        <h3 className="text-[15px] font-semibold text-text-primary">{title}</h3>
        <p className="text-[12.5px] text-text-muted">{description}</p>
      </div>
    </header>
    <div className="space-y-4 sm:pl-9">{children}</div>
  </section>
);

// Templates de campanha aprovados no canal phc brazil (sugestões; outro nome aprovado também vale).
const TEMPLATE_SUGGESTIONS = ['campanha_crm_ouro', 'campanha_crm_prata', 'campanha_crm_bronze'];

const VARIABLES: TemplateVariable[] = ['first_name', 'full_name', 'segment'];
const SEGMENT_OPTIONS = (['gold', 'silver', 'bronze', 'none'] as const).map((value) => ({ value, label: SEGMENT_INFO[value].label }));

// Situação pela última compra, igual ao painel de clientes do Início: em risco = 61 a 180 dias, perdido = mais de 180.
type Situation = 'at_risk' | 'lost';
const SITUATION_OPTIONS: { value: Situation; label: string }[] = [
  { value: 'at_risk', label: 'Em risco (61 a 180 dias sem comprar)' },
  { value: 'lost', label: 'Perdido (mais de 180 dias)' }
];
const situationsOf = (filters: ClientFilters): Situation[] => {
  const min = filters.min_days_since ?? null;
  const max = filters.max_days_since ?? null;
  if (min === 61 && max === 180) return ['at_risk'];
  if (min === 181 && max === null) return ['lost'];
  if (min === 61 && max === null) return ['at_risk', 'lost'];
  return [];
};
const situationRange = (situations: Situation[]): Pick<ClientFilters, 'min_days_since' | 'max_days_since'> => {
  const atRisk = situations.includes('at_risk');
  const lost = situations.includes('lost');
  if (atRisk && lost) return { min_days_since: 61, max_days_since: null };
  if (atRisk) return { min_days_since: 61, max_days_since: 180 };
  if (lost) return { min_days_since: 181, max_days_since: null };
  return { min_days_since: null, max_days_since: null };
};

/**
 * Monta a campanha a partir do público filtrado: prévia de quem recebe e por que os outros ficam
 * de fora. Criar só salva o rascunho; o envio exige aprovação e o disparo ligado.
 */
const CampaignDialog = ({ open, filters: initialFilters, onClose, onCreated }: { open: boolean; filters: ClientFilters; onClose: () => void; onCreated?: (id: number) => void }) => {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [objective, setObjective] = useState<Objective>('reactivation');
  const [templateName, setTemplateName] = useState('');
  const [templateLanguage, setTemplateLanguage] = useState('pt_BR');
  const [variables, setVariables] = useState<TemplateVariable[]>(['first_name']);
  const [requireOptIn, setRequireOptIn] = useState(false);
  const [cooldownDays, setCooldownDays] = useState(7);
  const [notes, setNotes] = useState('');
  // Público: começa com os filtros da lista (se vier de lá) e pode ser ajustado aqui.
  const [audience, setAudience] = useState<ClientFilters>(initialFilters);
  const filters = cleanFilters(audience);
  const updateAudience = (patch: Partial<ClientFilters>) => setAudience((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (!open) return;
    setAudience(initialFilters);
    setName('');
    setObjective('reactivation');
    setTemplateName('');
    setTemplateLanguage('pt_BR');
    setVariables(['first_name']);
    setRequireOptIn(false);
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
        className="space-y-6"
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

        <Step n={1} title="Campanha" description="Como ela vai aparecer na lista de campanhas.">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Nome">
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="Ex.: Reativação Prata novembro" className={inputCls} autoFocus />
            </Field>
            <Field
              label="Objetivo"
              aside={
                <span className={clsx('rounded-full px-2 py-0.5 text-[11px] font-medium', category === 'marketing' ? 'bg-primary/10 text-primary' : 'bg-ok/10 text-ok')}>
                  {category === 'marketing' ? 'Marketing' : 'Utilidade'}
                </span>
              }
              hint={category === 'marketing' ? undefined : 'Só aviso de serviço, sem oferta nem promoção.'}
            >
              <Select value={objective} onChange={(event) => setObjective(event.target.value as Objective)} className={inputCls}>
                {(Object.keys(OBJECTIVE_LABEL) as Objective[]).map((key) => (
                  <option key={key} value={key}>
                    {OBJECTIVE_LABEL[key]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Observações (opcional)">
            <input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} className={inputCls} placeholder="Ex.: oferta de 10% válida até 30/11" />
          </Field>
        </Step>

        <Step n={2} title="Mensagem" description="O template aprovado na Meta que o cliente recebe no WhatsApp.">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_200px]">
            <Field label="Template" hint={templateName && !templateValid ? 'Use o nome exato do template: letras minúsculas, números e _.' : undefined}>
              <input
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value.toLowerCase())}
                placeholder="ex.: campanha_crm_ouro"
                list="crm-template-suggestions"
                className={clsx(inputCls, templateName && !templateValid && 'ring-1 ring-danger/60')}
              />
              <datalist id="crm-template-suggestions">
                {TEMPLATE_SUGGESTIONS.map((template) => (
                  <option key={template} value={template} />
                ))}
              </datalist>
            </Field>
            <Field label="Idioma">
              <Select value={templateLanguage} onChange={(event) => setTemplateLanguage(event.target.value)} className={inputCls}>
                <option value="pt_BR">Português (pt_BR)</option>
                <option value="es">Espanhol (es)</option>
                <option value="en_US">Inglês (en_US)</option>
              </Select>
            </Field>
          </div>
          <div>
            <span className="mb-1.5 block text-[12.5px] font-medium text-text-secondary">
              Variáveis <span className="font-normal text-text-muted">· na ordem do template: a primeira vira {'{{1}}'}, a segunda {'{{2}}'}…</span>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {variables.map((variable, index) => (
                <span key={index} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 text-[12.5px] text-text-primary">
                  <span className="font-mono text-text-muted">{`{{${index + 1}}}`}</span> {VARIABLE_LABEL[variable]}
                  <button type="button" onClick={() => setVariables(variables.filter((_, position) => position !== index))} aria-label="Remover variável" className="text-text-muted hover:text-danger">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
              {variables.length < 5 && (
                <Select value="" onChange={(event) => event.target.value && setVariables([...variables, event.target.value as TemplateVariable])} className="h-8 w-[190px] text-[12.5px]">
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
        </Step>

        <Step
          n={3}
          title="Quem recebe"
          description={`Escolha o público e confira a prévia${data?.referenceDate ? ` · classificação de ${data.referenceDate.split('-').reverse().join('/')}` : ''}.`}
        >
          <div className="space-y-3 rounded-xl bg-white/[0.03] p-3">
            <ChipGroup label="Segmento (nenhum marcado = todos)" options={SEGMENT_OPTIONS} value={audience.segments ?? []} onChange={(segments) => updateAudience({ segments })} />
            <ChipGroup label="Situação" options={SITUATION_OPTIONS} value={situationsOf(audience)} onChange={(situations) => updateAudience(situationRange(situations))} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <RangeField label="Dias sem comprar" min={audience.min_days_since} max={audience.max_days_since} onChange={(min_days_since, max_days_since) => updateAudience({ min_days_since, max_days_since })} />
              <RangeField label="Faturamento (R$)" prefix="R$" step={50} min={audience.min_revenue} max={audience.max_revenue} onChange={(min_revenue, max_revenue) => updateAudience({ min_revenue, max_revenue })} />
              <RangeField label="Nº de pedidos" min={audience.min_orders} max={audience.max_orders} onChange={(min_orders, max_orders) => updateAudience({ min_orders, max_orders })} />
            </div>
            {activeFilterCount(filters) > 0 && (
              <button type="button" onClick={() => setAudience({})} className="text-[12px] text-text-muted underline-offset-2 hover:text-text-primary hover:underline">
                Limpar filtros ({activeFilterCount(filters)})
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex items-start gap-2.5 rounded-xl bg-white/[0.03] p-3 text-[13px] text-text-primary">
              <input type="checkbox" checked={requireOptIn} onChange={(event) => setRequireOptIn(event.target.checked)} className="mt-0.5" />
              <span>
                Só quem deu opt-in
                <span className="mt-0.5 block text-[12px] text-text-muted">
                  {requireOptIn ? 'Só quem tem o aceite registrado.' : 'Inclui quem não tem aceite registrado. Quem recusou nunca recebe.'}
                </span>
              </span>
            </label>
            <label className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] p-3 text-[13px] text-text-primary">
              <span>
                Intervalo entre campanhas
                <span className="mt-0.5 block text-[12px] text-text-muted">Quem recebeu Marketing nesses dias fica de fora.</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-[12.5px] text-text-muted">
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={cooldownDays}
                  onChange={(event) => setCooldownDays(Math.min(90, Math.max(0, Number(event.target.value) || 0)))}
                  className={clsx(inputCls, 'w-16 text-center')}
                  aria-label="Intervalo mínimo entre campanhas em dias"
                />
                dias
              </span>
            </label>
          </div>

          <div className={clsx('space-y-3 p-4', GLASS_CARD)}>
            {preview.isPending ? (
              <div className="h-20 animate-pulse rounded-lg bg-white/[0.03]" />
            ) : preview.error || !data ? (
              <p className="text-[13px] text-danger">{preview.error instanceof Error ? preview.error.message : 'Falha ao calcular o público.'}</p>
            ) : (
              <>
                <div className="flex items-baseline gap-2">
                  <strong className={clsx('text-[28px] font-semibold leading-none tabular-nums', data.eligible > 0 ? 'text-ok' : 'text-text-muted')}>{num(data.eligible)}</strong>
                  <span className="text-[13px] text-text-secondary">de {num(data.total)} cliente(s) vão receber</span>
                </div>
                {data.total > data.eligible && (
                  <ul className="flex flex-wrap gap-1.5 text-[12px]">
                    {(Object.keys(data.skipped) as SkipReason[])
                      .filter((reason) => data.skipped[reason] > 0)
                      .map((reason) => (
                        <li key={reason} className="rounded-full bg-white/[0.05] px-2.5 py-1 text-text-secondary">
                          {SKIP_LABEL[reason]}: <span className="tabular-nums text-text-primary">{num(data.skipped[reason])}</span>
                        </li>
                      ))}
                  </ul>
                )}
                {data.sample.length > 0 && (
                  <ul className="space-y-1 border-t border-white/[0.06] pt-3 text-[12.5px]">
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
                    Ninguém desse público pode receber.{requireOptIn && data.skipped.no_opt_in > 0 ? ' Desmarque "Só quem deu opt-in" ou registre o aceite dos clientes.' : ' Revise os filtros.'}
                  </Notice>
                )}
              </>
            )}
          </div>
        </Step>

        <div className="flex flex-wrap justify-end gap-2 border-t border-white/[0.06] pt-4">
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
