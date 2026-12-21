import { fileURLToPath } from 'node:url';
import pino from 'pino';
import { createApp } from './app.js';
import { createPool, createStore, migrate } from './store.js';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });
let pool;

try {
  const port = Number(process.env.PORT ?? 3000);
  const trustProxy = Number(process.env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  if (!Number.isInteger(trustProxy) || trustProxy < 0) throw new Error('Invalid TRUST_PROXY_HOPS');

  pool = createPool(process.env.DATABASE_URL);
  await migrate(pool);
  const app = createApp({
    store: createStore(pool),
    logger,
    production: process.env.NODE_ENV === 'production',
    trustProxy,
    assets: fileURLToPath(new URL('../dist/', import.meta.url)),
  });
  const server = app.listen(port, '0.0.0.0', () => logger.info({ port }, 'Notes App listening'));
  server.on('error', async (err) => {
    logger.error({ code: err.code }, 'HTTP server failed');
    await pool.end();
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      server.close(async () => {
        await pool.end();
      });
    });
  }
} catch (err) {
  logger.fatal({ code: err.code, errorType: err.name }, 'Startup failed. Check the database and server configuration.');
  await pool?.end();
  process.exitCode = 1;
}
