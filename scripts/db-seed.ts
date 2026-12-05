import { config } from '../server/config.js';
import { createPostgresDb, ensureSchema } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';

async function main() {
  const db = createPostgresDb(config.databaseUrl);
  try {
    await ensureSchema(db);
    const result = await seedDatabase(db);
    console.log(
      `PostgreSQL seed complete: settingsSeeded=${result.settingsSeeded}, personasUpserted=${result.personasUpserted}, usersCreated=${result.usersCreated}`
    );
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
