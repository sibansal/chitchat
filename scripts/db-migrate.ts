import { config } from '../server/config.js';
import { createPostgresDb, ensureSchema } from '../server/db/database.js';

async function main() {
  const db = createPostgresDb(config.databaseUrl);
  try {
    await ensureSchema(db);
    console.log('PostgreSQL schema migration complete.');
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
