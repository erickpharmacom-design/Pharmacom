import { useState } from 'react';
import clsx from 'clsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Ban, CheckCircle2, Megaphone, Plus, Send } from 'lucide-react';
import Button from '@/components/ui/Button';
import ModalShell from '@/components/ui/ModalShell';
import SideDrawer from '@/components/ui/SideDrawer';
import Tabs from '@/components/ui/Tabs';
import { useAccess } from '@/hooks/useAccess';
import { formatPhoneBR } from '@/utils/format';
import { GLASS_CARD, GLASS_DIVIDER, MODAL_BG } from '@/styles/glass';
import {
  approveCampaign,
  cancelCampaign,
  getCampaign,
  getCrmSettings,
  launchCampaign,
  listCampaigns,
  type Campaign,
  type RecipientStatus
} from '@/services/crm.service';
import { num } from '../dashboard/bi/format';
import { ErrorState, Panel, SkeletonBlock } from '../dashboard/bi/ui';
import { brDate, CAMPAIGN_STATUS, describeFilters, OBJECTIVE_LABEL, previewVariables, RECIPIENT_STATUS, SKIP_LABEL, VARIABLE_LABEL } from './crm';
import { Notice, SegmentBadge } from './CrmUi';
import CampaignDialog from './CampaignDialog';

const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const StatusBadge = ({ campaign }: { campaign: Campaign }) => (
  <span className={clsx('inline-flex rounded-full px-2 py-0.5 text-[12px] font-medium', CAMPAIGN_STATUS[campaign.status].tone)}>{CAMPAIGN_STATUS[campaign.status].label}</span>
);

const RECIPIENT_TABS: { value: RecipientStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'eligible', label: 'Vão receber' },
  { value: 'queued', label: 'Na fila' },
  { value: 'sent', label: 'Enviadas' },
  { value: 'failed', label: 'Falhas' },
  { value: 'skipped', label: 'Fora do envio' }
];

const CampaignDrawer = ({ campaignId, onClose }: { campaignId: number | null; onClose: () => void }) => {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RecipientStatus | 'all'>('all');
  const [confirmLaunch, setConfirmLaunch] = useState(false);
  const query = useQuery({
    queryKey: ['crm', 'campaigns', campaignId, status],
    queryFn: () => getCampaign(campaignId!, status === 'all' ? null : status),
    enabled: campaignId !== null,
    // Enquanto envia, atualiza sozinho.
    refetchInterval: (current) => (current.state.data?.campaign.status === 'sending' ? 5_000 : false)
  });
  const settings = useQuery({ queryKey: ['crm', 'settings'], queryFn: getCrmSettings, enabled: campaignId !== null, staleTime: 60_000 });
  const data = query.data;
  const campaign = data?.campaign;

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['crm', 'campaigns'] });
  const approve = useMutation({
    mutationFn: () => approveCampaign(campaignId!),
    onSuccess: () => {
      toast.success('Campanha aprovada');
      refresh();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Falha ao aprovar.')
  });
  const launch = useMutation({
    mutationFn: () => launchCampaign(campaignId!),
    onSuccess: (result) => {
      setConfirmLaunch(false);
      toast.success(`${num(result.queued)} mensagem(ns) na fila`, {
        description: result.insideContactWindow ? 'O envio já começou.' : 'Fora da janela de contato: o envio começa no próximo horário permitido.'
      });
      refresh();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Falha ao enviar.')
  });
  const cancel = useMutation({
    mutationFn: () => cancelCampaign(campaignId!),
    onSuccess: () => {
      toast.success('Campanha cancelada');
      refresh();
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Falha ao cancelar.')
  });

  const windowText = settings.data
    ? `${settings.data.contactWindow.days.map((day) => WEEKDAYS[day]).join(', ')}, das ${settings.data.contactWindow.startHour}h às ${settings.data.contactWindow.endHour}h`
    : '';

  return (
    <SideDrawer open={campaignId !== null} onClose={onClose} title={campaign?.name ?? 'Campanha'} panelClassName={clsx(MODAL_BG, 'sm:w-[min(640px,96vw)]')}>
      {query.isPending ? (
        <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
      ) : query.error || !data || !campaign ? (
        <p className="text-[13px] text-danger">{query.error instanceof Error ? query.error.message : 'Falha ao carregar.'}</p>
      ) : (
        <div className="space-y-5">
          <div className={clsx('space-y-1.5 p-3.5 text-[13px] text-text-secondary', GLASS_CARD)}>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge campaign={campaign} />
              <span>
                {OBJECTIVE_LABEL[campaign.objective]} · {campaign.category === 'marketing' ? 'Marketing' : 'Utilidade'}
              </span>
            </div>
            <p>
              Template <strong className="font-medium text-text-primary">{campaign.templateName}</strong> ({campaign.templateLanguage})
              {campaign.templateVariables.length > 0 && ` · ${campaign.templateVariables.map((variable, index) => `{{${index + 1}}} ${VARIABLE_LABEL[variable]}`).join(', ')}`}
            </p>
            <p>
              Público da classificação de {brDate(campaign.referenceDate)} · {campaign.requireOptIn ? 'só com opt-in' : 'inclui quem não tem opt-in registrado'} · intervalo
              mínimo {num(campaign.cooldownDays)} dia(s)
            </p>
            <p className="text-[12.5px] text-text-muted">{describeFilters(campaign.filters).join(' · ') || 'Todos os clientes (sem filtro)'}</p>
            {campaign.notes && <p className="text-[12.5px] text-text-muted">Obs.: {campaign.notes}</p>}
            <p className="text-[12px] text-text-muted">
              Criada {dateTime(campaign.createdAt)}
              {campaign.createdByEmail && ` por ${campaign.createdByEmail}`}
              {campaign.approvedAt && ` · aprovada ${dateTime(campaign.approvedAt)}${campaign.approvedByEmail ? ` por ${campaign.approvedByEmail}` : ''}`}
              {campaign.launchedAt && ` · enviada ${dateTime(campaign.launchedAt)}`}
              {campaign.finishedAt && ` · concluída ${dateTime(campaign.finishedAt)}`}
              {campaign.cancelledAt && ` · cancelada ${dateTime(campaign.cancelledAt)}`}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {(['eligible', 'queued', 'sent', 'failed', 'skipped', 'cancelled'] as const).map((key) => (
              <div key={key} className="rounded-xl bg-background/60 px-2.5 py-2">
                <span className="block text-[11.5px] text-text-muted">{RECIPIENT_STATUS[key]}</span>
                <span className="block text-[16px] font-semibold tabular-nums text-text-primary">{num(campaign.counts[key])}</span>
              </div>
            ))}
          </div>

          {!data.dispatchEnabled && ['draft', 'approved'].includes(campaign.status) && (
            <Notice tone="warn">Disparo de campanhas desligado. A campanha pode ser aprovada; o botão Enviar libera quando a Hyperflow estiver configurada.</Notice>
          )}

          <div className="flex flex-wrap gap-2">
            {campaign.status === 'draft' && can('crm', 'admin') && (
              <Button variant="primary" size="sm" onClick={() => approve.mutate()} disabled={approve.isPending}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Aprovar
              </Button>
            )}
            {campaign.status === 'approved' && can('crm', 'admin') && (
              <Button variant="primary" size="sm" onClick={() => setConfirmLaunch(true)} disabled={!data.dispatchEnabled}>
                <Send className="h-4 w-4" aria-hidden="true" />
                Enviar
              </Button>
            )}
            {['draft', 'approved', 'sending'].includes(campaign.status) && can('crm', 'edit') && (
              <Button size="sm" onClick={() => cancel.mutate()} disabled={cancel.isPending} className="text-danger">
                <Ban className="h-4 w-4" aria-hidden="true" />
                {campaign.status === 'sending' ? 'Parar envio' : 'Cancelar'}
              </Button>
            )}
          </div>

          <section>
            <Tabs dense items={RECIPIENT_TABS} value={status} onChange={(value) => setStatus(value as RecipientStatus | 'all')} />
            <div className="mt-2 max-h-[420px] overflow-auto [scrollbar-width:thin]">
              {data.recipients.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-text-muted">Ninguém nesta situação.</p>
              ) : (
                <ul className="divide-y divide-white/[0.06] text-[13px]">
                  {data.recipients.map((recipient) => (
                    <li key={recipient.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-text-primary">{recipient.name}</span>
                        <span className="block text-[12px] text-text-muted">
                          {formatPhoneBR(recipient.phone) || recipient.phone || 'sem telefone'}
                          {recipient.variables.length > 0 && ` · ${previewVariables(recipient.variables)}`}
                        </span>
                      </span>
                      {recipient.segment && <SegmentBadge segment={recipient.segment} />}
                      <span className="text-[12.5px] text-text-secondary">
                        {RECIPIENT_STATUS[recipient.status]}
                        {recipient.skipReason && ` · ${SKIP_LABEL[recipient.skipReason]}`}
                        {recipient.sentAt && ` · ${dateTime(recipient.sentAt)}`}
                      </span>
                      {recipient.error && <span className="w-full text-[12px] text-danger">{recipient.error}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {data.recipients.length >= 500 && <p className="mt-1 text-[12px] text-text-muted">Mostrando os 500 primeiros.</p>}
          </section>

          <ModalShell open={confirmLaunch} title="Enviar campanha" onClose={() => setConfirmLaunch(false)} panelClassName={clsx(MODAL_BG, 'w-[min(480px,94vw)]')}>
            <div className="space-y-4 text-[13.5px] text-text-secondary">
              <p>
                Vai enviar o template <strong className="text-text-primary">{campaign.templateName}</strong> para{' '}
                <strong className="text-text-primary">{num(campaign.counts.eligible)}</strong> cliente(s) pelo WhatsApp.
              </p>
              <ul className="list-disc space-y-1 pl-5 text-[13px]">
                <li>Quem pedir opt-out até o envio sai automaticamente.</li>
                <li>Janela de contato: {windowText}. Fora dela, o envio espera o próximo horário.</li>
                <li>Cada cliente recebe uma vez; dá para parar o envio a qualquer momento.</li>
              </ul>
              <div className="flex justify-end gap-2">
                <Button onClick={() => setConfirmLaunch(false)}>Voltar</Button>
                <Button variant="primary" onClick={() => launch.mutate()} disabled={launch.isPending}>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {launch.isPending ? 'Enviando…' : 'Confirmar envio'}
                </Button>
              </div>
            </div>
          </ModalShell>
        </div>
      )}
    </SideDrawer>
  );
};

const CrmCampaignsTab = () => {
  const { can } = useAccess();
  const [openId, setOpenId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const query = useQuery({ queryKey: ['crm', 'campaigns'], queryFn: listCampaigns, staleTime: 30_000 });
  const settings = useQuery({ queryKey: ['crm', 'settings'], queryFn: getCrmSettings, staleTime: 60_000 });

  return (
    <div className="space-y-4">
      {settings.data && !settings.data.dispatchEnabled && (
        <Notice tone="warn">
          Disparo de campanhas desligado: dá para montar, revisar e aprovar campanhas. O envio liga quando a Hyperflow estiver configurada (rota de campanha, template de Marketing
          aprovado e descadastro “SAIR”).
        </Notice>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-text-secondary">Monte o público na aba Clientes (“Criar campanha com este público”) ou comece do zero aqui.</p>
        {can('crm', 'create') && (
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nova campanha
          </Button>
        )}
      </div>

      {query.isPending ? (
        <SkeletonBlock height={240} />
      ) : query.error ? (
        <ErrorState message={query.error instanceof Error ? query.error.message : 'Falha ao carregar as campanhas.'} onRetry={() => void query.refetch()} />
      ) : (query.data ?? []).length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <Megaphone className="h-6 w-6 text-text-muted" aria-hidden="true" />
            <p className="text-[13px] text-text-muted">Nenhuma campanha ainda.</p>
          </div>
        </Panel>
      ) : (
        <Panel className="p-0 sm:p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className={clsx('whitespace-nowrap border-b text-[12px] text-text-muted', GLASS_DIVIDER)}>
                  <th className="px-3 py-2.5 font-medium">Campanha</th>
                  <th className="px-3 py-2.5 font-medium">Situação</th>
                  <th className="hidden px-3 py-2.5 font-medium md:table-cell">Template</th>
                  <th className="px-3 py-2.5 text-right font-medium">Público</th>
                  <th className="hidden px-3 py-2.5 text-right font-medium sm:table-cell">Enviadas</th>
                  <th className="hidden px-3 py-2.5 font-medium md:table-cell">Criada</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {(query.data ?? []).map((campaign) => (
                  <tr key={campaign.id} onClick={() => setOpenId(campaign.id)} className={clsx('cursor-pointer border-b last:border-b-0 hover:bg-white/[0.03]', GLASS_DIVIDER)}>
                    <td className="px-3 py-2">
                      <span className="block font-medium text-text-primary">{campaign.name}</span>
                      <span className="block text-[12px] text-text-muted">
                        {OBJECTIVE_LABEL[campaign.objective]} · {campaign.category === 'marketing' ? 'Marketing' : 'Utilidade'}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge campaign={campaign} />
                    </td>
                    <td className="hidden px-3 py-2 text-text-secondary md:table-cell">{campaign.templateName}</td>
                    <td className="px-3 py-2 text-right text-text-primary">
                      {num(campaign.counts.eligible + campaign.counts.queued + campaign.counts.sent + campaign.counts.failed)}
                      <span className="block text-[11.5px] text-text-muted">{num(campaign.counts.skipped)} fora</span>
                    </td>
                    <td className="hidden px-3 py-2 text-right text-text-secondary sm:table-cell">
                      {num(campaign.counts.sent)}
                      {campaign.counts.failed > 0 && <span className="block text-[11.5px] text-danger">{num(campaign.counts.failed)} falha(s)</span>}
                    </td>
                    <td className="hidden px-3 py-2 text-text-secondary md:table-cell">
                      {dateTime(campaign.createdAt)}
                      {campaign.createdByEmail && <span className="block text-[11.5px] text-text-muted">{campaign.createdByEmail}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <CampaignDrawer campaignId={openId} onClose={() => setOpenId(null)} />
      <CampaignDialog open={creating} filters={{}} onClose={() => setCreating(false)} onCreated={(id) => setOpenId(id)} />
    </div>
  );
};

export default CrmCampaignsTab;
