import type { AiSettings, ChatContextRecord, ChatRecord, PersonaRecord, UserRecord } from '../types.js';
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
