import { createPgAccessRepository } from './access/access.repository.js';
import { createPgAccountsRepository } from './finance/accounts.repository.js';
import { createPgStatementRepository } from './finance/statement.repository.js';
import { createPgExpensesRepository } from './finance/expenses.repository.js';
import { createSaleTermsService } from './finance/sales.js';
import { createPgReceivablesRepository } from './finance/receivables.repository.js';
import { createPgFinanceReportsRepository } from './finance/reports.repository.js';
import { createPgReplenishmentRepository } from './inventory/replenishment.repository.js';
import { createPtaxClient } from './purchases/exchange-rate.client.js';
import { createPgPurchasesRepository } from './purchases/purchases.repository.js';
import { createPgAlertReads } from './alerts/alert-reads.js';
import { buildApp } from './app.js';
import { createBroadcastSender } from './broadcasts/broadcasts.js';
import { createPgAuthRepository } from './auth/auth.repository.js';
import { loadConfig } from './config.js';
import { createPgContactsRepository } from './contacts/contacts.repository.js';
import { createPgDashboardRepository } from './dashboard/dashboard.repository.js';
import { createPgCatalogRepository } from './catalog/catalog.repository.js';
import { createPgCrmRepository } from './crm/crm.repository.js';
import { createPool } from './db.js';
import { createRpc } from './db/rpc.js';
import { createPgJobQueue } from './jobs/job-queue.js';
import { buildHandlers, buildSchedules } from './jobs/registry.js';
import { startScheduler } from './jobs/scheduler.js';
import { createWorker } from './jobs/worker.js';
import { createPgInventoryRepository } from './inventory/inventory.repository.js';
import { createPgPartnersRepository } from './partners/partners.repository.js';
import { createMelhorEnvioClient } from './melhor-envio/melhor-envio.client.js';
import { createMelhorEnvioTokenStore } from './melhor-envio/token-store.js';
import { createPgPaymentsRepository } from './payments/payments.repository.js';
import { createPgCarrierChoices } from './shipping/carrier-choices.js';
import { createLabelRetry, createPgPaidCheck } from './shipping/retry-label.js';
import { createPgShippingRates } from './shipping/shipping-rates.js';
import { createPgStateCarriers } from './shipping/state-carriers.js';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const queue = createPgJobQueue(pool);

const melhorEnvioTokens = config.melhorEnvio
  ? createMelhorEnvioTokenStore({
      db: pool,
      envToken: config.melhorEnvio.token,
      envRefreshToken: config.melhorEnvio.refreshToken,
      oauth: config.melhorEnvio.oauth
        ? { baseUrl: config.melhorEnvio.baseUrl, email: config.melhorEnvio.email, ...config.melhorEnvio.oauth }
        : null,
    })
  : null;

const app = await buildApp({
  config,
  repo: createPgAuthRepository(pool),
  dashboardRepo: createPgDashboardRepository(pool),
  accessRepo: createPgAccessRepository(pool),
  accountsRepo: createPgAccountsRepository(pool),
  statementRepo: createPgStatementRepository(pool),
  expensesRepo: createPgExpensesRepository(pool),
  saleTerms: createSaleTermsService(pool),
  receivablesRepo: createPgReceivablesRepository(pool),
  purchases: { repo: createPgPurchasesRepository(pool), exchangeRates: createPtaxClient() },
  replenishmentRepo: createPgReplenishmentRepository(pool),
  financeReportsRepo: createPgFinanceReportsRepository(pool),
  contactsRepo: createPgContactsRepository(pool),
  partnersRepo: createPgPartnersRepository(pool),
  catalogRepo: createPgCatalogRepository(pool),
  inventoryRepo: createPgInventoryRepository(pool),
  melhorEnvio:
    config.melhorEnvio && melhorEnvioTokens
      ? createMelhorEnvioClient({
          token: () => melhorEnvioTokens.current(),
          email: config.melhorEnvio.email,
          baseUrl: config.melhorEnvio.baseUrl,
        })
      : null,
  operations: {
    rpc: createRpc(pool),
    queue,
    metaCatalogId: config.metaCatalogId,
    retryLabel: createLabelRetry({ isPaid: createPgPaidCheck(pool), queue }),
    carrierChoices: createPgCarrierChoices(pool),
    stateCarriers: createPgStateCarriers(pool),
    shippingRates: createPgShippingRates(pool),
    broadcast: config.hyperflow
      ? createBroadcastSender({
          baseUrl: config.hyperflow.broadcastUrl,
          clientId: config.hyperflow.clientId,
          clientSecret: config.hyperflow.clientSecret,
        })
      : null,
  },
  webhooks: { repo: createPgPaymentsRepository(pool), queue },
  crm: {
    repo: createPgCrmRepository(pool),
    // Campanha só envia com a rota na Hyperflow, a chave ligada e o worker rodando.
    dispatch: { enabled: config.campaignDispatchEnabled && config.hyperflow !== null && config.jobsEnabled, enqueue: queue.enqueue },
    inboundSecret: config.hyperflowInboundSecret,
  },
  alertReads: createPgAlertReads(pool),
  log: true,
});

// Worker e rotinas só rodam com JOBS_ENABLED=true: rodar o servidor localmente
// apontando para o banco de produção não processa pagamentos nem dispara mensagens.
const worker = config.jobsEnabled
  ? createWorker({ queue, handlers: buildHandlers({ config, db: pool, melhorEnvioTokens }), log: app.log })
  : null;
const scheduler = config.jobsEnabled ? startScheduler(buildSchedules(config), queue, app.log) : null;

const shutdown = async () => {
  scheduler?.stop();
  await worker?.stop();
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (!config.melhorEnvio) {
  app.log.warn('MELHOR_ENVIO_TOKEN não configurado: etiquetas (get_label e compra de frete) desligadas');
}
if (!config.jobsEnabled) {
  app.log.warn('JOBS_ENABLED desligado: webhooks são registrados, mas nada é processado');
}

await app.listen({ host: '0.0.0.0', port: config.port });
worker?.start();
