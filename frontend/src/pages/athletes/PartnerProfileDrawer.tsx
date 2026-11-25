import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Users, Wallet } from 'lucide-react';
import SideDrawer from '@/components/ui/SideDrawer';
import Button from '@/components/ui/Button';
import { getPartnerTypeLabel } from '@/components/ui/PartnerTypeBadge';
import { getPartnerHistory, isOrganicPartner, type Athlete, type PartnerHistoryCycle } from '@/services/athletes.service';
import { formatCurrency } from '@/utils/format';
import { GLASS_CARD, MODAL_BG } from '@/styles/glass';
import PartnerInfoTip from './PartnerInfoTip';

const br = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const short = (iso: string) => br(iso).slice(0, 5);
const pct = (value: number) => `${Math.round(value).toLocaleString('pt-BR')}%`;
const tone = (value: number) => (value >= 0 ? 'text-ok' : 'text-danger');

// Mesma conta do "Resultado por parceiro" do Início: vendas − CMV − permuta entregue; retorno = resultado ÷ entregue.
const deliveredOf = (cycle: Pick<PartnerHistoryCycle, 'paidProducts' | 'paidCash'>) => cycle.paidProducts + cycle.paidCash;
const resultOf = (cycle: PartnerHistoryCycle) => cycle.salesAmount - cycle.salesCmv - deliveredOf(cycle);
const returnOf = (result: number, delivered: number) => (delivered > 0 ? (result / delivered) * 100 : null);

const Card = ({ label, help, children }: { label: string; help: string; children: React.ReactNode }) => (
  <div className={clsx('min-w-0 p-3.5', GLASS_CARD)}>
    <span className="flex items-center gap-1.5 text-[12.5px] text-text-secondary">
      {label}
      <PartnerInfoTip text={help} />
    </span>
    <div className="mt-1">{children}</div>
  </div>
);

/** Ficha do parceiro: o mês atual em cartões e o histórico mês a mês, com o acumulado. */
const PartnerProfileDrawer = ({
  partner,
  leadsCount,
  onClose,
  onEdit,
  onPay,
  onLeads
}: {
  partner: Athlete | null;
  leadsCount: number;
  onClose: () => void;
  onEdit: (partner: Athlete) => void;
  onPay: (partner: Athlete) => void;
  onLeads: (partner: Athlete) => void;
}) => {
  const query = useQuery({
    queryKey: ['partners', 'history', partner?.id],
    queryFn: () => getPartnerHistory(partner!.id),
    enabled: Boolean(partner)
  });
  const history = query.data ?? [];
  const current = history.find((cycle) => cycle.isCurrent) ?? null;
  const totals = history.reduce(
    (sum, cycle) => ({
      delivered: sum.delivered + deliveredOf(cycle),
      sales: sum.sales + cycle.salesAmount,
      count: sum.count + cycle.salesCount,
      result: sum.result + resultOf(cycle),
      newClients: sum.newClients + cycle.newClients
    }),
    { delivered: 0, sales: 0, count: 0, result: 0, newClients: 0 }
  );
  const totalReturn = returnOf(totals.result, totals.delivered);
  const organic = partner ? isOrganicPartner(partner.profileType) && !partner.sponsorshipDueDate : false;

  return (
    <SideDrawer open={Boolean(partner)} onClose={onClose} title={partner?.name} panelClassName={`lg:max-w-3xl ${MODAL_BG}`}>
      {partner ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 text-[13px] text-text-secondary">
              <p>
                {getPartnerTypeLabel(partner.profileType)}
                {partner.brands.length ? <span className="text-text-muted"> · {partner.brands.join(', ')}</span> : null}
              </p>
              <p className="mt-0.5 text-text-muted">
                {current ? `Ciclo atual ${short(current.startsAt)} a ${short(current.endsAt)}` : organic ? 'Sem permuta: só acompanhamos as vendas' : 'Sem ciclo de permuta'}
                {' · '}
                {leadsCount} {leadsCount === 1 ? 'lead' : 'leads'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!organic && (
                <Button size="sm" variant="primary" onClick={() => onPay(partner)}>
                  <Wallet className="h-4 w-4" aria-hidden="true" /> Registrar entrega
                </Button>
              )}
              <Button size="sm" onClick={() => onLeads(partner)}>
                <Users className="h-4 w-4" aria-hidden="true" /> Leads
              </Button>
              <Button size="sm" onClick={() => onEdit(partner)}>
                <Pencil className="h-4 w-4" aria-hidden="true" /> Editar
              </Button>
            </div>
          </div>

          {query.isPending ? (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-xl bg-white/[0.03]" />
              <div className="h-48 animate-pulse rounded-xl bg-white/[0.03]" />
            </div>
          ) : query.error ? (
            <p className="text-[13px] text-danger">{query.error instanceof Error ? query.error.message : 'Falha ao carregar o histórico.'}</p>
          ) : (
            <>
              {current && (
                <section className="space-y-2">
                  <h3 className="text-[14px] font-semibold text-text-primary">Mês atual</h3>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <Card label="Permuta do mês" help="Quanto já foi entregue (produtos + dinheiro) do valor combinado neste ciclo.">
                      <span className="block text-[17px] font-semibold tabular-nums text-text-primary">{formatCurrency(deliveredOf(current))}</span>
                      <span className="block text-[12px] tabular-nums text-text-muted">de {formatCurrency(current.total)}</span>
                    </Card>
                    <Card label="Vendas no mês" help="Vendas pagas dos clientes trazidos por ele neste ciclo, contando recompras.">
                      <span className="block text-[17px] font-semibold tabular-nums text-text-primary">{formatCurrency(current.salesAmount)}</span>
                      <span className="block text-[12px] tabular-nums text-text-muted">
                        {current.salesCount} {current.salesCount === 1 ? 'pedido' : 'pedidos'} · {current.newClients} {current.newClients === 1 ? 'cliente novo' : 'clientes novos'}
                      </span>
                    </Card>
                    <Card label="Resultado" help="Vendas do mês − custo dos produtos vendidos − permuta entregue.">
                      <span className={clsx('block text-[17px] font-semibold tabular-nums', tone(resultOf(current)))}>{formatCurrency(resultOf(current))}</span>
                      <span className="block text-[12px] tabular-nums text-text-muted">CMV {formatCurrency(current.salesCmv)}</span>
                    </Card>
                    <Card label="Retorno" help="Resultado ÷ permuta entregue. Aparece depois de registrar a entrega do mês.">
                      {returnOf(resultOf(current), deliveredOf(current)) === null ? (
                        <span className="block text-[17px] font-semibold text-text-muted">—</span>
                      ) : (
                        <span className={clsx('block text-[17px] font-semibold tabular-nums', tone(resultOf(current)))}>
                          {pct(returnOf(resultOf(current), deliveredOf(current))!)}
                        </span>
                      )}
                      <span className="block text-[12px] text-text-muted">vence {br(current.endsAt)}</span>
                    </Card>
                  </div>
                </section>
              )}

              <section className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-[14px] font-semibold text-text-primary">
                  Histórico mês a mês
                  <PartnerInfoTip text="Uma linha por ciclo da permuta, do mais recente ao mais antigo. Antes do ciclo mensal (25/11/2026) os acordos eram mais longos, por isso os primeiros períodos podem cobrir mais de um mês." />
                </h3>
                {history.length === 0 ? (
                  <p className={clsx('p-4 text-[13px] text-text-muted', GLASS_CARD)}>
                    {organic ? 'Parceiro sem permuta: não há ciclos para mostrar.' : 'Ainda não há ciclos registrados para este parceiro.'}
                  </p>
                ) : (
                  <div className={clsx('overflow-x-auto', GLASS_CARD)}>
                    <table className="w-full min-w-[560px] text-[13px]">
                      <thead>
                        <tr className="border-b border-white/[0.06] text-left text-[12px] text-text-muted">
                          <th className="px-3.5 py-2.5 font-normal">Mês (ciclo)</th>
                          <th className="px-3.5 py-2.5 text-right font-normal">Permuta entregue</th>
                          <th className="px-3.5 py-2.5 text-right font-normal">Vendas</th>
                          <th className="px-3.5 py-2.5 text-right font-normal">Resultado</th>
                          <th className="px-3.5 py-2.5 text-right font-normal">Retorno</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.04]">
                        {history.map((cycle) => {
                          const delivered = deliveredOf(cycle);
                          const result = resultOf(cycle);
                          const ret = returnOf(result, delivered);
                          return (
                            <tr key={`${cycle.startsAt}-${cycle.endsAt}`}>
                              <td className="px-3.5 py-2.5 tabular-nums text-text-primary">
                                {short(cycle.startsAt)} a {br(cycle.endsAt)}
                                {cycle.isCurrent && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] text-primary">atual</span>}
                              </td>
                              <td className="px-3.5 py-2.5 text-right tabular-nums">
                                <span className="text-text-primary">{formatCurrency(delivered)}</span>
                                <span className="block text-[11.5px] text-text-muted">de {formatCurrency(cycle.total)}</span>
                              </td>
                              <td className="px-3.5 py-2.5 text-right tabular-nums">
                                <span className="text-text-primary">{formatCurrency(cycle.salesAmount)}</span>
                                <span className="block text-[11.5px] text-text-muted">
                                  {cycle.salesCount} {cycle.salesCount === 1 ? 'pedido' : 'pedidos'}
                                </span>
                              </td>
                              <td className={clsx('px-3.5 py-2.5 text-right tabular-nums', tone(result))}>{formatCurrency(result)}</td>
                              <td className={clsx('px-3.5 py-2.5 text-right font-medium tabular-nums', ret === null ? 'text-text-muted' : tone(ret))}>
                                {ret === null ? '—' : pct(ret)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-white/[0.08] text-text-primary">
                          <td className="px-3.5 py-2.5 font-medium">Soma dos ciclos</td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums">{formatCurrency(totals.delivered)}</td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums">
                            {formatCurrency(totals.sales)}
                            <span className="block text-[11.5px] text-text-muted">
                              {totals.count} {totals.count === 1 ? 'pedido' : 'pedidos'} · {totals.newClients} novos
                            </span>
                          </td>
                          <td className={clsx('px-3.5 py-2.5 text-right font-medium tabular-nums', tone(totals.result))}>{formatCurrency(totals.result)}</td>
                          <td className={clsx('px-3.5 py-2.5 text-right font-semibold tabular-nums', totalReturn === null ? 'text-text-muted' : tone(totalReturn))}>
                            {totalReturn === null ? '—' : pct(totalReturn)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      ) : null}
    </SideDrawer>
  );
};

export default PartnerProfileDrawer;
