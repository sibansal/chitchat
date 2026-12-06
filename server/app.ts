import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ensureSchema, type DbClient } from './db/database.js';
import { getAiSettings } from './db/queries.js';
import { seedDatabase } from './db/seed.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createChatsRouter } from './routes/chats.js';
import { createPersonasRouter } from './routes/personas.js';
import { createLogger, createRequestLoggerMiddleware } from './utils/logger.js';

const log = createLogger('app');

/** Build the Express app with PostgreSQL client and all API routes. */
export async function createApp(db: DbClient): Promise<express.Express> {
  await ensureSchema(db);
  const seedSummary = await seedDatabase(db);
  const settings = await getAiSettings(db);
  log.info('Database schema verified and seed check finished', {
    ...seedSummary,
    defaultTheme: settings.default_theme ?? 'whatsapp',
    appName: settings.app_name ?? 'Chitchat',
  });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));
  app.use(createRequestLoggerMiddleware());

  app.get('/api/health', async (_req, res) => {
    try {
      await db.queryOne('SELECT 1 AS ok');
      res.json({ ok: true, service: 'chitchat', database: 'postgresql', time: new Date().toISOString() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Database check failed';
      log.error('Health check database query failed', { error: err });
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

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    log.error('Unhandled server error', {
      method: req.method,
      path: req.originalUrl || req.path,
      error: err,
    });
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error.' });
    }
  });

  return app;
}
