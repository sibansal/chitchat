import type {
  AiApiConfig,
  AiSettings,
  ApiConfigKind,
  ChatContextRecord,
  ChatRecord,
  PersonaRecord,
  UserRecord,
} from '../types.js';
import type { DbClient } from './database.js';

/** Read the singleton AI settings row. */
export async function getAiSettings(db: DbClient): Promise<AiSettings> {
  const row = await db.queryOne<AiSettings>('SELECT * FROM ai_settings WHERE id = 1');
  if (!row) {
    throw new Error('AI settings row is missing. Run db:seed first.');
  }
  return row;
}

/** Find a user by ID. */
export function getUserById(db: DbClient, id: string): Promise<UserRecord | undefined> {
  return db.queryOne<UserRecord>('SELECT * FROM users WHERE id = $1', [id]);
}

/** Find a persona by ID. */
export function getPersonaById(db: DbClient, id: string): Promise<PersonaRecord | undefined> {
  return db.queryOne<PersonaRecord>('SELECT * FROM personalities WHERE id = $1', [id]);
}

/** Find a chat thread owned by a user. */
export function getUserChatById(
  db: DbClient,
  chatId: string,
  userId: string
): Promise<ChatRecord | undefined> {
  return db.queryOne<ChatRecord>('SELECT * FROM chats WHERE id = $1 AND user_id = $2', [
    chatId,
    userId,
  ]);
}

/** Read bound context for a chat thread. */
export function getChatContext(db: DbClient, chatId: string): Promise<ChatContextRecord | undefined> {
  return db.queryOne<ChatContextRecord>('SELECT * FROM chat_contexts WHERE chat_id = $1', [chatId]);
}

/** List all saved AI API configurations for a kind or all kinds. */
export function listApiConfigs(db: DbClient, kind?: ApiConfigKind): Promise<AiApiConfig[]> {
  if (kind) {
    return db.query<AiApiConfig>(
      'SELECT * FROM ai_api_configs WHERE kind = $1 ORDER BY is_active DESC, created_at ASC',
      [kind]
    );
  }
  return db.query<AiApiConfig>(
    'SELECT * FROM ai_api_configs ORDER BY kind ASC, is_active DESC, created_at ASC'
  );
}

/** Find a specific AI API configuration by ID. */
export function getApiConfigById(db: DbClient, id: string): Promise<AiApiConfig | undefined> {
  return db.queryOne<AiApiConfig>('SELECT * FROM ai_api_configs WHERE id = $1', [id]);
}

/** Resolve either a requested config ID (matching kind) or the currently active config for that kind. */
export async function resolveApiConfig(
  db: DbClient,
  kind: ApiConfigKind,
  requestedId?: string
): Promise<AiApiConfig> {
  if (requestedId) {
    const specific = await db.queryOne<AiApiConfig>(
      'SELECT * FROM ai_api_configs WHERE id = $1 AND kind = $2',
      [requestedId, kind]
    );
    if (specific) return specific;
  }

  const active = await db.queryOne<AiApiConfig>(
    'SELECT * FROM ai_api_configs WHERE kind = $1 AND is_active = 1 LIMIT 1',
    [kind]
  );
  if (active) return active;

  const first = await db.queryOne<AiApiConfig>(
    'SELECT * FROM ai_api_configs WHERE kind = $1 ORDER BY created_at ASC LIMIT 1',
    [kind]
  );
  if (!first) {
    throw new Error(`No ${kind} API configuration found. Add one in Admin Panel.`);
  }
  return first;
}
