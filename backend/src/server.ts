import { buildApp } from './app.js';
import { createPgAuthRepository } from './auth/auth.repository.js';
import { loadConfig } from './config.js';
import { createPgDashboardRepository } from './dashboard/dashboard.repository.js';
import { createPool } from './db.js';

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const app = await buildApp({
  config,
  repo: createPgAuthRepository(pool),
  dashboardRepo: createPgDashboardRepository(pool),
  log: true,
});

const shutdown = async () => {
  await app.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ host: '0.0.0.0', port: config.port });
