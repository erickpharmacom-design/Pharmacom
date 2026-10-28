import { buildApp } from './app.js';
import { createPgAuthRepository } from './auth/auth.repository.js';
import { loadConfig } from './config.js';
import { createPgContactsRepository } from './contacts/contacts.repository.js';
import { createPgDashboardRepository } from './dashboard/dashboard.repository.js';
import { createPgCatalogRepository } from './catalog/catalog.repository.js';
import { createPool } from './db.js';
import { createPgInventoryRepository } from './inventory/inventory.repository.js';
import { createPgPartnersRepository } from './partners/partners.repository.js';
import { createMelhorEnvioClient } from './melhor-envio/melhor-envio.client.js';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const app = await buildApp({
  config,
  repo: createPgAuthRepository(pool),
  dashboardRepo: createPgDashboardRepository(pool),
  contactsRepo: createPgContactsRepository(pool),
  partnersRepo: createPgPartnersRepository(pool),
  catalogRepo: createPgCatalogRepository(pool),
  inventoryRepo: createPgInventoryRepository(pool),
  melhorEnvio: config.melhorEnvio ? createMelhorEnvioClient(config.melhorEnvio) : null,
  log: true,
});

const shutdown = async () => {
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (!config.melhorEnvio) {
  app.log.warn('MELHOR_ENVIO_TOKEN não configurado: a impressão de etiquetas (get_label) responderá 503');
}

await app.listen({ host: '0.0.0.0', port: config.port });
