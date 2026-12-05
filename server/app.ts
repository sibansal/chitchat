import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { ensureSchema, type DbClient } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatsRouter } from './routes/chats.js';
import { createPersonasRouter } from './routes/personas.js';

/** Build the Express app with PostgreSQL client and all API routes. */
export async function createApp(db: DbClient): Promise<express.Express> {
  await ensureSchema(db);
  await seedDatabase(db);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await db.queryOne('SELECT 1 AS ok');
      res.json({ ok: true, service: 'chitchat', database: 'postgresql', time: new Date().toISOString() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Database check failed';
      res.status(503).json({ ok: false, error: message });
    }
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/personas', createPersonasRouter(db));
  app.use('/api/chats', createChatsRouter(db));
  app.use('/api/admin', createAdminRouter(db));

  const distDir = path.resolve(process.cwd(), 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}
