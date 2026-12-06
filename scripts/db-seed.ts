import { config } from '../server/config.js';
import { createPostgresDb, ensureSchema } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';
import { createLogger } from '../server/utils/logger.js';

const log = createLogger('db-seed');

async function main() {
  const db = createPostgresDb(config.databaseUrl);
  try {
    await ensureSchema(db);
    const result = await seedDatabase(db);
    log.info('PostgreSQL seed complete', result);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  log.error('PostgreSQL seed failed', { error: err });
  process.exit(1);
});
