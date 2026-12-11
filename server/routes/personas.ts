import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/database.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Gender, PersonaRecord } from '../types.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('personas-routes');

const createPersonaSchema = z.object({
  name: z.string().trim().min(2).max(48),
  persona_gender: z.enum(['woman', 'man', 'trans', 'non_binary']),
  age: z.number().int().min(13).max(120).default(24),
  is_r_rated: z.boolean().default(false),
  tagline: z.string().trim().min(2).max(100),
  bio: z.string().trim().min(4).max(600),
  traits: z.array(z.string().trim().min(1).max(24)).max(6).default([]),
  face_description: z.string().trim().max(400).default(''),
  system_prompt: z.string().trim().max(1000).default(''),
  opener_message: z.string().trim().max(400).default(''),
  avatar_emoji: z.string().trim().max(8).default('✨'),
  accent_color: z.string().trim().max(16).default('#6366f1'),
});

/** Match men -> women, women -> men, trans -> men, and always show user's own custom personas. */
function isRecommendedForUser(row: PersonaRecord, userGender: Gender, userId: string): boolean {
  if (row.created_by_user_id && row.created_by_user_id === userId) {
    return true;
  }
  if (userGender === 'man') return row.persona_gender === 'woman';
  if (userGender === 'woman') return row.persona_gender === 'man';
  if (userGender === 'trans') return row.persona_gender === 'man';
  return true;
}

function formatPersona(row: PersonaRecord, userGender: Gender, userId: string) {
  const targetGenders = JSON.parse(row.target_user_genders) as string[];
  const traits = JSON.parse(row.traits_json) as string[];
  const recommended = isRecommendedForUser(row, userGender, userId);

  return {
    id: row.id,
    name: row.name,
    tagline: row.tagline,
    bio: row.bio,
    avatar_emoji: row.avatar_emoji,
    avatar_url: row.avatar_url,
    accent_color: row.accent_color,
    persona_gender: row.persona_gender,
    age: row.age ?? 24,
    is_r_rated: Boolean(row.is_r_rated),
    target_user_genders: targetGenders,
    traits,
    opener_message: row.opener_message,
    recommended,
    is_custom: row.created_by_user_id === userId,
  };
}

export function createPersonasRouter(db: DbClient): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db);

  router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const queryGender = req.query.gender as Gender | undefined;
    const activeGender: Gender = queryGender ?? req.user!.gender;
    const onlyRecommended = req.query.onlyRecommended === 'true';
    const isMinorUser = (req.user!.age ?? 18) < 18;

    const rows = await db.query<PersonaRecord>(
      `SELECT * FROM personalities
       WHERE (created_by_user_id IS NULL OR created_by_user_id = $1)
         AND ($2 >= 18 OR COALESCE(is_r_rated, 0) = 0)
       ORDER BY CASE WHEN created_by_user_id IS NULL THEN 1 ELSE 0 END ASC, name ASC`,
      [req.user!.id, req.user!.age ?? 18]
    );
    let mapped = rows
      .map((r) => formatPersona(r, activeGender, req.user!.id))
      .filter((p) => !isMinorUser || !p.is_r_rated);

    if (onlyRecommended) {
      mapped = mapped.filter((p) => p.recommended);
    }

    mapped.sort((a, b) => Number(b.recommended) - Number(a.recommended));

    res.json({
      userGender: activeGender,
      personas: mapped,
    });
  });

  router.get('/random', requireAuth, async (req: AuthenticatedRequest, res) => {
    const includeAll = req.query.all === 'true';
    const activeGender = req.user!.gender;
    const isMinorUser = (req.user!.age ?? 18) < 18;
    const rows = await db.query<PersonaRecord>(
      `SELECT * FROM personalities
       WHERE (created_by_user_id IS NULL OR created_by_user_id = $1)
         AND ($2 >= 18 OR COALESCE(is_r_rated, 0) = 0)`,
      [req.user!.id, req.user!.age ?? 18]
    );
    const formatted = rows
      .map((r) => formatPersona(r, activeGender, req.user!.id))
      .filter((p) => !isMinorUser || !p.is_r_rated);
    if (formatted.length === 0) {
      res.status(404).json({ error: 'No eligible personalities available.' });
      return;
    }
    const pool = includeAll ? formatted : formatted.filter((p) => p.recommended);
    const candidates = pool.length > 0 ? pool : formatted;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    res.json({ persona: pick });
  });

  router.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = createPersonaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid persona details.' });
      return;
    }

    const d = parsed.data;
    if (d.age < 18 && d.is_r_rated) {
      res.status(400).json({ error: 'Under-18 personas cannot be marked as R-rated.' });
      return;
    }
    if (d.is_r_rated && (req.user!.age ?? 18) < 18) {
      res.status(403).json({ error: 'Users under 18 cannot create R-rated personalities.' });
      return;
    }
    const id = `custom-${randomUUID()}`;
    const traits = d.traits.length > 0 ? d.traits : [d.persona_gender, 'Custom'];
    const systemPrompt =
      d.system_prompt ||
      `I am ${d.name} (${d.tagline}). ${d.bio} I text casually in natural English like a real friend, remember earlier messages, and never sound like a bot.`;
    const opener =
      d.opener_message ||
      `Hey! Just wrapped up my day and thought I would say hi. How is everything going with you?`;

    const deflections =
      d.age < 18
        ? {
            man: 'Let us keep this conversation safe and friendly.',
            woman: 'Let us keep this conversation safe and friendly.',
            trans: 'Let us keep this conversation safe and friendly.',
            non_binary: 'Let us keep this conversation safe and friendly.',
            prefer_not_to_say: 'Let us keep this conversation safe and friendly.',
          }
        : {
            man: `Easy there, handsome! We are still in safe chat — open a Private Chat with me if you want to drop the filter.`,
            woman: `Whoa, bold move, gorgeous! Let us keep this chat safe, or open a Private Chat if you want the unfiltered me.`,
            trans: `Haha, smooth! Keep this thread safe for now, or start a Private Chat if you want the filter off.`,
            non_binary: `Ooh, spicy energy! Let us keep this thread safe, or open a Private Chat for uncensored mode.`,
            prefer_not_to_say: `Whoa there! This chat is in safe mode — open a Private Chat if you want to take the filter off.`,
          };

    const targetGenders =
      d.persona_gender === 'woman'
        ? ['man', 'non_binary', 'prefer_not_to_say']
        : d.persona_gender === 'man'
          ? ['woman', 'trans', 'non_binary', 'prefer_not_to_say']
          : ['man', 'woman', 'trans', 'non_binary', 'prefer_not_to_say'];

    await db.execute(
      `INSERT INTO personalities (
        id, name, tagline, bio, avatar_emoji, avatar_url, face_description, accent_color,
        persona_gender, age, is_r_rated, target_user_genders, traits_json,
        system_prompt, opener_message, playful_deflections_json, created_by_user_id
      ) VALUES ($1, $2, $3, $4, $5, '', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        id,
        d.name,
        d.tagline,
        d.bio,
        d.avatar_emoji,
        d.face_description,
        d.accent_color,
        d.persona_gender,
        d.age,
        d.is_r_rated ? 1 : 0,
        JSON.stringify(targetGenders),
        JSON.stringify(traits),
        systemPrompt,
        opener,
        JSON.stringify(deflections),
        req.user!.id,
      ]
    );
    log.info('Custom persona created', {
      personaId: id,
      userId: req.user!.id,
      name: d.name,
      age: d.age,
      gender: d.persona_gender,
    });

    const created = await db.queryOne<PersonaRecord>('SELECT * FROM personalities WHERE id = $1', [id]);
    res.status(201).json({ persona: formatPersona(created!, req.user!.gender, req.user!.id) });
  });

  router.delete('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.id);
    const existing = await db.queryOne<PersonaRecord>(
      'SELECT * FROM personalities WHERE id = $1 AND created_by_user_id = $2',
      [targetId, req.user!.id]
    );

    if (!existing) {
      res.status(404).json({ error: 'Custom persona not found.' });
      return;
    }

    await db.execute('DELETE FROM chats WHERE persona_id = $1 AND user_id = $2', [
      targetId,
      req.user!.id,
    ]);
    await db.execute('DELETE FROM personalities WHERE id = $1 AND created_by_user_id = $2', [
      targetId,
      req.user!.id,
    ]);

    res.json({ ok: true });
  });

  return router;
}
