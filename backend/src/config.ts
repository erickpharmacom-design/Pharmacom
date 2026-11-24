export interface Config {
  port: number;
  databaseUrl: string;
  allowedOrigins: string[];
  clientId: string;
  /** true só rodando no Fly (FLY_APP_NAME definida): aí o header Fly-Client-IP é confiável. */
  trustFlyClientIp: boolean;
  /** null = integração desligada (rota de etiqueta responde 503). */
  melhorEnvio: {
    token: string;
    email: string;
    baseUrl: string;
    refreshToken: string | null;
    /** Sem client id/secret o token não é renovado automaticamente. */
    oauth: { clientId: string; clientSecret: string } | null;
  } | null;
  /** Fila de tarefas e rotinas agendadas. Desligado = webhooks só enfileiram. */
  jobsEnabled: boolean;
  /** URL pública deste backend (monta o webhook_url de cada link de pagamento). */
  publicApiUrl: string | null;
  infinitePayHandle: string | null;
  hyperflow: {
    broadcastUrl: string;
    clientId: string | null;
    clientSecret: string | null;
  } | null;
  /** Envia rastreio_disponivel quando o rastreio aparece depois (exige template aprovado na Meta). */
  notifyTrackingAvailable: boolean;
  /** Telefones do proprietário que recebem o lembrete de fiado no WhatsApp (vazio = desligado). */
  fiadoReminderPhones: string[];
  /** Catálogo da Meta usado no carrinho do WhatsApp. */
  metaCatalogId: string;
  /** Segredo que a Hyperflow envia (header x-hub-secret) ao chamar as rotas /hyperflow/*. */
  hyperflowInboundSecret: string | null;
  /** Liga o envio das campanhas do CRM (exige a rota broadcasts/campanha_segmento na Hyperflow). */
  campaignDispatchEnabled: boolean;
}

const REQUIRED = ['DB_URL', 'CLIENT_ID', 'ALLOWED_ORIGINS'] as const;

const optional = (env: NodeJS.ProcessEnv, key: string) => env[key]?.trim() || null;
const withoutTrailingSlash = (value: string | null) => value?.replace(/\/+$/, '') ?? null;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const missing = REQUIRED.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`Variáveis de ambiente ausentes: ${missing.join(', ')}`);
  }

  const port = Number(env.PORT ?? '8080');
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`PORT inválida: ${env.PORT}`);
  }

  const melhorEnvioToken = optional(env, 'MELHOR_ENVIO_TOKEN');
  const melhorEnvioEmail = optional(env, 'MELHOR_ENVIO_EMAIL');
  if (melhorEnvioToken && !melhorEnvioEmail) {
    // O Melhor Envio exige um e-mail de contato técnico no User-Agent.
    throw new Error('MELHOR_ENVIO_EMAIL é obrigatório quando MELHOR_ENVIO_TOKEN está definido');
  }
  const meClientId = optional(env, 'MELHOR_ENVIO_CLIENT_ID');
  const meClientSecret = optional(env, 'MELHOR_ENVIO_CLIENT_SECRET');

  const publicApiUrl = withoutTrailingSlash(optional(env, 'PUBLIC_API_URL'));
  if (publicApiUrl && !publicApiUrl.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(publicApiUrl)) {
    throw new Error('PUBLIC_API_URL precisa ser https');
  }

  const broadcastUrl = withoutTrailingSlash(optional(env, 'HYPERFLOW_BROADCAST_URL'));

  return {
    port,
    databaseUrl: env.DB_URL!.trim(),
    clientId: env.CLIENT_ID!.trim(),
    trustFlyClientIp: Boolean(env.FLY_APP_NAME?.trim()),
    allowedOrigins: env
      .ALLOWED_ORIGINS!.split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    melhorEnvio: melhorEnvioToken
      ? {
          token: melhorEnvioToken,
          email: melhorEnvioEmail!,
          baseUrl: optional(env, 'MELHOR_ENVIO_BASE_URL') || 'https://www.melhorenvio.com.br',
          refreshToken: optional(env, 'MELHOR_ENVIO_REFRESH_TOKEN'),
          oauth: meClientId && meClientSecret ? { clientId: meClientId, clientSecret: meClientSecret } : null,
        }
      : null,
    jobsEnabled: env.JOBS_ENABLED?.trim().toLowerCase() === 'true',
    publicApiUrl,
    infinitePayHandle: optional(env, 'INFINITEPAY_HANDLE'),
    hyperflow: broadcastUrl
      ? {
          broadcastUrl,
          clientId: optional(env, 'HYPERFLOW_CLIENT_ID'),
          clientSecret: optional(env, 'HYPERFLOW_CLIENT_SECRET'),
        }
      : null,
    hyperflowInboundSecret: optional(env, 'HYPERFLOW_INBOUND_SECRET'),
    campaignDispatchEnabled: env.CAMPAIGN_DISPATCH_ENABLED?.trim().toLowerCase() === 'true',
    notifyTrackingAvailable: env.NOTIFY_TRACKING_AVAILABLE?.trim().toLowerCase() === 'true',
    fiadoReminderPhones: (env.FIADO_REMINDER_PHONES ?? '')
      .split(',')
      .map((phone) => phone.replace(/\D/g, ''))
      .filter((phone) => phone.length >= 10),
    metaCatalogId: optional(env, 'META_CATALOG_ID') || '955507900848313',
  };
}
