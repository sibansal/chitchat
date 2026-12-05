import { Router } from 'express';
import type { DbClient } from '../db/database.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Gender, PersonaRecord } from '../types.js';

function formatPersona(row: PersonaRecord, userGender: Gender) {
  const targetGenders = JSON.parse(row.target_user_genders) as string[];
  const traits = JSON.parse(row.traits_json) as string[];
  const recommended =
    userGender === 'prefer_not_to_say' ? true : targetGenders.includes(userGender);

  return {
    id: row.id,
    name: row.name,
    tagline: row.tagline,
    bio: row.bio,
    avatar_emoji: row.avatar_emoji,
    avatar_url: row.avatar_url,
    accent_color: row.accent_color,
    persona_gender: row.persona_gender,
    target_user_genders: targetGenders,
    traits,
    opener_message: row.opener_message,
    recommended,
  };
}

export function createPersonasRouter(db: DbClient): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db);

  router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const queryGender = req.query.gender as Gender | undefined;
    const activeGender: Gender = queryGender ?? req.user!.gender;
    const onlyRecommended = req.query.onlyRecommended === 'true';

    const rows = await db.query<PersonaRecord>('SELECT * FROM personalities ORDER BY name ASC');
    let mapped = rows.map((r) => formatPersona(r, activeGender));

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
    const rows = await db.query<PersonaRecord>('SELECT * FROM personalities');
    const formatted = rows.map((r) => formatPersona(r, activeGender));
    const pool = includeAll ? formatted : formatted.filter((p) => p.recommended);
    const candidates = pool.length > 0 ? pool : formatted;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    res.json({ persona: pick });
  });

  return router;
}
