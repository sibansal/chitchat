import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/database.js';
import {
  getAiSettings,
  getApiConfigById,
  getPersonaById,
  getUserById,
  listApiConfigs,
  resolveApiConfig,
} from '../db/queries.js';
import { createAuthMiddleware, toPublicUser } from '../middleware/auth.js';
import { checkImageConfigStatus } from '../services/drawthings.js';
import { evaluateGuardrail } from '../services/guardrails.js';
import { fetchChatConfigModels } from '../services/lmstudio.js';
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

function isValidJsonObjectString(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    const parsed = JSON.parse(raw);
    return Boolean(parsed) && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

const jsonObjectString = z
  .string()
  .max(4000)
  .refine(isValidJsonObjectString, { message: 'Must be a valid JSON object (e.g. {}).' });

const apiConfigSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['chat', 'image']),
  provider_type: z.enum(['lmstudio', 'generic_chat', 'drawthings', 'generic_image']),
  base_url: z.string().trim().url(),
  endpoint_path: z.string().trim().max(250).default(''),
  api_key: z.string().max(500).default(''),
  model: z.string().trim().max(200).default(''),
  temperature: z.number().min(0).max(2).default(0.85),
  max_tokens: z.number().int().min(32).max(16384).default(600),
  width: z.number().int().min(128).max(4096).default(768),
  height: z.number().int().min(128).max(4096).default(768),
  steps: z.number().int().min(1).max(150).default(20),
  cfg_scale: z.number().min(1).max(30).default(7.0),
  negative_prompt: z.string().max(1000).default('blurry, low quality, deformed, watermark'),
  negative_prompt_safe: z
    .string()
    .max(1000)
    .default('blurry, low quality, deformed, watermark, extra limbs, nsfw, nude, explicit'),
  negative_prompt_private: z
    .string()
    .max(1000)
    .default('blurry, low quality, deformed, watermark, extra limbs'),
  prompt_append_safe: z.string().max(1000).default(''),
  prompt_append_private: z.string().max(1000).default(''),
  include_persona: z.boolean().default(false),
  keep_face_same: z.boolean().default(false),
  use_phi_beauty_ratio: z.boolean().default(false),
  custom_params_json: jsonObjectString.default('{}'),
  custom_headers_json: jsonObjectString.default('{}'),
  is_active: z.boolean().default(false),
});

const updateApiConfigSchema = apiConfigSchema.partial();

const updateUserSchema = z.object({
  role: z.enum(['user', 'admin']).optional(),
  is_active: z.boolean().optional(),
  token_quota: z.number().int().min(0).max(100000000).optional(),
  image_credits_quota: z.number().int().min(0).max(100000).optional(),
  gender: z.enum(['woman', 'man', 'trans', 'non_binary', 'prefer_not_to_say']).optional(),
});

const adminCreateTokenSchema = z.object({
  user_id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
});

const guardrailTestSchema = z.object({
  text: z.string().min(1),
  mode: z.enum(['censored', 'private']),
  gender: z.enum(['woman', 'man', 'trans', 'non_binary', 'prefer_not_to_say']),
  persona_id: z.string().optional(),
});

export function createAdminRouter(db: DbClient): Router {
  const router = Router();
  const { requireAuth, requireAdmin } = createAuthMiddleware(db);

  router.use(requireAuth, requireAdmin);

  router.get('/configs', async (_req, res) => {
    const configs = await listApiConfigs(db);
    res.json({ configs });
  });

  router.post('/configs', async (req, res) => {
    const parsed = apiConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid API config.' });
      return;
    }

    const data = parsed.data;
    const id = randomUUID();
    const now = new Date().toISOString();

    if (data.is_active) {
      await db.execute('UPDATE ai_api_configs SET is_active = 0 WHERE kind = $1', [data.kind]);
    }

    await db.execute(
      `INSERT INTO ai_api_configs (
        id, name, kind, provider_type, base_url, endpoint_path, api_key, model,
        temperature, max_tokens, width, height, steps, cfg_scale,
        negative_prompt, negative_prompt_safe, negative_prompt_private,
        prompt_append_safe, prompt_append_private,
        include_persona, keep_face_same, use_phi_beauty_ratio,
        custom_params_json, custom_headers_json, is_active, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)`,
      [
        id,
        data.name,
        data.kind,
        data.provider_type,
        data.base_url,
        data.endpoint_path,
        data.api_key,
        data.model,
        data.temperature,
        data.max_tokens,
        data.width,
        data.height,
        data.steps,
        data.cfg_scale,
        data.negative_prompt,
        data.negative_prompt_safe,
        data.negative_prompt_private,
        data.prompt_append_safe,
        data.prompt_append_private,
        data.include_persona ? 1 : 0,
        data.keep_face_same ? 1 : 0,
        data.use_phi_beauty_ratio ? 1 : 0,
        data.custom_params_json,
        data.custom_headers_json,
        data.is_active ? 1 : 0,
        now,
        now,
      ]
    );

    const created = await getApiConfigById(db, id);
    res.status(201).json({ config: created });
  });

  router.put('/configs/:id', async (req, res) => {
    const parsed = updateApiConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid API config update.' });
      return;
    }

    const existing = await getApiConfigById(db, String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'API config not found.' });
      return;
    }

    const patch = parsed.data;
    const nextKind = patch.kind ?? existing.kind;
    const nextActive =
      patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : existing.is_active;

    if (nextActive === 1) {
      await db.execute('UPDATE ai_api_configs SET is_active = 0 WHERE kind = $1', [nextKind]);
    }

    const now = new Date().toISOString();
    await db.execute(
      `UPDATE ai_api_configs SET
        name = $1,
        kind = $2,
        provider_type = $3,
        base_url = $4,
        endpoint_path = $5,
        api_key = $6,
        model = $7,
        temperature = $8,
        max_tokens = $9,
        width = $10,
        height = $11,
        steps = $12,
        cfg_scale = $13,
        negative_prompt = $14,
        negative_prompt_safe = $15,
        negative_prompt_private = $16,
        prompt_append_safe = $17,
        prompt_append_private = $18,
        include_persona = $19,
        keep_face_same = $20,
        use_phi_beauty_ratio = $21,
        custom_params_json = $22,
        custom_headers_json = $23,
        is_active = $24,
        updated_at = $25
      WHERE id = $26`,
      [
        patch.name ?? existing.name,
        nextKind,
        patch.provider_type ?? existing.provider_type,
        patch.base_url ?? existing.base_url,
        patch.endpoint_path ?? existing.endpoint_path,
        patch.api_key ?? existing.api_key,
        patch.model ?? existing.model,
        patch.temperature ?? existing.temperature,
        patch.max_tokens ?? existing.max_tokens,
        patch.width ?? existing.width,
        patch.height ?? existing.height,
        patch.steps ?? existing.steps,
        patch.cfg_scale ?? existing.cfg_scale,
        patch.negative_prompt ?? existing.negative_prompt,
        patch.negative_prompt_safe ?? existing.negative_prompt_safe,
        patch.negative_prompt_private ?? existing.negative_prompt_private,
        patch.prompt_append_safe ?? existing.prompt_append_safe,
        patch.prompt_append_private ?? existing.prompt_append_private,
        patch.include_persona !== undefined
          ? patch.include_persona
            ? 1
            : 0
          : existing.include_persona,
        patch.keep_face_same !== undefined
          ? patch.keep_face_same
            ? 1
            : 0
          : existing.keep_face_same,
        patch.use_phi_beauty_ratio !== undefined
          ? patch.use_phi_beauty_ratio
            ? 1
            : 0
          : existing.use_phi_beauty_ratio,
        patch.custom_params_json ?? existing.custom_params_json,
        patch.custom_headers_json ?? existing.custom_headers_json,
        nextActive,
        now,
        existing.id,
      ]
    );

    const updated = await getApiConfigById(db, existing.id);
    res.json({ config: updated });
  });

  router.post('/configs/:id/activate', async (req, res) => {
    const existing = await getApiConfigById(db, String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'API config not found.' });
      return;
    }

    await db.execute('UPDATE ai_api_configs SET is_active = 0 WHERE kind = $1', [existing.kind]);
    await db.execute('UPDATE ai_api_configs SET is_active = 1, updated_at = $1 WHERE id = $2', [
      new Date().toISOString(),
      existing.id,
    ]);

    const updated = await getApiConfigById(db, existing.id);
    res.json({ config: updated });
  });

  router.post('/configs/:id/test', async (req, res) => {
    const existing = await getApiConfigById(db, String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'API config not found.' });
      return;
    }

    if (existing.kind === 'chat') {
      const result = await fetchChatConfigModels(existing);
      res.json(result);
      return;
    }

    const result = await checkImageConfigStatus(existing);
    res.json(result);
  });

  router.delete('/configs/:id', async (req, res) => {
    const existing = await getApiConfigById(db, String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: 'API config not found.' });
      return;
    }

    const sameKind = await listApiConfigs(db, existing.kind);
    if (sameKind.length <= 1) {
      res.status(400).json({ error: `Cannot delete the last ${existing.kind} configuration.` });
      return;
    }

    await db.execute('DELETE FROM ai_api_configs WHERE id = $1', [existing.id]);

    if (existing.is_active === 1) {
      const replacement = sameKind.find((c) => c.id !== existing.id);
      if (replacement) {
        await db.execute('UPDATE ai_api_configs SET is_active = 1 WHERE id = $1', [replacement.id]);
      }
    }

    res.json({ ok: true });
  });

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

    // Sync active chat and image configs so legacy settings endpoints stay consistent.
    const activeChat = await resolveApiConfig(db, 'chat').catch(() => null);
    if (activeChat) {
      await db.execute(
        `UPDATE ai_api_configs SET
          base_url = $1, api_key = $2, model = $3, temperature = $4, max_tokens = $5, updated_at = $6
         WHERE id = $7`,
        [
          next.lm_studio_url,
          next.lm_studio_api_key,
          next.lm_studio_model,
          next.lm_temperature,
          next.lm_max_tokens,
          next.updated_at,
          activeChat.id,
        ]
      );
    }

    const activeImage = await resolveApiConfig(db, 'image').catch(() => null);
    if (activeImage) {
      await db.execute(
        `UPDATE ai_api_configs SET
          base_url = $1, model = $2, steps = $3, cfg_scale = $4, width = $5, height = $6, updated_at = $7
         WHERE id = $8`,
        [
          next.draw_things_url,
          next.draw_things_model,
          next.draw_things_steps,
          next.draw_things_cfg_scale,
          next.draw_things_width,
          next.draw_things_height,
          next.updated_at,
          activeImage.id,
        ]
      );
    }

    res.json({ settings: next });
  });

  router.post('/test-lmstudio', async (req, res) => {
    const activeChat = await resolveApiConfig(db, 'chat');
    const overrideUrl = typeof req.body?.lm_studio_url === 'string' ? req.body.lm_studio_url : undefined;
    const overrideKey = typeof req.body?.lm_studio_api_key === 'string' ? req.body.lm_studio_api_key : undefined;

    const result = await fetchChatConfigModels({
      ...activeChat,
      base_url: overrideUrl ?? activeChat.base_url,
      api_key: overrideKey ?? activeChat.api_key,
    });
    res.json(result);
  });

  router.post('/test-drawthings', async (req, res) => {
    const activeImage = await resolveApiConfig(db, 'image');
    const overrideUrl = typeof req.body?.draw_things_url === 'string' ? req.body.draw_things_url : undefined;

    const result = await checkImageConfigStatus({
      ...activeImage,
      base_url: overrideUrl ?? activeImage.base_url,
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
