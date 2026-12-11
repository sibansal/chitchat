import { Pool } from 'pg';

export interface QueryExecutor {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
  end?: () => Promise<void>;
}

export interface DbClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  execute(sql: string, params?: unknown[]): Promise<{ rowCount: number }>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

export const POSTGRES_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    gender TEXT NOT NULL DEFAULT 'prefer_not_to_say',
    age INTEGER NOT NULL DEFAULT 18,
    role TEXT NOT NULL DEFAULT 'user',
    preferred_theme TEXT DEFAULT NULL,
    token_quota INTEGER NOT NULL DEFAULT 100000,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    image_credits_quota INTEGER NOT NULL DEFAULT 50,
    image_credits_used INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS api_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    is_revoked INTEGER NOT NULL DEFAULT 0,
    last_used_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_settings (
    id INTEGER PRIMARY KEY,
    lm_studio_url TEXT NOT NULL,
    lm_studio_api_key TEXT NOT NULL DEFAULT '',
    lm_studio_model TEXT NOT NULL DEFAULT '',
    lm_temperature DOUBLE PRECISION NOT NULL DEFAULT 0.85,
    lm_max_tokens INTEGER NOT NULL DEFAULT 600,
    draw_things_url TEXT NOT NULL,
    draw_things_model TEXT NOT NULL DEFAULT '',
    draw_things_steps INTEGER NOT NULL DEFAULT 20,
    draw_things_cfg_scale DOUBLE PRECISION NOT NULL DEFAULT 7.0,
    draw_things_width INTEGER NOT NULL DEFAULT 768,
    draw_things_height INTEGER NOT NULL DEFAULT 768,
    default_user_token_quota INTEGER NOT NULL DEFAULT 100000,
    default_image_quota INTEGER NOT NULL DEFAULT 50,
    default_theme TEXT NOT NULL DEFAULT 'whatsapp',
    app_name TEXT NOT NULL DEFAULT 'Chitchat',
    app_tagline TEXT NOT NULL DEFAULT 'I am all ears',
    app_logo_url TEXT NOT NULL DEFAULT '',
    app_favicon_url TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS personalities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    tagline TEXT NOT NULL,
    bio TEXT NOT NULL,
    avatar_emoji TEXT NOT NULL,
    avatar_url TEXT NOT NULL DEFAULT '',
    face_description TEXT NOT NULL DEFAULT '',
    accent_color TEXT NOT NULL,
    persona_gender TEXT NOT NULL,
    age INTEGER NOT NULL DEFAULT 24,
    is_r_rated INTEGER NOT NULL DEFAULT 0,
    target_user_genders TEXT NOT NULL,
    traits_json TEXT NOT NULL,
    system_prompt TEXT NOT NULL,
    opener_message TEXT NOT NULL,
    playful_deflections_json TEXT NOT NULL,
    created_by_user_id TEXT REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    persona_id TEXT NOT NULL REFERENCES personalities(id),
    title TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'censored',
    interactive_mode INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chat_contexts (
    chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    scenario TEXT NOT NULL DEFAULT '',
    pinned_facts_json TEXT NOT NULL DEFAULT '[]',
    reference_notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    image_data_url TEXT,
    image_prompt TEXT,
    guardrail_triggered TEXT NOT NULL DEFAULT 'none',
    is_private INTEGER NOT NULL DEFAULT 0,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS token_usage_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chat_id TEXT,
    kind TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_api_configs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    provider_type TEXT NOT NULL,
    base_url TEXT NOT NULL,
    endpoint_path TEXT NOT NULL DEFAULT '',
    api_key TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    temperature DOUBLE PRECISION NOT NULL DEFAULT 0.85,
    max_tokens INTEGER NOT NULL DEFAULT 600,
    width INTEGER NOT NULL DEFAULT 768,
    height INTEGER NOT NULL DEFAULT 768,
    steps INTEGER NOT NULL DEFAULT 20,
    cfg_scale DOUBLE PRECISION NOT NULL DEFAULT 7.0,
    negative_prompt TEXT NOT NULL DEFAULT 'blurry, low quality, deformed, watermark',
    negative_prompt_safe TEXT NOT NULL DEFAULT 'blurry, low quality, deformed, watermark, extra limbs, nsfw, nude, explicit',
    negative_prompt_private TEXT NOT NULL DEFAULT 'blurry, low quality, deformed, watermark, extra limbs',
    prompt_append_safe TEXT NOT NULL DEFAULT '',
    prompt_append_private TEXT NOT NULL DEFAULT '',
    include_persona INTEGER NOT NULL DEFAULT 0,
    keep_face_same INTEGER NOT NULL DEFAULT 0,
    use_phi_beauty_ratio INTEGER NOT NULL DEFAULT 0,
    custom_params_json TEXT NOT NULL DEFAULT '{}',
    custom_headers_json TEXT NOT NULL DEFAULT '{}',
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

/** Wrap a pg-compatible Pool in the application DbClient interface. */
export function wrapPool(pool: QueryExecutor): DbClient {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await pool.query(sql, params);
      return res.rows as T[];
    },
    async queryOne<T = Record<string, unknown>>(
      sql: string,
      params: unknown[] = []
    ): Promise<T | undefined> {
      const res = await pool.query(sql, params);
      return res.rows[0] as T | undefined;
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ rowCount: number }> {
      const res = await pool.query(sql, params);
      return { rowCount: res.rowCount ?? 0 };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async close(): Promise<void> {
      if (pool.end) {
        await pool.end();
      }
    },
  };
}

/** Connect to a PostgreSQL server using a connection URL. */
export function createPostgresDb(connectionString: string): DbClient {
  const pool = new Pool({ connectionString });
  return wrapPool(pool);
}

/** Create PostgreSQL tables if missing and apply safe additive column upgrades. */
export async function ensureSchema(db: DbClient): Promise<void> {
  await db.exec(POSTGRES_SCHEMA_SQL);
  await db.exec("ALTER TABLE personalities ADD COLUMN IF NOT EXISTS avatar_url TEXT NOT NULL DEFAULT '';");
  await db.exec("ALTER TABLE personalities ADD COLUMN IF NOT EXISTS face_description TEXT NOT NULL DEFAULT '';");
  await db.exec('ALTER TABLE personalities ADD COLUMN IF NOT EXISTS created_by_user_id TEXT REFERENCES users(id) ON DELETE CASCADE;');
  await db.exec('ALTER TABLE personalities ADD COLUMN IF NOT EXISTS age INTEGER NOT NULL DEFAULT 24;');
  await db.exec('ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_private INTEGER NOT NULL DEFAULT 0;');
  await db.exec("ALTER TABLE ai_api_configs ADD COLUMN IF NOT EXISTS negative_prompt_safe TEXT NOT NULL DEFAULT 'blurry, low quality, deformed, watermark, extra limbs, nsfw, nude, explicit';");
  await db.exec("ALTER TABLE ai_api_configs ADD COLUMN IF NOT EXISTS negative_prompt_private TEXT NOT NULL DEFAULT 'blurry, low quality, deformed, watermark, extra limbs';");
  await db.exec("ALTER TABLE ai_api_configs ADD COLUMN IF NOT EXISTS prompt_append_safe TEXT NOT NULL DEFAULT '';");
  await db.exec("ALTER TABLE ai_api_configs ADD COLUMN IF NOT EXISTS prompt_append_private TEXT NOT NULL DEFAULT '';");
  await db.exec('ALTER TABLE ai_api_configs ADD COLUMN IF NOT EXISTS keep_face_same INTEGER NOT NULL DEFAULT 0;');
  await db.exec('ALTER TABLE ai_api_configs ADD COLUMN IF NOT EXISTS use_phi_beauty_ratio INTEGER NOT NULL DEFAULT 0;');
  await db.exec('ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_theme TEXT DEFAULT NULL;');
  await db.exec("ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS default_theme TEXT NOT NULL DEFAULT 'whatsapp';");
  await db.exec("ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS app_name TEXT NOT NULL DEFAULT 'Chitchat';");
  await db.exec("ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS app_tagline TEXT NOT NULL DEFAULT 'I am all ears';");
  await db.exec("ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS app_logo_url TEXT NOT NULL DEFAULT '';");
  await db.exec("ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS app_favicon_url TEXT NOT NULL DEFAULT '';");
  await db.exec('ALTER TABLE chats ADD COLUMN IF NOT EXISTS interactive_mode INTEGER NOT NULL DEFAULT 0;');
  await db.exec('ALTER TABLE users ADD COLUMN IF NOT EXISTS age INTEGER NOT NULL DEFAULT 18;');
  await db.exec('ALTER TABLE personalities ADD COLUMN IF NOT EXISTS is_r_rated INTEGER NOT NULL DEFAULT 0;');
}
