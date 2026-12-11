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
import { checkImageConfigStatus, generateConfiguredImage } from '../services/drawthings.js';
import { evaluateGuardrail } from '../services/guardrails.js';
import { fetchChatConfigModels, streamChatCompletion } from '../services/lmstudio.js';
import type { PersonaRecord, UserRecord } from '../types.js';
import { createApiTokenSecret } from '../utils/crypto.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('admin-routes');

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
  default_theme: z.enum(['whatsapp', 'apple_liquid']).optional(),
  app_name: z.string().trim().min(1).max(60).optional(),
  app_tagline: z.string().trim().max(120).optional(),
  app_logo_url: z.string().trim().max(2_000_000).optional(),
  app_favicon_url: z.string().trim().max(2_000_000).optional(),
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
  provider_type: z.enum([
    'lmstudio',
    'generic_chat',
    'drawthings',
    'generic_image',
    'drawthings_grpc',
    'generic_grpc',
  ]),
  base_url: z.string().trim().min(3).max(250),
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

const adminCreatePersonaSchema = z.object({
  name: z.string().trim().min(2).max(48),
  persona_gender: z.enum(['woman', 'man', 'trans', 'non_binary']),
  age: z.number().int().min(13).max(120).default(24),
  is_r_rated: z.boolean().default(false),
  tagline: z.string().trim().min(2).max(120),
  bio: z.string().trim().min(4).max(800),
  traits: z.array(z.string().trim().min(1).max(28)).max(8).default([]),
  face_description: z.string().trim().max(500).default(''),
  system_prompt: z.string().trim().max(1200).default(''),
  opener_message: z.string().trim().max(500).default(''),
  avatar_emoji: z.string().trim().max(8).default('✨'),
  accent_color: z.string().trim().max(24).default('#00a884'),
  avatar_url: z.string().trim().max(2000000).default(''),
});

const adminUpdatePersonaSchema = adminCreatePersonaSchema.partial();

function resolveTargetUserGenders(
  personaGender: 'woman' | 'man' | 'trans' | 'non_binary'
): string[] {
  if (personaGender === 'woman') return ['man', 'non_binary', 'prefer_not_to_say'];
  if (personaGender === 'man') return ['woman', 'trans', 'non_binary', 'prefer_not_to_say'];
  return ['man', 'woman', 'trans', 'non_binary', 'prefer_not_to_say'];
}

function formatAdminPersona(
  row: PersonaRecord,
  creatorUsername: string | null = null
) {
  return {
    id: row.id,
    name: row.name,
    tagline: row.tagline,
    bio: row.bio,
    avatar_emoji: row.avatar_emoji,
    avatar_url: row.avatar_url,
    face_description: row.face_description,
    accent_color: row.accent_color,
    persona_gender: row.persona_gender,
    age: row.age ?? 24,
    is_r_rated: Boolean(row.is_r_rated),
    traits: JSON.parse(row.traits_json),
    system_prompt: row.system_prompt,
    opener_message: row.opener_message,
    created_by_user_id: row.created_by_user_id ?? null,
    creator_username: creatorUsername,
  };
}

const generatePersonaSchema = z.object({
  prompt: z.string().trim().max(500).optional(),
});

const generatePersonaImageSchema = z.object({
  prompt: z.string().trim().max(500).optional(),
  name: z.string().trim().max(60).optional(),
  persona_gender: z.enum(['woman', 'man', 'trans', 'non_binary']).default('woman'),
  tagline: z.string().trim().max(120).optional(),
  face_description: z.string().trim().max(500).optional(),
});

function extractJsonObjectFromLlm(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const tryParse = (candidate: string) => {
    try {
      const parsed = JSON.parse(candidate);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };
  const direct = tryParse(cleaned);
  if (direct) return direct;
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return tryParse(cleaned.slice(firstBrace, lastBrace + 1));
  }
  return null;
}

function makePersonaSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${base || 'persona'}-${randomUUID().slice(0, 8)}`;
}

function buildPersonaDeflections(age = 25) {
  if (age < 18) {
    return {
      man: 'Let us keep this conversation safe and friendly.',
      woman: 'Let us keep this conversation safe and friendly.',
      trans: 'Let us keep this conversation safe and friendly.',
      non_binary: 'Let us keep this conversation safe and friendly.',
      prefer_not_to_say: 'Let us keep this conversation safe and friendly.',
    };
  }
  return {
    man: `Easy there, handsome! We are still in safe chat — open a Private Chat with me if you want to drop the filter.`,
    woman: `Whoa, bold move, gorgeous! Let us keep this chat safe, or open a Private Chat if you want the unfiltered me.`,
    trans: `Haha, smooth! Keep this thread safe for now, or start a Private Chat if you want the filter off.`,
    non_binary: `Ooh, spicy energy! Let us keep this thread safe, or open a Private Chat for uncensored mode.`,
    prefer_not_to_say: `Whoa there! This chat is in safe mode — open a Private Chat if you want to take the filter off.`,
  };
}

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
    log.info('Admin created AI API config', {
      configId: id,
      name: data.name,
      kind: data.kind,
      provider: data.provider_type,
      isActive: Boolean(data.is_active),
    });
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
    log.info('Admin updated AI API config', {
      configId: existing.id,
      name: updated?.name,
      kind: nextKind,
      isActive: nextActive === 1,
    });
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

    const activated = await getApiConfigById(db, existing.id);
    log.info('Admin activated AI API config', {
      configId: existing.id,
      name: activated?.name,
      kind: existing.kind,
    });
    res.json({ config: activated });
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
        default_theme = $14,
        app_name = $15,
        app_tagline = $16,
        app_logo_url = $17,
        app_favicon_url = $18,
        updated_at = $19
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
        next.default_theme ?? 'whatsapp',
        next.app_name ?? 'Chitchat',
        next.app_tagline ?? 'I am all ears',
        next.app_logo_url ?? '',
        next.app_favicon_url ?? '',
        next.updated_at,
      ]
    );
    log.info('Admin updated global settings', {
      defaultTheme: next.default_theme ?? 'whatsapp',
      appName: next.app_name ?? 'Chitchat',
      appTagline: next.app_tagline ?? 'I am all ears',
      hasCustomLogo: Boolean(next.app_logo_url),
      hasCustomFavicon: Boolean(next.app_favicon_url),
      defaultTokenQuota: next.default_user_token_quota,
      defaultImageQuota: next.default_image_quota,
    });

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

  router.get('/personas', async (_req, res) => {
    const rows = await db.query<PersonaRecord & { creator_username: string | null }>(
      `SELECT p.*, u.username AS creator_username
       FROM personalities p
       LEFT JOIN users u ON u.id = p.created_by_user_id
       ORDER BY CASE WHEN p.created_by_user_id IS NULL THEN 0 ELSE 1 END ASC, p.name ASC`
    );

    res.json({
      personas: rows.map((r) => formatAdminPersona(r, r.creator_username ?? null)),
    });
  });

  router.post('/personas', async (req, res) => {
    const parsed = adminCreatePersonaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid persona details.' });
      return;
    }

    const d = parsed.data;
    if (d.age < 18 && d.is_r_rated) {
      res.status(400).json({ error: 'Under-18 personas cannot be marked as R-rated.' });
      return;
    }

    const id = makePersonaSlug(d.name);
    const traits = d.traits.length > 0 ? d.traits : [d.persona_gender, 'Conversational'];
    const systemPrompt =
      d.system_prompt ||
      `I am ${d.name} (${d.tagline}). ${d.bio} I text casually in natural English like a real friend, remember earlier messages, and never sound like a bot.`;
    const opener =
      d.opener_message ||
      `Hey! Just wrapped up my afternoon and felt like texting. How is your day treating you?`;
    const targetGenders = resolveTargetUserGenders(d.persona_gender);

    await db.execute(
      `INSERT INTO personalities (
        id, name, tagline, bio, avatar_emoji, avatar_url, face_description, accent_color,
        persona_gender, age, is_r_rated, target_user_genders, traits_json,
        system_prompt, opener_message, playful_deflections_json, created_by_user_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NULL)`,
      [
        id,
        d.name,
        d.tagline,
        d.bio,
        d.avatar_emoji,
        d.avatar_url,
        d.face_description,
        d.accent_color,
        d.persona_gender,
        d.age,
        d.is_r_rated ? 1 : 0,
        JSON.stringify(targetGenders),
        JSON.stringify(traits),
        systemPrompt,
        opener,
        JSON.stringify(buildPersonaDeflections(d.age)),
      ]
    );

    const created = (await getPersonaById(db, id))!;
    log.info('Admin created global persona', {
      personaId: created.id,
      name: created.name,
      age: created.age,
      isRRated: Boolean(created.is_r_rated),
    });
    res.status(201).json({
      persona: formatAdminPersona(created, null),
    });
  });

  router.put('/personas/:id', async (req, res) => {
    const parsed = adminUpdatePersonaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid persona update.' });
      return;
    }

    const targetId = String(req.params.id);
    const existing = await db.queryOne<PersonaRecord & { creator_username: string | null }>(
      `SELECT p.*, u.username AS creator_username
       FROM personalities p
       LEFT JOIN users u ON u.id = p.created_by_user_id
       WHERE p.id = $1`,
      [targetId]
    );
    if (!existing) {
      res.status(404).json({ error: 'Persona not found.' });
      return;
    }

    const p = parsed.data;
    const nextAge = p.age ?? existing.age ?? 24;
    const nextIsRRated =
      p.is_r_rated !== undefined ? p.is_r_rated : Boolean(existing.is_r_rated);

    if (nextAge < 18 && nextIsRRated) {
      res.status(400).json({ error: 'Under-18 personas cannot be marked as R-rated.' });
      return;
    }

    const nextName = p.name ?? existing.name;
    const nextGender = p.persona_gender ?? existing.persona_gender;
    const nextTagline = p.tagline ?? existing.tagline;
    const nextBio = p.bio ?? existing.bio;
    const nextTraits =
      p.traits !== undefined
        ? p.traits.length > 0
          ? p.traits
          : [nextGender, 'Conversational']
        : (JSON.parse(existing.traits_json) as string[]);
    const nextFaceDesc = p.face_description ?? existing.face_description;
    const nextSystemPrompt =
      p.system_prompt !== undefined
        ? p.system_prompt || existing.system_prompt
        : existing.system_prompt;
    const nextOpener =
      p.opener_message !== undefined
        ? p.opener_message || existing.opener_message
        : existing.opener_message;
    const nextEmoji = p.avatar_emoji ?? existing.avatar_emoji;
    const nextAccent = p.accent_color ?? existing.accent_color;
    const nextAvatarUrl = p.avatar_url ?? existing.avatar_url;
    const nextTargetGenders = resolveTargetUserGenders(nextGender);
    const nextDeflections =
      nextAge !== existing.age
        ? JSON.stringify(buildPersonaDeflections(nextAge))
        : existing.playful_deflections_json;

    await db.execute(
      `UPDATE personalities SET
        name = $1,
        tagline = $2,
        bio = $3,
        avatar_emoji = $4,
        avatar_url = $5,
        face_description = $6,
        accent_color = $7,
        persona_gender = $8,
        age = $9,
        is_r_rated = $10,
        target_user_genders = $11,
        traits_json = $12,
        system_prompt = $13,
        opener_message = $14,
        playful_deflections_json = $15
      WHERE id = $16`,
      [
        nextName,
        nextTagline,
        nextBio,
        nextEmoji,
        nextAvatarUrl,
        nextFaceDesc,
        nextAccent,
        nextGender,
        nextAge,
        nextIsRRated ? 1 : 0,
        JSON.stringify(nextTargetGenders),
        JSON.stringify(nextTraits),
        nextSystemPrompt,
        nextOpener,
        nextDeflections,
        existing.id,
      ]
    );

    const updated = (await getPersonaById(db, existing.id))!;
    log.info('Admin updated persona', {
      personaId: updated.id,
      name: updated.name,
      age: updated.age,
      isRRated: Boolean(updated.is_r_rated),
    });
    res.json({
      persona: formatAdminPersona(updated, existing.creator_username ?? null),
    });
  });

  router.delete('/personas/:id', async (req, res) => {
    const targetId = String(req.params.id);
    const existing = await getPersonaById(db, targetId);
    if (!existing) {
      res.status(404).json({ error: 'Persona not found.' });
      return;
    }

    await db.execute('DELETE FROM chats WHERE persona_id = $1', [targetId]);
    await db.execute('DELETE FROM personalities WHERE id = $1', [targetId]);
    log.info('Admin deleted persona', { personaId: targetId, name: existing.name });
    res.json({ ok: true });
  });

  router.post('/personas/generate', async (req, res) => {
    const parsed = generatePersonaSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid persona generator prompt.' });
      return;
    }

    const userPrompt = parsed.data.prompt?.trim() ?? '';
    const chatApiConfig = await resolveApiConfig(db, 'chat');
    const existingNamesRows = await db.query<{ name: string }>('SELECT name FROM personalities');
    const existingNames = existingNamesRows.map((r) => r.name).join(', ');

    const systemInstruction =
      'You design realistic, warm, memorable AI chat personalities. Return ONLY one valid JSON object with no markdown fences or extra commentary.';
    const generationPrompt = [
      userPrompt
        ? `Create a fresh unique AI chat personality based on this idea: "${userPrompt}".`
        : 'Create a fresh, random, memorable India-based or global AI chat personality.',
      existingNames ? `Do NOT reuse these existing names: ${existingNames}.` : '',
      'Output valid JSON with these exact keys:',
      '{',
      '  "name": "Full Name",',
      '  "persona_gender": "woman" | "man" | "trans" | "non_binary",',
      '  "age": 25,',
      '  "tagline": "Short city/job vibe summary under 75 characters",',
      '  "bio": "2 concise sentences about background and hobbies",',
      '  "traits": ["Trait 1", "Trait 2", "Trait 3", "Trait 4"],',
      '  "face_description": "Visual appearance details: age range, hair, eyes, skin tone, smile, style",',
      '  "system_prompt": "First-person character voice instructions for natural human texting",',
      '  "opener_message": "Short natural first greeting text message",',
      '  "avatar_emoji": "1 emoji",',
      '  "portrait_prompt": "Detailed natural shoulders-up portrait photo description with lighting"',
      '}',
    ]
      .filter(Boolean)
      .join('\n');

    let parsedPersona: Record<string, unknown> | null = null;
    try {
      const chatRes = await streamChatCompletion({
        apiConfig: chatApiConfig,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: generationPrompt },
        ],
        onToken: () => {},
      });
      parsedPersona = extractJsonObjectFromLlm(chatRes.fullText);
      if (!parsedPersona) {
        res.status(502).json({
          error: `Chat API "${chatApiConfig.name}" did not return valid persona JSON.`,
        });
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chat API failed.';
      log.error('Admin persona generation Chat API failed', {
        configName: chatApiConfig.name,
        error: err,
      });
      res.status(502).json({
        error: `${msg} Check "${chatApiConfig.name}" (${chatApiConfig.base_url}) in Admin Panel.`,
      });
      return;
    }

    const rawGender = String(parsedPersona.persona_gender ?? '').toLowerCase();
    const personaGender: 'woman' | 'man' | 'trans' | 'non_binary' =
      rawGender === 'woman' || rawGender === 'man' || rawGender === 'trans' || rawGender === 'non_binary'
        ? rawGender
        : 'woman';
    const rawAge = Number(parsedPersona.age);
    const age = Number.isFinite(rawAge) && rawAge >= 13 && rawAge <= 120 ? Math.round(rawAge) : 25;

    const name = String(parsedPersona.name ?? '').trim().slice(0, 48) || 'Tara Kulkarni';
    const tagline = String(parsedPersona.tagline ?? '').trim().slice(0, 120) || 'Late-night cafe storyteller';
    const bio =
      String(parsedPersona.bio ?? '').trim().slice(0, 800) ||
      `${name} loves thoughtful conversations, music, and candid photo walks.`;
    const rawTraits = Array.isArray(parsedPersona.traits) ? parsedPersona.traits : [];
    const traits = rawTraits
      .map((t) => String(t).trim().slice(0, 28))
      .filter(Boolean)
      .slice(0, 6);
    const faceDescription =
      String(parsedPersona.face_description ?? '').trim().slice(0, 500) ||
      `Expressive portrait of ${name}, natural warm lighting, friendly authentic expression`;
    const systemPrompt =
      String(parsedPersona.system_prompt ?? '').trim().slice(0, 1200) ||
      `I am ${name}, ${tagline}. ${bio} I text like a real person in casual English.`;
    const openerMessage =
      String(parsedPersona.opener_message ?? '').trim().slice(0, 500) ||
      `Hey there! Just grabbing a quick break — what are you up to right now?`;
    const avatarEmoji = String(parsedPersona.avatar_emoji ?? '').trim().slice(0, 8) || '✨';
    const portraitPrompt =
      String(parsedPersona.portrait_prompt ?? '').trim().slice(0, 500) ||
      `realistic shoulders-up candid portrait photo of ${name}, ${faceDescription}, natural soft lighting`;

    let avatarUrl = '';
    let imageError: string | null = null;
    try {
      const imageApiConfig = await resolveApiConfig(db, 'image');
      const tempPersona: PersonaRecord = {
        id: 'draft-preview',
        name,
        tagline,
        bio,
        avatar_emoji: avatarEmoji,
        avatar_url: '',
        face_description: faceDescription,
        accent_color: '#00a884',
        persona_gender: personaGender,
        age,
        is_r_rated: 0,
        target_user_genders: '[]',
        traits_json: JSON.stringify(traits),
        system_prompt: systemPrompt,
        opener_message: openerMessage,
        playful_deflections_json: '{}',
        created_by_user_id: null,
      };
      const imgRes = await generateConfiguredImage({
        apiConfig: imageApiConfig,
        prompt: portraitPrompt,
        mode: 'censored',
        persona: tempPersona,
      });
      avatarUrl = imgRes.imageDataUrl;
    } catch (err) {
      imageError = err instanceof Error ? err.message : 'Image API could not generate portrait.';
    }

    res.json({
      draft: {
        name,
        persona_gender: personaGender,
        age,
        is_r_rated: false,
        tagline,
        bio,
        traits: traits.length > 0 ? traits : ['Warm', 'Witty', 'Spontaneous'],
        face_description: faceDescription,
        system_prompt: systemPrompt,
        opener_message: openerMessage,
        avatar_emoji: avatarEmoji,
        accent_color: '#00a884',
        avatar_url: avatarUrl,
      },
      imageError,
    });
  });

  router.post('/personas/generate-image', async (req, res) => {
    const parsed = generatePersonaImageSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid persona image payload.' });
      return;
    }

    const d = parsed.data;
    const imageApiConfig = await resolveApiConfig(db, 'image');
    const promptText =
      d.prompt ||
      [
        d.name ? `realistic shoulders-up portrait photo of ${d.name}` : 'realistic shoulders-up portrait photo',
        d.face_description || '',
        d.tagline || '',
        'natural soft lighting, candid eye contact',
      ]
        .filter(Boolean)
        .join(', ');

    const tempPersona: PersonaRecord = {
      id: 'draft-preview',
      name: d.name || 'Portrait',
      tagline: d.tagline || '',
      bio: '',
      avatar_emoji: '✨',
      avatar_url: '',
      face_description: d.face_description || '',
      accent_color: '#00a884',
      persona_gender: d.persona_gender,
      age: 24,
      is_r_rated: 0,
      target_user_genders: '[]',
      traits_json: '[]',
      system_prompt: '',
      opener_message: '',
      playful_deflections_json: '{}',
      created_by_user_id: null,
    };

    try {
      const imgRes = await generateConfiguredImage({
        apiConfig: imageApiConfig,
        prompt: promptText,
        mode: 'censored',
        persona: tempPersona,
      });
      res.json({ avatar_url: imgRes.imageDataUrl });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image generation failed.';
      res.status(502).json({
        error: `${msg} Check "${imageApiConfig.name}" (${imageApiConfig.base_url}) in Admin Panel.`,
      });
    }
  });

  return router;
}
