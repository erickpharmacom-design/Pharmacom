export const PAYMENT_LABEL: Record<string, string> = {
  pix: 'PIX',
  credit_card: 'Cartão',
  cash: 'Dinheiro',
  fiado: 'Fiado',
  boleto: 'Boleto',
};

const TRACKING_STATUS_LABEL: Record<string, string> = {
  pending: 'Aguardando liberação',
  released: 'Frete liberado',
  tracking_available: 'Frete liberado',
  generated: 'Etiqueta gerada',
  posted: 'Em trânsito',
  received: 'Em trânsito',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
  canceled: 'Cancelado',
  undelivered: 'Não entregue',
  suspended: 'Suspenso',
  paused: 'Pausado',
};

/** Cor do status (texto + ponto, sem caixa): azul = em andamento, verde = entregue, âmbar = atenção, vermelho = problema. */
export interface TrackingTone {
  text: string;
  dot: string;
}

const TONE = {
  progress: { text: 'text-primary', dot: 'bg-primary' },
  ok: { text: 'text-ok', dot: 'bg-ok' },
  warn: { text: 'text-warn', dot: 'bg-warn' },
  danger: { text: 'text-danger', dot: 'bg-danger' },
  neutral: { text: 'text-text-secondary', dot: 'bg-text-muted' },
} satisfies Record<string, TrackingTone>;

const TRACKING_STATUS_TONE: Record<string, TrackingTone> = {
  pending: TONE.warn,
  released: TONE.progress,
  tracking_available: TONE.progress,
  generated: TONE.progress,
  posted: TONE.progress,
  received: TONE.progress,
  delivered: TONE.ok,
  cancelled: TONE.danger,
  canceled: TONE.danger,
  undelivered: TONE.danger,
  suspended: TONE.warn,
  paused: TONE.neutral,
};

const normalizeTrackingStatus = (status: string | null | undefined) => String(status ?? '').trim().toLowerCase();

export const getTrackingStatusInfo = (status: string | null | undefined) => {
  const normalized = normalizeTrackingStatus(status);
  const isTrackingAvailable = normalized === 'tracking_available' || normalized === 'tracking available' || normalized === 'tracking-available';
  const mappedStatus = isTrackingAvailable ? 'released' : normalized;

  return {
    label: TRACKING_STATUS_LABEL[mappedStatus] ?? String(status ?? ''),
    tone: TRACKING_STATUS_TONE[mappedStatus] ?? TONE.neutral,
  };
};

export const formatDateOnly = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(
    new Date(iso.slice(0, 10) + 'T00:00:00')
  );
