export interface Config {
  port: number;
  databaseUrl: string;
  allowedOrigins: string[];
  clientId: string;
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

  return {
    port,
    databaseUrl: env.DB_URL!.trim(),
    clientId: env.CLIENT_ID!.trim(),
    allowedOrigins: env
      .ALLOWED_ORIGINS!.split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  };
}
