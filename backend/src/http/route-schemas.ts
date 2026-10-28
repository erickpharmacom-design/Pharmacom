// Limites e schemas compartilhados pelas rotas autenticadas.
// O limite conta por usuário quando a sessão já é conhecida (ver rateLimitKey em app.ts).
export const READ_RATE_LIMIT = { rateLimit: { max: 120, timeWindow: '1 minute' } };
export const WRITE_RATE_LIMIT = { rateLimit: { max: 60, timeWindow: '1 minute' } };

export const date = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
export const digits = { type: 'string', pattern: '^\\d{1,18}$' };
// Ordem importa (coerceTypes usa a primeira opção que aceitar): null/'' antes de número.
export const id = { anyOf: [digits, { type: 'integer', minimum: 1 }] };
export const optionalId = { anyOf: [{ type: 'null' }, { type: 'string', maxLength: 0 }, digits, { type: 'integer', minimum: 1 }] };

export const toId = (value: unknown) => (value == null || value === '' ? null : String(value));
