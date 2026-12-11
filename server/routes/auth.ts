import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/database.js';
import { getAiSettings, getUserById } from '../db/queries.js';
import {
  createAuthMiddleware,
  signSessionToken,
  toPublicUser,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import type { AiSettings, AppBranding, UserRecord } from '../types.js';
import { createApiTokenSecret, hashPassword, verifyPassword } from '../utils/crypto.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('auth-routes');

function formatBranding(settings: AiSettings): AppBranding {
  return {
    app_name: settings.app_name?.trim() || 'Chitchat',
    app_tagline: settings.app_tagline ?? 'I am all ears',
    app_logo_url: settings.app_logo_url ?? '',
    app_favicon_url: settings.app_favicon_url ?? '',
  };
}

const genderEnum = z.enum(['woman', 'man', 'trans', 'non_binary', 'prefer_not_to_say']);
const themeEnum = z.enum(['whatsapp', 'apple_liquid']);

const registerSchema = z.object({
  username: z.string().trim().min(2).max(32),
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
  display_name: z.string().trim().min(1).max(48),
  gender: genderEnum,
  age: z.number().int().min(13).max(120).default(18),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1),
  password: z.string().min(1),
});

const profileSchema = z.object({
  display_name: z.string().trim().min(1).max(48).optional(),
  gender: genderEnum.optional(),
  age: z.number().int().min(13).max(120).optional(),
  preferred_theme: themeEnum.nullable().optional(),
});

const createTokenSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

async function clearUserTemporaryPrivateChats(db: DbClient, userId: string): Promise<void> {
  await db.execute(
    'DELETE FROM messages WHERE is_private = 1 AND chat_id IN (SELECT id FROM chats WHERE user_id = $1)',
    [userId]
  );
  await db.execute("UPDATE chats SET mode = 'censored' WHERE user_id = $1 AND mode = 'private'", [
    userId,
  ]);
}

export function createAuthRouter(db: DbClient): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db);

  router.get('/theme', async (_req, res) => {
    const settings = await getAiSettings(db);
    const defaultTheme = settings.default_theme ?? 'whatsapp';
    const branding = formatBranding(settings);
    log.debug('Served default theme and branding on app open', {
      defaultTheme,
      appName: branding.app_name,
    });
    res.json({ defaultTheme, branding });
  });

  router.get('/branding', async (_req, res) => {
    const settings = await getAiSettings(db);
    res.json({
      defaultTheme: settings.default_theme ?? 'whatsapp',
      branding: formatBranding(settings),
    });
  });

  router.post('/register', async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data.' });
      return;
    }

    const { username, email, password, display_name, gender, age } = parsed.data;
    const normalizedUsername = username.toLowerCase();
    const normalizedEmail = email.toLowerCase();

    const existing = await db.queryOne<{ id: string }>(
      'SELECT id FROM users WHERE lower(username) = $1 OR lower(email) = $2',
      [normalizedUsername, normalizedEmail]
    );

    if (existing) {
      res.status(409).json({ error: 'Username or email already exists.' });
      return;
    }

    const settings = await getAiSettings(db);
    const id = randomUUID();
    const now = new Date().toISOString();

    await db.execute(
      `INSERT INTO users (
        id, username, email, password_hash, display_name, gender, age, role,
        token_quota, tokens_used, image_credits_quota, image_credits_used, is_active, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'user', $8, 0, $9, 0, 1, $10)`,
      [
        id,
        normalizedUsername,
        normalizedEmail,
        hashPassword(password),
        display_name,
        gender,
        age,
        settings.default_user_token_quota,
        settings.default_image_quota,
        now,
      ]
    );

    const created = (await getUserById(db, id))!;
    const token = signSessionToken(id);
    log.info('User registered', {
      userId: id,
      username: normalizedUsername,
      gender,
      age,
      defaultTheme: settings.default_theme ?? 'whatsapp',
    });
    res.status(201).json({
      token,
      user: toPublicUser(created),
      defaultTheme: settings.default_theme ?? 'whatsapp',
      branding: formatBranding(settings),
    });
  });

  router.post('/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Username/email and password are required.' });
      return;
    }

    const idNorm = parsed.data.identifier.toLowerCase();
    const user = await db.queryOne<UserRecord>(
      'SELECT * FROM users WHERE lower(username) = $1 OR lower(email) = $2',
      [idNorm, idNorm]
    );

    if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
      log.warn('Login failed due to invalid credentials', { identifier: idNorm });
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    if (user.is_active === 0) {
      log.warn('Login rejected for disabled account', { userId: user.id, username: user.username });
      res.status(403).json({ error: 'Account is disabled by admin.' });
      return;
    }

    await clearUserTemporaryPrivateChats(db, user.id);
    const token = signSessionToken(user.id);
    const settings = await getAiSettings(db);
    log.info('User logged in and temporary private messages cleared', {
      userId: user.id,
      username: user.username,
      role: user.role,
      preferredTheme: user.preferred_theme ?? 'default',
      defaultTheme: settings.default_theme ?? 'whatsapp',
    });
    res.json({
      token,
      user: toPublicUser(user),
      defaultTheme: settings.default_theme ?? 'whatsapp',
      branding: formatBranding(settings),
    });
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const settings = await getAiSettings(db);
    res.json({
      user: req.user,
      defaultTheme: settings.default_theme ?? 'whatsapp',
      branding: formatBranding(settings),
    });
  });

  router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res) => {
    await clearUserTemporaryPrivateChats(db, req.user!.id);
    log.info('User logged out and temporary private messages cleared', { userId: req.user!.id });
    res.json({ ok: true });
  });

  router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update.' });
      return;
    }

    const user = req.user!;
    if (parsed.data.gender !== undefined && parsed.data.gender !== user.gender) {
      log.warn('Blocked locked gender change attempt', { userId: user.id });
      res.status(403).json({ error: 'Gender cannot be changed after signup.' });
      return;
    }
    if (parsed.data.age !== undefined && parsed.data.age !== (user.age ?? 18)) {
      log.warn('Blocked locked age change attempt', { userId: user.id });
      res.status(403).json({ error: 'Age cannot be changed after signup.' });
      return;
    }

    const nextName = parsed.data.display_name ?? user.display_name;
    const nextTheme =
      parsed.data.preferred_theme !== undefined
        ? parsed.data.preferred_theme
        : (user.preferred_theme ?? null);

    await db.execute('UPDATE users SET display_name = $1, preferred_theme = $2 WHERE id = $3', [
      nextName,
      nextTheme,
      user.id,
    ]);

    if (parsed.data.preferred_theme !== undefined) {
      log.info('User updated custom theme preference', {
        userId: user.id,
        preferredTheme: nextTheme ?? 'default',
      });
    }

    const updated = (await getUserById(db, user.id))!;
    res.json({ user: toPublicUser(updated) });
  });

  router.get('/tokens', requireAuth, async (req: AuthenticatedRequest, res) => {
    const rows = await db.query(
      'SELECT id, name, token_prefix, is_revoked, last_used_at, created_at FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC',
      [req.user!.id]
    );
    res.json({ tokens: rows });
  });

  router.post('/tokens', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = createTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Token name is required.' });
      return;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const secret = createApiTokenSecret();

    await db.execute(
      `INSERT INTO api_tokens (id, user_id, name, token_prefix, token_hash, is_revoked, created_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6)`,
      [id, req.user!.id, parsed.data.name, secret.prefix, secret.hash, now]
    );

    res.status(201).json({
      token: {
        id,
        name: parsed.data.name,
        token_prefix: secret.prefix,
        raw_token: secret.rawToken,
        created_at: now,
      },
    });
  });

  router.delete('/tokens/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const result = await db.execute(
      'UPDATE api_tokens SET is_revoked = 1 WHERE id = $1 AND user_id = $2',
      [String(req.params.id), req.user!.id]
    );
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
