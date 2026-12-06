import { config } from '../server/config.js';
import { createPostgresDb, ensureSchema } from '../server/db/database.js';
import { createLogger } from '../server/utils/logger.js';

const log = createLogger('db-migrate');

async function main() {
  const db = createPostgresDb(config.databaseUrl);
  try {
    await ensureSchema(db);
    log.info('PostgreSQL schema migration complete');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  log.error('PostgreSQL migration failed', { error: err });
  process.exit(1);
});
