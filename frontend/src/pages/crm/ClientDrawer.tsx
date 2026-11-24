import { useState } from 'react';
import clsx from 'clsx';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import SideDrawer from '@/components/ui/SideDrawer';
import Button from '@/components/ui/Button';
import { useAccess } from '@/hooks/useAccess';
import { formatPhoneBR } from '@/utils/format';
import { GLASS_CARD, MODAL_BG } from '@/styles/glass';
import { getClientTimeline, saveClientConsent } from '@/services/crm.service';
import { brl, num } from '../dashboard/bi/format';
import { brDate, formatScore, CONSENT_LABEL, MOVEMENT_LABEL, MOVEMENT_TONE, RECIPIENT_STATUS, SKIP_LABEL } from './crm';
import { inputCls, SegmentBadge } from './CrmUi';

const dateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

/** Linha do tempo do cliente: mudanças de segmento, consentimento e campanhas recebidas. */
const ClientDrawer = ({ clientId, onClose }: { clientId: number | null; onClose: () => void }) => {
  const { can } = useAccess();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const query = useQuery({
    queryKey: ['crm', 'timeline', clientId],
    queryFn: () => getClientTimeline(clientId!),
    enabled: clientId !== null
  });
  const data = query.data;
  const currentConsent = data?.consents[0]?.status ?? null;

  const consent = useMutation({
    mutationFn: (status: 'opt_in' | 'opt_out') => saveClientConsent(clientId!, status, note.trim() || null),
    onSuccess: (_, status) => {
      toast.success(status === 'opt_in' ? 'Opt-in registrado' : 'Opt-out registrado');
      setNote('');
      void queryClient.invalidateQueries({ queryKey: ['crm'] });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Falha ao salvar o consentimento.')
  });

  const latest = data?.snapshots[0];

  return (
    <SideDrawer open={clientId !== null} onClose={onClose} title={data?.client.name ?? 'Cliente'} panelClassName={MODAL_BG}>
      {query.isPending ? (
        <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" />
      ) : query.error || !data ? (
        <p className="text-[13px] text-danger">{query.error instanceof Error ? query.error.message : 'Falha ao carregar.'}</p>
      ) : (
        <div className="space-y-6">
          <div className={clsx('space-y-1 p-3.5', GLASS_CARD)}>
            <div className="flex flex-wrap items-center gap-2">
              <SegmentBadge segment={latest?.segment ?? 'none'} />
              {latest && (
                <span className="text-[12.5px] tabular-nums text-text-secondary">
                  {num(latest.position)}º de {num(latest.baseSize)} · score {formatScore(latest.score)}
                </span>
              )}
            </div>
            <p className="text-[13px] text-text-secondary">{data.client.phone ? formatPhoneBR(data.client.phone) : 'Sem telefone'}</p>
            {latest && (
              <p className="text-[13px] tabular-nums text-text-secondary">
                {brl(latest.revenue)} em {num(latest.orders)} pedido(s) até {brDate(latest.referenceDate)}
              </p>
            )}
          </div>

          <section>
            <h3 className="mb-2 text-[14px] font-semibold text-text-primary">WhatsApp de marketing</h3>
            <p className="text-[13px] text-text-secondary">
              Situação: <strong className="font-medium text-text-primary">{CONSENT_LABEL[currentConsent ?? 'unknown']}</strong>
            </p>
            {can('crm', 'edit') && (
              <div className="mt-2 space-y-2">
                <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} placeholder="Observação (ex.: aceitou pelo WhatsApp em 24/11)" className={inputCls} />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => consent.mutate('opt_in')} disabled={consent.isPending || currentConsent === 'opt_in'}>
                    Registrar opt-in
                  </Button>
                  <Button size="sm" onClick={() => consent.mutate('opt_out')} disabled={consent.isPending || currentConsent === 'opt_out'} className="text-danger">
                    Registrar opt-out
                  </Button>
                </div>
                <p className="text-[12px] text-text-muted">Toda mudança fica registrada com data e usuário. Opt-out bloqueia qualquer campanha.</p>
              </div>
            )}
            {data.consents.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-[12.5px]">
                {data.consents.map((event, index) => (
                  <li key={index} className="text-text-secondary">
                    <span className={event.status === 'opt_out' ? 'text-danger' : 'text-ok'}>{CONSENT_LABEL[event.status]}</span> · {dateTime(event.createdAt)} ·{' '}
                    {event.source === 'hyperflow' ? 'pelo WhatsApp' : (event.userEmail ?? 'manual')}
                    {event.note && <span className="block text-text-muted">{event.note}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-[14px] font-semibold text-text-primary">Histórico de classificação</h3>
            {data.snapshots.length === 0 ? (
              <p className="text-[13px] text-text-muted">Sem compra paga: ainda não entrou na segmentação.</p>
            ) : (
              <ol className="space-y-2">
                {data.snapshots.map((snapshot) => (
                  <li key={snapshot.referenceDate} className="flex flex-wrap items-center gap-2 text-[13px]">
                    <span className="w-[78px] shrink-0 tabular-nums text-text-muted">{brDate(snapshot.referenceDate)}</span>
                    {snapshot.previousSegment && (
                      <>
                        <SegmentBadge segment={snapshot.previousSegment} />
                        <span className="text-text-muted">→</span>
                      </>
                    )}
                    <SegmentBadge segment={snapshot.segment} />
                    <span className={clsx('text-[12.5px]', MOVEMENT_TONE[snapshot.movement])}>{MOVEMENT_LABEL[snapshot.movement]}</span>
                    <span className="text-[12px] tabular-nums text-text-muted">
                      score {formatScore(snapshot.score)} · {num(snapshot.position)}º/{num(snapshot.baseSize)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-2 text-[12px] text-text-muted">Mostra as mudanças e a classificação mais recente (dias sem mudança ficam de fora).</p>
          </section>

          <section>
            <h3 className="mb-2 text-[14px] font-semibold text-text-primary">Campanhas</h3>
            {data.messages.length === 0 ? (
              <p className="text-[13px] text-text-muted">Nenhuma campanha para este cliente.</p>
            ) : (
              <ul className="space-y-1.5 text-[13px]">
                {data.messages.map((message) => (
                  <li key={`${message.campaignId}`} className="text-text-secondary">
                    <span className="text-text-primary">{message.campaign}</span> · {RECIPIENT_STATUS[message.status]}
                    {message.skipReason && ` (${SKIP_LABEL[message.skipReason]})`}
                    {message.sentAt && ` · ${dateTime(message.sentAt)}`}
                    {message.error && <span className="block text-[12px] text-danger">{message.error}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </SideDrawer>
  );
};

export default ClientDrawer;
