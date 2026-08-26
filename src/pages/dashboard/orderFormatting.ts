export const PAYMENT_LABEL: Record<string, string> = {
  pix: 'PIX',
  credit_card: 'Cartão',
  cash: 'Dinheiro',
  boleto: 'Boleto',
};

const TRACKING_STATUS_LABEL: Record<string, string> = {
  pending: 'Aguardando liberação',
  released: 'Frete liberado',
  tracking_available: 'Frete liberado',
  generated: 'Etiqueta gerada',
  posted: 'Postado',
  received: 'Em trânsito',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
  canceled: 'Cancelado',
  undelivered: 'Não entregue',
  suspended: 'Suspenso',
  paused: 'Pausado',
};

const TRACKING_STATUS_STYLE: Record<string, string> = {
  pending:     'bg-amber-500/10 text-amber-300/80 ring-amber-500/20',
  released:    'bg-blue-500/15 text-blue-200/90 ring-blue-500/30',
  tracking_available: 'bg-blue-500/15 text-blue-200/90 ring-blue-500/30',
  generated:   'bg-violet-500/10 text-violet-300/80 ring-violet-500/20',
  posted:      'bg-orange-500/10 text-orange-300/80 ring-orange-500/20',
  received:    'bg-sky-500/10 text-sky-300/80 ring-sky-500/20',
  delivered:   'bg-emerald-500/10 text-emerald-300/80 ring-emerald-500/20',
  cancelled:   'bg-rose-500/10 text-rose-300/80 ring-rose-500/20',
  canceled:    'bg-rose-500/10 text-rose-300/80 ring-rose-500/20',
  undelivered: 'bg-rose-500/10 text-rose-300/80 ring-rose-500/20',
  suspended:   'bg-yellow-500/10 text-yellow-300/80 ring-yellow-500/20',
  paused:      'bg-slate-500/10 text-slate-300/70 ring-slate-500/20',
};

const normalizeTrackingStatus = (status: string | null | undefined) => String(status ?? '').trim().toLowerCase();

export const getTrackingStatusInfo = (status: string | null | undefined) => {
  const normalized = normalizeTrackingStatus(status);
  const isTrackingAvailable = normalized === 'tracking_available' || normalized === 'tracking available' || normalized === 'tracking-available';
  const mappedStatus = isTrackingAvailable ? 'released' : normalized;

  return {
    label: TRACKING_STATUS_LABEL[mappedStatus] ?? String(status ?? ''),
    style: TRACKING_STATUS_STYLE[mappedStatus] ?? 'bg-white/5 text-text-secondary/60 ring-white/10',
  };
};

export const formatDateOnly = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(
    new Date(iso.slice(0, 10) + 'T00:00:00')
  );
