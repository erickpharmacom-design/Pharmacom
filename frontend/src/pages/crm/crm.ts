// Regras de exibição do CRM (sem dependências de runtime: testado em tests/crm.test.mjs).
import type {
  CampaignStatus,
  Channel,
  ClientFilters,
  Consent,
  CrmClient,
  Movement,
  Objective,
  RecipientStatus,
  SegmentOrNone,
  SkipReason,
  TemplateVariable
} from '@/services/crm.service';

export const SEGMENT_ORDER: SegmentOrNone[] = ['gold', 'silver', 'bronze', 'none'];

export const SEGMENT_INFO: Record<SegmentOrNone, { label: string; dot: string; badge: string }> = {
  // Texto escuro no tema claro e claro no escuro (contraste nos dois).
  gold: { label: 'Ouro', dot: 'bg-[#d4a72c]', badge: 'bg-[#d4a72c]/15 text-[#8a6410] dark:text-[#e0b84a]' },
  silver: { label: 'Prata', dot: 'bg-[#a3acb9]', badge: 'bg-[#a3acb9]/20 text-[#4b5563] dark:text-[#c2c9d3]' },
  bronze: { label: 'Bronze', dot: 'bg-[#b87333]', badge: 'bg-[#b87333]/15 text-[#8a4f1c] dark:text-[#d08a4a]' },
  none: { label: 'Sem compra', dot: 'bg-text-muted', badge: 'bg-text-muted/10 text-text-secondary' }
};

export const MOVEMENT_LABEL: Record<Movement, string> = { new: 'Novo', up: 'Subiu', down: 'Desceu', kept: 'Manteve' };
export const MOVEMENT_TONE: Record<Movement, string> = { new: 'text-primary', up: 'text-ok', down: 'text-danger', kept: 'text-text-muted' };

export const CONSENT_LABEL: Record<Consent, string> = { opt_in: 'Aceitou', opt_out: 'Pediu para sair', unknown: 'Não registrado' };

export const CHANNEL_LABEL: Record<Channel, string> = {
  eligible: 'Pode receber',
  no_opt_in: 'Sem opt-in',
  opt_out: 'Opt-out',
  invalid_phone: 'Telefone inválido'
};
export const CHANNEL_TONE: Record<Channel, string> = {
  eligible: 'text-ok',
  no_opt_in: 'text-warn',
  opt_out: 'text-danger',
  invalid_phone: 'text-text-muted'
};

export const SKIP_LABEL: Record<SkipReason, string> = {
  opt_out: 'Pediu para sair (opt-out)',
  no_opt_in: 'Sem opt-in registrado',
  invalid_phone: 'Telefone inválido',
  duplicate_phone: 'Telefone repetido',
  cooldown: 'Recebeu campanha há pouco',
  inactive: 'Cliente inativo'
};

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: string }> = {
  draft: { label: 'Rascunho', tone: 'bg-white/[0.06] text-text-secondary' },
  approved: { label: 'Aprovada', tone: 'bg-primary/15 text-primary' },
  sending: { label: 'Enviando', tone: 'bg-warn/15 text-warn' },
  done: { label: 'Concluída', tone: 'bg-ok/15 text-ok' },
  cancelled: { label: 'Cancelada', tone: 'bg-danger/15 text-danger' }
};

export const RECIPIENT_STATUS: Record<RecipientStatus, string> = {
  eligible: 'Vai receber',
  skipped: 'Fora do envio',
  queued: 'Na fila',
  sent: 'Enviada',
  failed: 'Falhou',
  cancelled: 'Cancelada'
};

export const OBJECTIVE_LABEL: Record<Objective, string> = {
  reactivation: 'Reativação',
  promotion: 'Promoção',
  launch: 'Lançamento',
  loyalty: 'Relacionamento / fidelização',
  service_notice: 'Aviso de serviço (sem oferta)'
};

export const VARIABLE_LABEL: Record<TemplateVariable, string> = {
  first_name: 'Primeiro nome',
  full_name: 'Nome completo',
  segment: 'Segmento (Ouro/Prata/Bronze)'
};

/** Tira filtros vazios: o corpo enviado e a chave do cache só mudam com filtro de verdade. */
export function cleanFilters(filters: ClientFilters): ClientFilters {
  const out: ClientFilters = {};
  for (const [key, value] of Object.entries(filters) as [keyof ClientFilters, unknown][]) {
    if (value === null || value === undefined || value === '' || value === false) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    if (typeof value === 'string' && !value.trim()) continue;
    (out as Record<string, unknown>)[key] = typeof value === 'string' ? value.trim() : value;
  }
  return out;
}

export const activeFilterCount = (filters: ClientFilters) =>
  Object.keys(cleanFilters({ ...filters, reference_date: null })).length;

/** "2026-11-24" → "24/11/2026". */
export const brDate = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

/** Telefone só com dígitos, com DDI 55 quando faltar (para o CSV/planilha). */
export const phoneDigits = (phone: string | null) => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length <= 11 ? `55${digits}` : digits;
};

export const CLIENT_EXPORT_COLUMNS = [
  'Cliente',
  'Telefone',
  'E-mail',
  'Segmento',
  'Segmento anterior',
  'Movimento',
  'Posição',
  'Score',
  'Faturamento',
  'Pedidos',
  'Lucro',
  'Primeira compra',
  'Última compra',
  'Dias sem comprar',
  'Consentimento',
  'Canal WhatsApp'
] as const;

export const clientExportRow = (client: CrmClient): (string | number | null)[] => [
  client.name,
  phoneDigits(client.phone),
  client.email ?? '',
  SEGMENT_INFO[client.segment].label,
  client.previousSegment ? SEGMENT_INFO[client.previousSegment].label : '',
  client.movement ? MOVEMENT_LABEL[client.movement] : '',
  client.position,
  client.score,
  client.revenue,
  client.orders,
  client.profit,
  client.firstPurchase,
  client.lastPurchase,
  client.daysSinceLast,
  CONSENT_LABEL[client.consent],
  CHANNEL_LABEL[client.channel]
];

const csvCell = (value: string | number | null | undefined) => {
  if (value === null || value === undefined) return '';
  // Número em formato brasileiro (vírgula decimal) para abrir certo no Excel em pt-BR.
  const textValue = typeof value === 'number' ? String(value).replace('.', ',') : value;
  // Evita fórmula injetada (=, +, -, @) ao abrir no Excel.
  const safe = typeof value === 'string' && /^[=+\-@]/.test(textValue) ? `'${textValue}` : textValue;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV com ponto e vírgula (padrão do Excel em pt-BR) e BOM para os acentos. */
export function toCsv(header: readonly string[], rows: (string | number | null | undefined)[][]) {
  const lines = [header.map(csvCell).join(';'), ...rows.map((row) => row.map(csvCell).join(';'))];
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** Valores de exemplo das variáveis ({{1}}, {{2}}…) como na mensagem. */
export const previewVariables = (variables: string[]) => variables.map((value, index) => `{{${index + 1}}} = ${value}`).join(' · ');

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const range = (label: string, min: number | null | undefined, max: number | null | undefined, format: (value: number) => string = String) => {
  if (min != null && max != null) return `${label}: ${format(min)} a ${format(max)}`;
  if (min != null) return `${label}: a partir de ${format(min)}`;
  if (max != null) return `${label}: até ${format(max)}`;
  return null;
};

/** Filtros do público em texto (detalhe da campanha e confirmação de envio). */
export function describeFilters(filters: ClientFilters): string[] {
  const names = (list: SegmentOrNone[] | undefined, none = 'Sem compra') =>
    (list ?? []).map((segment) => (segment === 'none' ? none : SEGMENT_INFO[segment].label)).join(', ');
  return [
    filters.segments?.length ? `Segmento: ${names(filters.segments)}` : null,
    filters.previous_segments?.length ? `Segmento anterior: ${names(filters.previous_segments, 'sem classificação anterior')}` : null,
    filters.movements?.length ? `Movimento: ${filters.movements.map((item) => MOVEMENT_LABEL[item]).join(', ')}` : null,
    filters.consents?.length ? `Consentimento: ${filters.consents.map((item) => CONSENT_LABEL[item]).join(', ')}` : null,
    filters.search ? `Busca: “${filters.search}”` : null,
    range('Faturamento', filters.min_revenue, filters.max_revenue, money),
    range('Pedidos', filters.min_orders, filters.max_orders),
    range('Dias sem comprar', filters.min_days_since, filters.max_days_since),
    filters.purchased_from || filters.purchased_to
      ? `Comprou ${filters.purchased_from ? `de ${brDate(filters.purchased_from)}` : ''} ${filters.purchased_to ? `até ${brDate(filters.purchased_to)}` : ''}`.replace(/\s+/g, ' ').trim()
      : null,
    filters.only_contactable ? 'Só quem pode receber WhatsApp' : null
  ].filter((item): item is string => Boolean(item));
}

/** Score com 3 casas e vírgula decimal (0,962). */
export const formatScore = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
