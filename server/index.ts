import { createApp } from './app.js';
import { config } from './config.js';
import { createPostgresDb } from './db/database.js';
import { createLogger, getLogLevel } from './utils/logger.js';

const log = createLogger('startup');

async function start() {
  const db = createPostgresDb(config.databaseUrl);
  const app = await createApp(db);

  app.listen(config.port, () => {
    log.info(`ChitChat API server listening on http://localhost:${config.port}`, {
      port: config.port,
      logLevel: getLogLevel(),
      nodeEnv: process.env.NODE_ENV ?? 'development',
    });
  });
}

start().catch((err) => {
  log.error('Failed to start ChitChat server', { error: err });
  process.exit(1);
});
