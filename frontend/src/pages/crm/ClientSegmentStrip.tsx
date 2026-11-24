import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAccess } from '@/hooks/useAccess';
import { getClientTimeline } from '@/services/crm.service';
import { brDate, formatScore, CONSENT_LABEL, MOVEMENT_LABEL } from './crm';
import { SegmentBadge } from './CrmUi';

/** Classificação atual no cadastro do cliente (só para quem vê o CRM). */
const ClientSegmentStrip = ({ clientId }: { clientId: string | number }) => {
  const { can } = useAccess();
  const id = Number(clientId);
  const allowed = can('crm') && Number.isInteger(id) && id > 0;
  const query = useQuery({
    queryKey: ['crm', 'timeline', id],
    queryFn: () => getClientTimeline(id),
    enabled: allowed,
    staleTime: 60_000
  });
  if (!allowed || !query.data) return null;
  const latest = query.data.snapshots[0];
  const consent = query.data.consents[0]?.status ?? 'unknown';
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-[13px] text-text-secondary">
      <span className="text-text-muted">Segmento CRM</span>
      <SegmentBadge segment={latest?.segment ?? 'none'} />
      {latest ? (
        <span className="tabular-nums">
          {latest.position}º de {latest.baseSize} · score {formatScore(latest.score)} · {MOVEMENT_LABEL[latest.movement].toLowerCase()} em {brDate(latest.referenceDate)}
        </span>
      ) : (
        <span>sem compra paga</span>
      )}
      <span className="text-text-muted">· WhatsApp: {CONSENT_LABEL[consent]}</span>
      <Link to="/crm?tab=clients" className="ml-auto text-[12.5px] font-medium text-primary hover:underline">
        Abrir no CRM
      </Link>
    </div>
  );
};

export default ClientSegmentStrip;
