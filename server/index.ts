import { createApp } from './app.js';
import { config } from './config.js';
import { createPostgresDb } from './db/database.js';

async function start() {
  const db = createPostgresDb(config.databaseUrl);
  const app = await createApp(db);

  app.listen(config.port, () => {
    console.log(`ChitChat API server running on http://localhost:${config.port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start ChitChat server:', err);
  process.exit(1);
});
