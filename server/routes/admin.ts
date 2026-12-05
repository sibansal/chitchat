import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/database.js';
import { getAiSettings, getPersonaById, getUserById } from '../db/queries.js';
import { createAuthMiddleware, toPublicUser } from '../middleware/auth.js';
import { checkDrawThingsStatus } from '../services/drawthings.js';
import { evaluateGuardrail } from '../services/guardrails.js';
import { fetchLmStudioModels } from '../services/lmstudio.js';
import type { UserRecord } from '../types.js';
import { createApiTokenSecret } from '../utils/crypto.js';

const updateSettingsSchema = z.object({
  lm_studio_url: z.string().trim().url().optional(),
  lm_studio_api_key: z.string().max(500).optional(),
  lm_studio_model: z.string().trim().max(200).optional(),
  lm_temperature: z.number().min(0).max(2).optional(),
  lm_max_tokens: z.number().int().min(32).max(16384).optional(),
  draw_things_url: z.string().trim().url().optional(),
  draw_things_model: z.string().trim().max(200).optional(),
  draw_things_steps: z.number().int().min(1).max(150).optional(),
  draw_things_cfg_scale: z.number().min(1).max(30).optional(),
  draw_things_width: z.number().int().min(256).max(2048).optional(),
  draw_things_height: z.number().int().min(256).max(2048).optional(),
  default_user_token_quota: z.number().int().min(1000).max(100000000).optional(),
  default_image_quota: z.number().int().min(0).max(100000).optional(),
});

const updateUserSchema = z.object({
  role: z.enum(['user', 'admin']).optional(),
  is_active: z.boolean().optional(),
  token_quota: z.number().int().min(0).max(100000000).optional(),
  image_credits_quota: z.number().int().min(0).max(100000).optional(),
  gender: z.enum(['woman', 'man', 'non_binary', 'prefer_not_to_say']).optional(),
});

const adminCreateTokenSchema = z.object({
  user_id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
});

const guardrailTestSchema = z.object({
  text: z.string().min(1),
  mode: z.enum(['censored', 'private']),
  gender: z.enum(['woman', 'man', 'non_binary', 'prefer_not_to_say']),
  persona_id: z.string().optional(),
});

export function createAdminRouter(db: DbClient): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(db);

  router.use(requireAuth, requireAdmin);

  router.get('/settings', async (_req, res) => {
    const settings = await getAiSettings(db);
    res.json({ settings });
  });

  router.put('/settings', async (req, res) => {
    const parsed = updateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid AI settings.' });
      return;
    }

    const current = await getAiSettings(db);
    const next = { ...current, ...parsed.data, updated_at: new Date().toISOString() };

    await db.execute(
      `UPDATE ai_settings SET
        lm_studio_url = $1,
        lm_studio_api_key = $2,
        lm_studio_model = $3,
        lm_temperature = $4,
        lm_max_tokens = $5,
        draw_things_url = $6,
        draw_things_model = $7,
        draw_things_steps = $8,
        draw_things_cfg_scale = $9,
        draw_things_width = $10,
        draw_things_height = $11,
        default_user_token_quota = $12,
        default_image_quota = $13,
        updated_at = $14
      WHERE id = 1`,
      [
        next.lm_studio_url,
        next.lm_studio_api_key,
        next.lm_studio_model,
        next.lm_temperature,
        next.lm_max_tokens,
        next.draw_things_url,
        next.draw_things_model,
        next.draw_things_steps,
        next.draw_things_cfg_scale,
        next.draw_things_width,
        next.draw_things_height,
        next.default_user_token_quota,
        next.default_image_quota,
        next.updated_at,
      ]
    );

    res.json({ settings: next });
  });

  router.post('/test-lmstudio', async (req, res) => {
    const current = await getAiSettings(db);
    const overrideUrl = typeof req.body?.lm_studio_url === 'string' ? req.body.lm_studio_url : undefined;
    const overrideKey = typeof req.body?.lm_studio_api_key === 'string' ? req.body.lm_studio_api_key : undefined;

    const result = await fetchLmStudioModels({
      ...current,
      lm_studio_url: overrideUrl ?? current.lm_studio_url,
      lm_studio_api_key: overrideKey ?? current.lm_studio_api_key,
    });
    res.json(result);
  });

  router.post('/test-drawthings', async (req, res) => {
    const current = await getAiSettings(db);
    const overrideUrl = typeof req.body?.draw_things_url === 'string' ? req.body.draw_things_url : undefined;

    const result = await checkDrawThingsStatus({
      ...current,
      draw_things_url: overrideUrl ?? current.draw_things_url,
    });
    res.json(result);
  });

  router.get('/users', async (_req, res) => {
    const users = await db.query<UserRecord>('SELECT * FROM users ORDER BY created_at DESC');
    res.json({ users: users.map(toPublicUser) });
  });

  router.patch('/users/:id', async (req, res) => {
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid user update.' });
      return;
    }

    const user = await getUserById(db, String(req.params.id));
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const nextRole = parsed.data.role ?? user.role;
    const nextActive =
      parsed.data.is_active !== undefined ? (parsed.data.is_active ? 1 : 0) : user.is_active;
    const nextTokenQuota = parsed.data.token_quota ?? user.token_quota;
    const nextImageQuota = parsed.data.image_credits_quota ?? user.image_credits_quota;
    const nextGender = parsed.data.gender ?? user.gender;

    await db.execute(
      `UPDATE users
       SET role = $1, is_active = $2, token_quota = $3, image_credits_quota = $4, gender = $5
       WHERE id = $6`,
      [nextRole, nextActive, nextTokenQuota, nextImageQuota, nextGender, user.id]
    );

    const updated = (await getUserById(db, user.id))!;
    res.json({ user: toPublicUser(updated) });
  });

  router.post('/users/:id/reset-usage', async (req, res) => {
    const targetId = String(req.params.id);
    const result = await db.execute(
      'UPDATE users SET tokens_used = 0, image_credits_used = 0 WHERE id = $1',
      [targetId]
    );
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const updated = (await getUserById(db, targetId))!;
    res.json({ user: toPublicUser(updated) });
  });

  router.get('/tokens', async (_req, res) => {
    const tokens = await db.query(
      `SELECT t.id, t.user_id, u.username, t.name, t.token_prefix, t.is_revoked, t.last_used_at, t.created_at
       FROM api_tokens t
       JOIN users u ON u.id = t.user_id
       ORDER BY t.created_at DESC`
    );

    const summaryRow = await db.queryOne<{
      total_tokens: string | number;
      chat_tokens: string | number;
      image_count: string | number;
    }>(
      `SELECT
        COALESCE(SUM(total_tokens), 0) AS total_tokens,
        COALESCE(SUM(CASE WHEN kind = 'chat' THEN total_tokens ELSE 0 END), 0) AS chat_tokens,
        COALESCE(SUM(CASE WHEN kind = 'image' THEN 1 ELSE 0 END), 0) AS image_count
      FROM token_usage_logs`
    );

    const usageSummary = {
      total_tokens: Number(summaryRow?.total_tokens ?? 0),
      chat_tokens: Number(summaryRow?.chat_tokens ?? 0),
      image_count: Number(summaryRow?.image_count ?? 0),
    };

    const recentLogs = await db.query(
      `SELECT l.*, u.username
       FROM token_usage_logs l
       JOIN users u ON u.id = l.user_id
       ORDER BY l.created_at DESC
       LIMIT 30`
    );

    res.json({ tokens, usageSummary, recentLogs });
  });

  router.post('/tokens', async (req, res) => {
    const parsed = adminCreateTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'User ID and token name are required.' });
      return;
    }

    const user = await getUserById(db, parsed.data.user_id);
    if (!user) {
      res.status(404).json({ error: 'Target user not found.' });
      return;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const secret = createApiTokenSecret();

    await db.execute(
      `INSERT INTO api_tokens (id, user_id, name, token_prefix, token_hash, is_revoked, created_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6)`,
      [id, parsed.data.user_id, parsed.data.name, secret.prefix, secret.hash, now]
    );

    res.status(201).json({
      token: {
        id,
        user_id: parsed.data.user_id,
        name: parsed.data.name,
        token_prefix: secret.prefix,
        raw_token: secret.rawToken,
        created_at: now,
      },
    });
  });

  router.delete('/tokens/:id', async (req, res) => {
    const result = await db.execute('UPDATE api_tokens SET is_revoked = 1 WHERE id = $1', [
      String(req.params.id),
    ]);
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/guardrail-check', async (req, res) => {
    const parsed = guardrailTestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid guardrail check payload.' });
      return;
    }

    const persona = parsed.data.persona_id
      ? await getPersonaById(db, parsed.data.persona_id)
      : undefined;

    const decision = evaluateGuardrail({
      text: parsed.data.text,
      mode: parsed.data.mode,
      userGender: parsed.data.gender,
      persona,
    });

    res.json({ decision });
  });

  return router;
}
