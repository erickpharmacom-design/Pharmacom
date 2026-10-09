export interface Config {
  port: number;
  databaseUrl: string;
  allowedOrigins: string[];
  clientId: string;
  /** true só rodando no Fly (FLY_APP_NAME definida): aí o header Fly-Client-IP é confiável. */
  trustFlyClientIp: boolean;
  /** null = integração desligada (rota de etiqueta responde 503). */
  melhorEnvio: { token: string; email: string; baseUrl: string } | null;
}

const REQUIRED = ['DB_URL', 'CLIENT_ID', 'ALLOWED_ORIGINS'] as const;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const missing = REQUIRED.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`Variáveis de ambiente ausentes: ${missing.join(', ')}`);
  }

  const port = Number(env.PORT ?? '8080');
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`PORT inválida: ${env.PORT}`);
  }

  const melhorEnvioToken = env.MELHOR_ENVIO_TOKEN?.trim();
  const melhorEnvioEmail = env.MELHOR_ENVIO_EMAIL?.trim();
  if (melhorEnvioToken && !melhorEnvioEmail) {
    // O Melhor Envio exige um e-mail de contato técnico no User-Agent.
    throw new Error('MELHOR_ENVIO_EMAIL é obrigatório quando MELHOR_ENVIO_TOKEN está definido');
  }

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
          baseUrl: env.MELHOR_ENVIO_BASE_URL?.trim() || 'https://www.melhorenvio.com.br',
        }
      : null,
  };
}
