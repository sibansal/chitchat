import { randomUUID } from 'node:crypto';
import type { DbClient } from '../db/database.js';
import type { PublicUser } from '../types.js';

export const IMAGE_TOKEN_COST = 250;

/** Check if user has remaining chat token quota. */
export function hasChatQuota(user: PublicUser): boolean {
  return user.tokens_used < user.token_quota;
}

/** Check if user has remaining image generation credits. */
export function hasImageQuota(user: PublicUser): boolean {
  return user.image_credits_used < user.image_credits_quota;
}

/** Record chat token usage on user row and audit log. */
export async function recordChatUsage(
  db: DbClient,
  params: {
    userId: string;
    chatId: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
  }
): Promise<void> {
  const total = params.promptTokens + params.completionTokens;
  await db.execute('UPDATE users SET tokens_used = tokens_used + $1 WHERE id = $2', [
    total,
    params.userId,
  ]);
  await db.execute(
    `INSERT INTO token_usage_logs (
      id, user_id, chat_id, kind, model, prompt_tokens, completion_tokens, total_tokens, created_at
    ) VALUES ($1, $2, $3, 'chat', $4, $5, $6, $7, $8)`,
    [
      randomUUID(),
      params.userId,
      params.chatId,
      params.model,
      params.promptTokens,
      params.completionTokens,
      total,
      new Date().toISOString(),
    ]
  );
}

/** Record image generation credit and token cost on user row and audit log. */
export async function recordImageUsage(
  db: DbClient,
  params: {
    userId: string;
    chatId: string;
    model: string;
  }
): Promise<void> {
  await db.execute(
    'UPDATE users SET image_credits_used = image_credits_used + 1, tokens_used = tokens_used + $1 WHERE id = $2',
    [IMAGE_TOKEN_COST, params.userId]
  );

  await db.execute(
    `INSERT INTO token_usage_logs (
      id, user_id, chat_id, kind, model, prompt_tokens, completion_tokens, total_tokens, created_at
    ) VALUES ($1, $2, $3, 'image', $4, 0, $5, $6, $7)`,
    [
      randomUUID(),
      params.userId,
      params.chatId,
      params.model,
      IMAGE_TOKEN_COST,
      IMAGE_TOKEN_COST,
      new Date().toISOString(),
    ]
  );
}
