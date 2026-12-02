import { accessRoutes, createAccessResolver, registerPermissionGuard } from './access/access.routes.js';
import type { AccessRepository } from './access/access.repository.js';
import { accountsRoutes } from './finance/accounts.routes.js';
import { statementRoutes } from './finance/statement.routes.js';
import type { StatementRepository } from './finance/statement.repository.js';
import type { AccountsRepository } from './finance/accounts.repository.js';
import { expensesRoutes } from './finance/expenses.routes.js';
import type { ExpensesRepository } from './finance/expenses.repository.js';
import type { SaleTermsService } from './finance/sales.js';
import { receivablesRoutes } from './finance/receivables.routes.js';
import type { ReceivablesRepository } from './finance/receivables.repository.js';
import { financeReportsRoutes } from './finance/reports.routes.js';
import type { FinanceReportsRepository } from './finance/reports.repository.js';
import { replenishmentRoutes } from './inventory/replenishment.routes.js';
import type { ReplenishmentRepository } from './inventory/replenishment.repository.js';
import type { ExchangeRateClient } from './purchases/exchange-rate.client.js';
import { purchasesRoutes } from './purchases/purchases.routes.js';
import type { PurchasesRepository } from './purchases/purchases.repository.js';
import type { Writable } from 'node:stream';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type { AuthRepository } from './auth/auth.repository.js';
import type { AlertReads } from './alerts/alert-reads.js';
import { alertsRoutes } from './alerts/alerts.routes.js';
import { authRoutes } from './auth/auth.routes.js';
import { createSessionValidator } from './auth/session-validator.js';
import { createTtlCache } from './cache/ttl-cache.js';
import type { CatalogRepository } from './catalog/catalog.repository.js';
import { catalogRoutes } from './catalog/catalog.routes.js';
import type { CepClient } from './cep/viacep.client.js';
import { createViaCepClient } from './cep/viacep.client.js';
import { clientIp } from './client-ip.js';
import { bearerToken } from './http/guards.js';
import type { ContactsRepository } from './contacts/contacts.repository.js';
import { contactsRoutes } from './contacts/contacts.routes.js';
import type { DashboardRepository } from './dashboard/dashboard.repository.js';
import type { MelhorEnvioClient } from './melhor-envio/melhor-envio.client.js';
import { dashboardRoutes } from './dashboard/dashboard.routes.js';
import type { InventoryRepository } from './inventory/inventory.repository.js';
import { inventoryRoutes } from './inventory/inventory.routes.js';
import type { BroadcastSender } from './broadcasts/broadcasts.js';
import type { Rpc } from './db/rpc.js';
import type { JobQueue } from './jobs/job-queue.js';
import { operationsRoutes } from './operations/operations.routes.js';
import type { PaymentsRepository } from './payments/payments.repository.js';
import type { CarrierChoices } from './shipping/carrier-choices.js';
import type { RetryLabel } from './shipping/retry-label.js';
import type { ShippingRates } from './shipping/shipping-rates.js';
import type { StateCarriers } from './shipping/state-carriers.js';
import { webhooksRoutes } from './payments/webhooks.routes.js';
import { crmRoutes, crmWebhooksRoutes } from './crm/crm.routes.js';
import type { CrmRepository } from './crm/crm.repository.js';
import type { PartnersRepository } from './partners/partners.repository.js';
import { partnersRoutes } from './partners/partners.routes.js';

export interface AppConfig {
  allowedOrigins: string[];
  clientId: string;
  /** Confiar no header Fly-Client-IP (só rodando atrás do proxy do Fly). Padrão: false. */
  trustFlyClientIp?: boolean;
}

export interface BuildAppOptions {
  config: AppConfig;
  repo: AuthRepository;
  dashboardRepo: DashboardRepository;
  melhorEnvio?: MelhorEnvioClient | null;
  /** Permissões por usuário e área: com ele, toda rota de /website passa pelo guard de permissão. */
  accessRepo?: AccessRepository;
  /** Contas e livro-caixa do financeiro (registradas quando informado). */
  accountsRepo?: AccountsRepository;
  statementRepo?: StatementRepository;
  expensesRepo?: ExpensesRepository;
  /** Forma de pagamento da venda manual (Pix, cartão, fiado) e contas a receber. */
  saleTerms?: SaleTermsService;
  receivablesRepo?: ReceivablesRepository;
  /** Compras com dólar e freteiro (RN-50 a RN-57). */
  purchases?: { repo: PurchasesRepository; exchangeRates: ExchangeRateClient };
  /** Caixa, projeção, metas, rentabilidade e exportação contábil (RN-80 a RN-121). */
  financeReportsRepo?: FinanceReportsRepository;
  /** Reposição, em trânsito e valor do estoque (RN-106 a RN-108). */
  replenishmentRepo?: ReplenishmentRepository;
  /** Rotas de clientes/fornecedores/vendedores (registradas quando informado). */
  contactsRepo?: ContactsRepository;
  cepClient?: CepClient;
  /** Rotas de atletas/parceiros (registradas quando informado). */
  partnersRepo?: PartnersRepository;
  /** Rotas de produtos/marcas/grupos (registradas quando informado). */
  catalogRepo?: CatalogRepository;
  /** Rotas de movimentações de estoque (registradas quando informado). */
  inventoryRepo?: InventoryRepository;
  /** Envio do carrinho, venda manual com frete, etiquetas e envios (registradas quando informado). */
  operations?: {
    rpc: Rpc;
    queue: Pick<JobQueue, 'enqueue'>;
    metaCatalogId: string;
    broadcast: BroadcastSender | null;
    retryLabel?: RetryLabel;
    carrierChoices?: Pick<CarrierChoices, 'save'>;
    stateCarriers?: Pick<StateCarriers, 'list' | 'save'>;
    shippingRates?: ShippingRates;
  };
  /** Leitura dos pontos de atenção do sino (registrada quando informado). */
  alertReads?: AlertReads;
  /** Segmentação Ouro/Prata/Bronze, lista, consentimento e campanhas (registradas quando informado). */
  crm?: {
    repo: CrmRepository;
    dispatch: { enabled: boolean; enqueue: JobQueue['enqueue'] | null };
    /** HYPERFLOW_INBOUND_SECRET da rota de opt-out (/webhooks/hyperflow/opt_out). */
    inboundSecret: string | null;
  };
  /** Webhooks de pagamento (registrados quando informado). */
  webhooks?: { repo: PaymentsRepository; queue: Pick<JobQueue, 'enqueue'> };
  /** true = log em stdout; { stream } = log em outro destino (testes); omitido = sem log. */
  log?: boolean | { stream: Writable };
}

export const TOO_MANY_REQUESTS = 'Muitas tentativas. Aguarde um minuto e tente novamente.';
const INVALID_REQUEST = 'Requisição inválida.';
const INTERNAL_ERROR = 'Erro interno. Tente novamente.';
const BODY_TOO_LARGE = 'Os dados enviados passaram do tamanho permitido. Encurte os textos e tente novamente.';

// Nome do campo como aparece nos formulários, para dizer qual texto passou do limite.
const FIELD_LABELS: Record<string, string> = {
  code: 'Código',
  barcode: 'Código de barras',
  name: 'Nome',
  description: 'Descrição',
  notes: 'Notas do catálogo',
  replenishment_notes: 'Observações da reposição',
};

/** Mensagem do 400: diz o campo e o limite quando um texto conhecido passou do tamanho. */
function invalidRequestMessage(error: FastifyError): string {
  if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return BODY_TOO_LARGE;
  const issue = error.validation?.find((item) => item.keyword === 'maxLength');
  const label = issue && FIELD_LABELS[issue.instancePath.replace(/^\//, '')];
  if (!issue || !label) return INVALID_REQUEST;
  const limit = Number(issue.params.limit).toLocaleString('pt-BR');
  return `${label} passou do limite de ${limit} caracteres.`;
}

const REDACT_PATHS = [
  'req.headers.authorization',
  'password',
  '*.password',
  'access_token',
  '*.access_token',
  'refresh_token',
  '*.refresh_token',
];

export async function buildApp({
  config,
  repo,
  dashboardRepo,
  melhorEnvio = null,
  contactsRepo,
  cepClient = createViaCepClient(),
  partnersRepo,
  catalogRepo,
  inventoryRepo,
  operations,
  webhooks,
  alertReads,
  accessRepo,
  accountsRepo,
  statementRepo,
  expensesRepo,
  saleTerms,
  receivablesRepo,
  purchases,
  replenishmentRepo,
  financeReportsRepo,
  crm,
  log,
}: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: log
      ? { level: 'info', redact: REDACT_PATHS, ...(typeof log === 'object' ? { stream: log.stream } : {}) }
      : false,
    bodyLimit: 10 * 1024,
  });
  app.decorateRequest('sessionUserId', null);

  await app.register(cors, {
    origin: config.allowedOrigins,
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type', 'Authorization', 'client_id', 'Cache-Control'],
    // O navegador reaproveita o preflight por 10 min em vez de repetir antes de cada POST.
    maxAge: 600,
  });

  const trustFly = config.trustFlyClientIp ?? false;
  const sessions = createSessionValidator(repo);

  await app.register(rateLimit, {
    global: false,
    // Com sessão já validada (no cache), o limite é por usuário: um escritório inteiro atrás
    // do mesmo IP não divide a cota. Sem ela (login, token novo ou inválido), vale o IP.
    // peek não vai ao banco: token inventado não gera consulta extra.
    keyGenerator: (request) => {
      const token = bearerToken(request.headers.authorization);
      const userId = token ? sessions.peek(token) : null;
      return userId ? `user:${userId}` : `ip:${clientIp(request, trustFly)}`;
    },
    // statusCode é obrigatório: o objeto retornado é lançado como erro.
    errorResponseBuilder: () => ({ statusCode: 429, success: false, message: TOO_MANY_REQUESTS }),
  });

  app.setErrorHandler<FastifyError>((error, request, reply) => {
    const statusCode = error.statusCode ?? 500;
    if (statusCode === 429) {
      return reply.code(429).send({ success: false, message: TOO_MANY_REQUESTS });
    }
    if (statusCode < 500) {
      return reply.code(statusCode).send({ success: false, message: invalidRequestMessage(error) });
    }
    request.log.error({ err: error }, 'erro inesperado');
    return reply.code(500).send({ success: false, message: INTERNAL_ERROR });
  });

  app.get('/health', async (request, reply) => {
    try {
      await repo.ping();
      return { ok: true };
    } catch (error) {
      request.log.error({ err: error }, 'health check falhou');
      return reply.code(503).send({ ok: false });
    }
  });

  // Cache único: uma gravação em uma área pode limpar dados de outra (ex.: parceiro → tela Início).
  const cache = createTtlCache({ maxEntries: 300 });
  await app.register(authRoutes, { prefix: '/website/users', repo, clientId: config.clientId, sessions, trustFly });

  // Antes das demais rotas: o hook da raiz só vale para os plugins registrados depois dele.
  if (accessRepo) {
    // Cache próprio (30 s por usuário): a gravação de permissões limpa na hora.
    const resolver = createAccessResolver(accessRepo, createTtlCache({ maxEntries: 200 }));
    registerPermissionGuard(app, resolver);
    await app.register(accessRoutes, { prefix: '/website', repo: accessRepo, resolver, clientId: config.clientId, sessions });
  }

  await app.register(dashboardRoutes, {
    prefix: '/website',
    repo: dashboardRepo,
    clientId: config.clientId,
    sessions,
    cache,
    melhorEnvio,
  });

  if (contactsRepo) {
    await app.register(contactsRoutes, {
      prefix: '/website',
      repo: contactsRepo,
      cep: cepClient,
      clientId: config.clientId,
      sessions,
      // CEP tem cache próprio (24 h, nada invalida): não disputa espaço com os dados das telas.
      cache: createTtlCache(),
    });
  }

  if (catalogRepo) {
    await app.register(catalogRoutes, { prefix: '/website', repo: catalogRepo, clientId: config.clientId, sessions, cache, saleTerms });
  }

  if (inventoryRepo) {
    await app.register(inventoryRoutes, { prefix: '/website', repo: inventoryRepo, clientId: config.clientId, sessions, cache });
  }

  if (partnersRepo) {
    await app.register(partnersRoutes, { prefix: '/website', repo: partnersRepo, clientId: config.clientId, sessions, cache });
  }

  if (operations) {
    await app.register(operationsRoutes, { prefix: '/website', clientId: config.clientId, sessions, saleTerms, ...operations });
  }

  if (alertReads) {
    await app.register(alertsRoutes, { prefix: '/website', clientId: config.clientId, sessions, reads: alertReads });
  }

  if (accountsRepo) {
    await app.register(accountsRoutes, { prefix: '/website', repo: accountsRepo, clientId: config.clientId, sessions });
  }

  if (statementRepo) {
    await app.register(statementRoutes, { prefix: '/website', repo: statementRepo, clientId: config.clientId, sessions });
  }

  if (receivablesRepo) {
    await app.register(receivablesRoutes, { prefix: '/website', repo: receivablesRepo, clientId: config.clientId, sessions, cache });
  }

  if (purchases) {
    await app.register(purchasesRoutes, { prefix: '/website', ...purchases, clientId: config.clientId, sessions, cache });
  }

  if (financeReportsRepo) {
    await app.register(financeReportsRoutes, {
      prefix: '/website',
      repo: financeReportsRepo,
      incomeStatement: dashboardRepo,
      expenses: expensesRepo,
      clientId: config.clientId,
      sessions,
    });
  }

  if (replenishmentRepo) {
    await app.register(replenishmentRoutes, { prefix: '/website', repo: replenishmentRepo, clientId: config.clientId, sessions });
  }

  if (expensesRepo) {
    await app.register(expensesRoutes, { prefix: '/website', repo: expensesRepo, clientId: config.clientId, sessions, cache });
  }

  if (crm) {
    await app.register(crmRoutes, { prefix: '/website', repo: crm.repo, dispatch: crm.dispatch, clientId: config.clientId, sessions });
    // Pública para a Hyperflow, protegida pelo segredo (x-hub-secret).
    await app.register(crmWebhooksRoutes, { prefix: '/webhooks', repo: crm.repo, secret: crm.inboundSecret });
  }

  if (webhooks) {
    // Públicas (chamadas pela InfinitePay): sem client_id nem sessão. O pagamento é
    // confirmado direto com a InfinitePay antes de qualquer processamento.
    await app.register(webhooksRoutes, { prefix: '/webhooks', ...webhooks });
  }

  return app;
}
