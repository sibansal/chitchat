import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/database.js';
import {
  getChatContext,
  getPersonaById,
  getUserChatById,
  resolveApiConfig,
} from '../db/queries.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';
import { fetchImageGenerationProgress, generateConfiguredImage } from '../services/drawthings.js';
import {
  containsMinorUnsafeContent,
  evaluateGuardrail,
  isMinorPersona,
} from '../services/guardrails.js';
import { detectPhotoIntent, extractLlmPhotoTag } from '../services/intent.js';
import { streamChatCompletion } from '../services/lmstudio.js';
import {
  buildInteractivePrompt,
  countTrailingAssistantTurns,
  hasConversationStopped,
  isAssistantFarewell,
  isConversationStopper,
  type InteractiveTrigger,
} from '../services/interactive.js';
import { buildOlderTurnsRecap, rememberFactsFromMessage } from '../services/memory.js';
import { buildSystemPrompt, normalizeMessagesForLlm, parsePinnedFacts } from '../services/promptBuilder.js';
import { hasChatQuota, hasImageQuota, recordChatUsage, recordImageUsage } from '../services/tokens.js';
import type { ChatRecord, MessageRecord, PersonaRecord, PublicUser } from '../types.js';
import { createLogger } from '../utils/logger.js';
import { formatImageReplyOneLiner } from '../utils/text.js';

const log = createLogger('chats-routes');

const createChatSchema = z.object({
  persona_id: z.string().min(1),
  mode: z.enum(['censored', 'private']).default('censored'),
  interactive_mode: z.boolean().default(false),
  title: z.string().trim().max(80).optional(),
  scenario: z.string().max(2000).optional(),
  pinned_facts: z
    .array(
      z.object({
        id: z.string().min(1),
        label: z.string().trim().min(1).max(60),
        value: z.string().trim().min(1).max(300),
      })
    )
    .optional(),
  reference_notes: z.string().max(4000).optional(),
});

const updateChatSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  mode: z.enum(['censored', 'private']).optional(),
  interactive_mode: z.boolean().optional(),
});

const idlePingSchema = z
  .object({
    trigger: z.enum(['idle', 'interactive', 'typing_too_long']).default('idle'),
  })
  .optional();

const updateContextSchema = z.object({
  scenario: z.string().max(2000),
  pinned_facts: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string().trim().min(1).max(60),
      value: z.string().trim().min(1).max(300),
    })
  ),
  reference_notes: z.string().max(4000),
});

const sendMessageSchema = z.object({
  content: z.string().trim().min(1).max(4000),
});

const createImageSchema = z.object({
  prompt: z.string().trim().min(1).max(1000),
});

const R_RATED_RESTRICTION_MSG =
  'This R-rated personality is restricted to users 18 and older.';

function isRestrictedRRatedForUser(persona: PersonaRecord, user: PublicUser): boolean {
  return Boolean(persona.is_r_rated) && (user.age ?? 18) < 18;
}

function isPrivateAllowed(persona: PersonaRecord, user: PublicUser): boolean {
  return (persona.age ?? 24) >= 18 && (user.age ?? 18) >= 18;
}

function writeSseEvent(res: { write: (chunk: string) => boolean }, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function generateContextualPhotoAndCaption(params: {
  db: DbClient;
  chat: ChatRecord;
  persona: PersonaRecord;
  user: PublicUser;
  prompt: string;
  userMsgId: string;
  includeChatContext?: boolean;
  captionOverride?: string;
}): Promise<{
  imageDataUrl: string;
  caption: string;
  model: string;
}> {
  const {
    db,
    chat,
    persona,
    user,
    prompt,
    userMsgId,
    includeChatContext = true,
    captionOverride,
  } = params;
  const apiConfig = await resolveApiConfig(db, 'image');
  const contextRow = includeChatContext ? await getChatContext(db, chat.id) : undefined;
  const cleanRecent = includeChatContext
    ? (
        await db.query<{
          role: 'user' | 'assistant' | 'system';
          content: string;
          guardrail_triggered: string;
        }>(
          'SELECT role, content, guardrail_triggered FROM messages WHERE chat_id = $1 AND id <> $2 ORDER BY created_at DESC LIMIT 24',
          [chat.id, userMsgId]
        )
      )
        .reverse()
        .filter((m) => m.guardrail_triggered === 'none')
    : [];

  const imgResult = await generateConfiguredImage({
    apiConfig,
    prompt,
    mode: chat.mode,
    persona,
    chatContext: contextRow,
    recentMessages: includeChatContext ? cleanRecent : undefined,
    userId: user.id,
  });

  const minorGuard = isMinorPersona(persona) || (user.age ?? 18) < 18;
  let caption = formatImageReplyOneLiner(captionOverride ?? '', prompt);
  if (minorGuard && caption && containsMinorUnsafeContent(caption)) {
    caption = '';
  }
  if (!caption) {
    try {
      const chatApiConfig = await resolveApiConfig(db, 'chat');
      const olderRecap = buildOlderTurnsRecap(
        cleanRecent.slice(0, Math.max(0, cleanRecent.length - 12))
      );
      const systemPrompt = buildSystemPrompt({
        persona,
        mode: chat.mode,
        userDisplayName: user.display_name,
        userGender: user.gender,
        userAge: user.age,
        context: contextRow,
        olderRecap,
      });
      const captionPrompt =
        `[System instruction: You just sent a photo to ${user.display_name}. ` +
        `Write ONLY one short, casual single-line reaction (1 short sentence under 15 words, no line breaks). ` +
        `Do NOT describe image details, do NOT repeat or mention any prompt, never say "Here you go", and never mention being an AI.]`;
      const captionMessages = normalizeMessagesForLlm(systemPrompt, [
        ...cleanRecent.slice(-12),
        { role: 'user', content: captionPrompt },
      ]);
      const captionResult = await streamChatCompletion({
        apiConfig: chatApiConfig,
        messages: captionMessages,
        onToken: () => {},
      });
      const cleaned = formatImageReplyOneLiner(captionResult.fullText, prompt);
      if (cleaned && !(minorGuard && containsMinorUnsafeContent(cleaned))) {
        caption = cleaned;
      }
      if (captionResult.promptTokens > 0 || captionResult.completionTokens > 0) {
        await recordChatUsage(db, {
          userId: user.id,
          chatId: chat.id,
          model: captionResult.model,
          promptTokens: captionResult.promptTokens,
          completionTokens: captionResult.completionTokens,
        });
      }
    } catch {
      // Keep image delivery working cleanly even if the text Chat API is offline.
    }
  }

  return {
    imageDataUrl: imgResult.imageDataUrl,
    caption,
    model: imgResult.model,
  };
}

export function createChatsRouter(db: DbClient): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db);

  // Poll real-time progress and blurred preview image when gRPC or HTTP progress is available.
  router.get('/image-progress', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const apiConfig = await resolveApiConfig(db, 'image');
      const progress = await fetchImageGenerationProgress(apiConfig, req.user?.id);
      res.json(progress);
    } catch {
      res.json({ supported: false, isGrpc: false, progress: 0, previewDataUrl: null });
    }
  });

  router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const chats = await db.query<Record<string, unknown>>(
      `SELECT
        c.*,
        p.name AS persona_name,
        p.avatar_emoji AS persona_avatar,
        p.avatar_url AS persona_avatar_url,
        p.accent_color AS persona_color,
        p.tagline AS persona_tagline,
        p.age AS persona_age
      FROM chats c
      JOIN personalities p ON p.id = c.persona_id
      WHERE c.user_id = $1
        AND ($2 >= 18 OR COALESCE(p.is_r_rated, 0) = 0)
      ORDER BY c.updated_at DESC`,
      [req.user!.id, req.user!.age ?? 18]
    );

    const lastMessages = await db.query<{ chat_id: string; content: string }>(
      `SELECT m.chat_id, m.content
       FROM messages m
       JOIN chats c ON c.id = m.chat_id
       WHERE c.user_id = $1
       ORDER BY m.created_at DESC`,
      [req.user!.id]
    );

    const latestByChat = new Map<string, string>();
    for (const row of lastMessages) {
      if (!latestByChat.has(row.chat_id)) {
        latestByChat.set(row.chat_id, row.content);
      }
    }

    const enriched = chats.map((c) => ({
      ...c,
      last_message: latestByChat.get(String(c.id)) ?? null,
    }));

    res.json({ chats: enriched });
  });

  router.post('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = createChatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid chat payload.' });
      return;
    }

    const persona = await getPersonaById(db, parsed.data.persona_id);

    if (!persona) {
      res.status(404).json({ error: 'Persona not found.' });
      return;
    }

    if (isRestrictedRRatedForUser(persona, req.user!)) {
      log.warn('Blocked under-18 user from opening chat with R-rated persona', {
        userId: req.user!.id,
        userAge: req.user!.age,
        personaId: persona.id,
      });
      res.status(403).json({ error: R_RATED_RESTRICTION_MSG });
      return;
    }

    if (parsed.data.mode === 'private' && !isPrivateAllowed(persona, req.user!)) {
      log.warn('Blocked private chat creation for under-18 user or persona', {
        userId: req.user!.id,
        userAge: req.user!.age,
        personaId: persona.id,
        personaAge: persona.age,
      });
      res
        .status(403)
        .json({ error: 'Private mode is not allowed for users or personalities under 18.' });
      return;
    }

    // One chat per user + AI persona: return existing conversation instead of creating duplicates.
    const existingChat = await db.queryOne<Record<string, unknown>>(
      'SELECT * FROM chats WHERE user_id = $1 AND persona_id = $2 ORDER BY updated_at DESC LIMIT 1',
      [req.user!.id, persona.id]
    );
    if (existingChat) {
      res.status(200).json({ chat: existingChat, existing: true });
      return;
    }

    const chatId = randomUUID();
    const now = new Date().toISOString();
    const title = parsed.data.title?.trim() || `${persona.name} Chat`;
    const interactiveMode = parsed.data.interactive_mode ? 1 : 0;

    await db.execute(
      `INSERT INTO chats (id, user_id, persona_id, title, mode, interactive_mode, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [chatId, req.user!.id, persona.id, title, parsed.data.mode, interactiveMode, now, now]
    );

    await db.execute(
      `INSERT INTO chat_contexts (chat_id, scenario, pinned_facts_json, reference_notes, updated_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        chatId,
        parsed.data.scenario ?? '',
        JSON.stringify(parsed.data.pinned_facts ?? []),
        parsed.data.reference_notes ?? '',
        now,
      ]
    );

    const openerId = randomUUID();
    await db.execute(
      `INSERT INTO messages (id, chat_id, role, content, guardrail_triggered, created_at)
       VALUES ($1, $2, 'assistant', $3, 'none', $4)`,
      [openerId, chatId, persona.opener_message, now]
    );

    log.info('Chat thread created', {
      chatId,
      userId: req.user!.id,
      personaId: persona.id,
      personaAge: persona.age,
      mode: parsed.data.mode,
    });

    res.status(201).json({
      chat: {
        id: chatId,
        user_id: req.user!.id,
        persona_id: persona.id,
        title,
        mode: parsed.data.mode,
        interactive_mode: interactiveMode,
        created_at: now,
        updated_at: now,
      },
    });
  });

  router.get('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const chat = await getUserChatById(db, String(req.params.id), req.user!.id);

    if (!chat) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }

    const persona = (await getPersonaById(db, chat.persona_id))!;
    if (isRestrictedRRatedForUser(persona, req.user!)) {
      res.status(403).json({ error: R_RATED_RESTRICTION_MSG });
      return;
    }
    if (!isPrivateAllowed(persona, req.user!) && chat.mode === 'private') {
      chat.mode = 'censored';
      await db.execute('DELETE FROM messages WHERE chat_id = $1 AND is_private = 1', [chat.id]);
      await db.execute("UPDATE chats SET mode = 'censored' WHERE id = $1", [chat.id]);
    }
    const contextRow = await getChatContext(db, chat.id);
    const messages = await db.query<MessageRecord>(
      'SELECT * FROM messages WHERE chat_id = $1 ORDER BY created_at ASC',
      [chat.id]
    );

    res.json({
      chat,
      persona: {
        id: persona.id,
        name: persona.name,
        tagline: persona.tagline,
        bio: persona.bio,
        avatar_emoji: persona.avatar_emoji,
        avatar_url: persona.avatar_url,
        accent_color: persona.accent_color,
        persona_gender: persona.persona_gender,
        age: persona.age ?? 24,
        is_r_rated: Boolean(persona.is_r_rated),
        traits: JSON.parse(persona.traits_json),
        is_custom: Boolean(persona.created_by_user_id),
      },
      context: {
        scenario: contextRow?.scenario ?? '',
        pinned_facts: contextRow ? parsePinnedFacts(contextRow.pinned_facts_json) : [],
        reference_notes: contextRow?.reference_notes ?? '',
        updated_at: contextRow?.updated_at ?? chat.updated_at,
      },
      messages,
    });
  });

  router.patch('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = updateChatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chat update payload.' });
      return;
    }

    const chat = await getUserChatById(db, String(req.params.id), req.user!.id);

    if (!chat) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }

    const persona = (await getPersonaById(db, chat.persona_id))!;
    const nextTitle = parsed.data.title ?? chat.title;
    const nextMode = parsed.data.mode ?? chat.mode;
    const nextInteractive =
      parsed.data.interactive_mode !== undefined
        ? parsed.data.interactive_mode
          ? 1
          : 0
        : (chat.interactive_mode ?? 0);

    if (nextMode === 'private' && !isPrivateAllowed(persona, req.user!)) {
      log.warn('Blocked switching to private mode for under-18 user or persona', {
        chatId: chat.id,
        userId: req.user!.id,
        userAge: req.user!.age,
        personaId: persona.id,
        personaAge: persona.age,
      });
      res
        .status(403)
        .json({ error: 'Private mode is not allowed for users or personalities under 18.' });
      return;
    }

    const now = new Date().toISOString();
    let privateCleared = false;
    if (chat.mode === 'private' && nextMode === 'censored') {
      await db.execute('DELETE FROM messages WHERE chat_id = $1 AND is_private = 1', [chat.id]);
      privateCleared = true;
      log.info('Cleared temporary private chat messages on mode switch', {
        chatId: chat.id,
        userId: req.user!.id,
      });
    }

    await db.execute(
      'UPDATE chats SET title = $1, mode = $2, interactive_mode = $3, updated_at = $4 WHERE id = $5',
      [nextTitle, nextMode, nextInteractive, now, chat.id]
    );

    res.json({
      chat: {
        ...chat,
        title: nextTitle,
        mode: nextMode,
        interactive_mode: nextInteractive,
        updated_at: now,
      },
      privateCleared,
    });
  });

  // Delete temporary private messages when exiting or closing a private chat session.
  router.post('/:id/clear-private', requireAuth, async (req: AuthenticatedRequest, res) => {
    const chat = await getUserChatById(db, String(req.params.id), req.user!.id);
    if (!chat) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }

    await db.execute('DELETE FROM messages WHERE chat_id = $1 AND is_private = 1', [chat.id]);
    await db.execute("UPDATE chats SET mode = 'censored' WHERE id = $1 AND mode = 'private'", [
      chat.id,
    ]);
    res.json({ ok: true });
  });

  router.delete('/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const result = await db.execute('DELETE FROM chats WHERE id = $1 AND user_id = $2', [
      String(req.params.id),
      req.user!.id,
    ]);

    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/:id/messages/:messageId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const chat = await getUserChatById(db, String(req.params.id), req.user!.id);
    if (!chat) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }

    const result = await db.execute('DELETE FROM messages WHERE id = $1 AND chat_id = $2', [
      String(req.params.messageId),
      chat.id,
    ]);
    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    res.json({ ok: true });
  });

  router.put('/:id/context', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = updateContextSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid context data.' });
      return;
    }

    const chatId = String(req.params.id);
    const chat = await getUserChatById(db, chatId, req.user!.id);

    if (!chat) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }

    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO chat_contexts (chat_id, scenario, pinned_facts_json, reference_notes, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (chat_id) DO UPDATE SET
         scenario = EXCLUDED.scenario,
         pinned_facts_json = EXCLUDED.pinned_facts_json,
         reference_notes = EXCLUDED.reference_notes,
         updated_at = EXCLUDED.updated_at`,
      [
        chatId,
        parsed.data.scenario,
        JSON.stringify(parsed.data.pinned_facts),
        parsed.data.reference_notes,
        now,
      ]
    );

    await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [now, chatId]);

    res.json({
      context: {
        scenario: parsed.data.scenario,
        pinned_facts: parsed.data.pinned_facts,
        reference_notes: parsed.data.reference_notes,
        updated_at: now,
      },
    });
  });

  router.post('/:id/messages', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = sendMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message content is required.' });
      return;
    }

    const user = req.user!;
    if (!hasChatQuota(user)) {
      res.status(429).json({ error: 'Token quota exhausted. Ask an admin to top up your quota.' });
      return;
    }

    const chat = await getUserChatById(db, String(req.params.id), user.id);

    if (!chat) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }

    const persona = (await getPersonaById(db, chat.persona_id))!;
    if (isRestrictedRRatedForUser(persona, user)) {
      log.warn('Blocked under-18 user message to R-rated persona', {
        chatId: chat.id,
        userId: user.id,
        userAge: user.age,
        personaId: persona.id,
      });
      res.status(403).json({ error: R_RATED_RESTRICTION_MSG });
      return;
    }
    const minorChat = isMinorPersona(persona) || (user.age ?? 18) < 18;
    const isPrivateTurn = chat.mode === 'private' && isPrivateAllowed(persona, user) ? 1 : 0;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const decision = evaluateGuardrail({
      text: parsed.data.content,
      mode: chat.mode,
      userGender: user.gender,
      userAge: user.age,
      persona,
    });

    if (!decision.allowed && decision.suppressReply) {
      log.warn('Blocked minor chat prompt with warning-only response', {
        chatId: chat.id,
        userId: user.id,
        personaId: persona.id,
        personaAge: persona.age,
        reason: decision.reason,
      });
      writeSseEvent(res, 'warning', {
        warning:
          decision.warning ??
          'Warning: This personality is under 18. Adult, sexual, explicit, or private-mode topics are not allowed.',
        trigger: decision.trigger,
      });
      res.end();
      return;
    }

    const userMsgId = randomUUID();
    const userCreatedAt = new Date().toISOString();

    await db.execute(
      `INSERT INTO messages (id, chat_id, role, content, guardrail_triggered, is_private, created_at)
       VALUES ($1, $2, 'user', $3, 'none', $4, $5)`,
      [userMsgId, chat.id, parsed.data.content, isPrivateTurn, userCreatedAt]
    );

    if (!decision.allowed && decision.reply) {
      const assistantMsgId = randomUUID();
      const assistantCreatedAt = new Date(Date.now() + 1).toISOString();

      await db.execute(
        `INSERT INTO messages (id, chat_id, role, content, guardrail_triggered, created_at)
         VALUES ($1, $2, 'assistant', $3, $4, $5)`,
        [assistantMsgId, chat.id, decision.reply, decision.trigger, assistantCreatedAt]
      );

      await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [
        assistantCreatedAt,
        chat.id,
      ]);

      writeSseEvent(res, 'start', { userMessageId: userMsgId, assistantMessageId: assistantMsgId });
      writeSseEvent(res, 'delta', { content: decision.reply });
      writeSseEvent(res, 'done', {
        guardrailTriggered: decision.trigger,
        assistantMessage: {
          id: assistantMsgId,
          chat_id: chat.id,
          role: 'assistant',
          content: decision.reply,
          image_data_url: null,
          image_prompt: null,
          guardrail_triggered: decision.trigger,
          prompt_tokens: 0,
          completion_tokens: 0,
          created_at: assistantCreatedAt,
        },
        tokensUsed: user.tokens_used,
        tokenQuota: user.token_quota,
      });
      res.end();
      return;
    }

    await rememberFactsFromMessage(db, chat.id, parsed.data.content);

    const assistantMsgId = randomUUID();
    writeSseEvent(res, 'start', { userMessageId: userMsgId, assistantMessageId: assistantMsgId });

    // 1. Direct natural-language photo request detection (auto photo vs text routing)
    const photoIntent = detectPhotoIntent(parsed.data.content);
    if (photoIntent.isPhotoRequest && hasImageQuota(user)) {
      const imgApiConfig = await resolveApiConfig(db, 'image');
      log.info('Auto-detected photo intent from chat message', {
        chatId: chat.id,
        userId: user.id,
        personaId: persona.id,
        imageConfig: imgApiConfig.name,
      });
      writeSseEvent(res, 'generating_image', { prompt: photoIntent.extractedPrompt });
      try {
        const photoRes = await generateContextualPhotoAndCaption({
          db,
          chat,
          persona,
          user,
          prompt: photoIntent.extractedPrompt,
          userMsgId,
        });
        const replyTime = new Date(
          Math.max(Date.now(), Date.parse(userCreatedAt) + 1)
        ).toISOString();
        await db.execute(
          `INSERT INTO messages (
            id, chat_id, role, content, image_data_url, image_prompt, guardrail_triggered, is_private, created_at
          ) VALUES ($1, $2, 'assistant', $3, $4, NULL, 'none', $5, $6)`,
          [assistantMsgId, chat.id, photoRes.caption, photoRes.imageDataUrl, isPrivateTurn, replyTime]
        );
        await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [replyTime, chat.id]);
        await recordImageUsage(db, {
          userId: user.id,
          chatId: chat.id,
          model: photoRes.model,
        });

        writeSseEvent(res, 'done', {
          guardrailTriggered: 'none',
          conversationStopped:
            isConversationStopper(parsed.data.content) || isAssistantFarewell(photoRes.caption),
          assistantMessage: {
            id: assistantMsgId,
            chat_id: chat.id,
            role: 'assistant',
            content: photoRes.caption,
            image_data_url: photoRes.imageDataUrl,
            image_prompt: null,
            guardrail_triggered: 'none',
            prompt_tokens: 0,
            completion_tokens: 0,
            created_at: replyTime,
          },
          tokensUsed: user.tokens_used,
          tokenQuota: user.token_quota,
          creditsUsed: user.image_credits_used + 1,
          creditsQuota: user.image_credits_quota,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Image generation failed.';
        writeSseEvent(res, 'error', {
          error: `${message} Check "${imgApiConfig.name}" (${imgApiConfig.base_url}) in Admin Panel.`,
        });
      } finally {
        res.end();
      }
      return;
    }

    const apiConfig = await resolveApiConfig(db, 'chat');
    const contextRow = await getChatContext(db, chat.id);

    const allRecent = await db.query<{ role: 'user' | 'assistant' | 'system'; content: string }>(
      'SELECT role, content FROM messages WHERE chat_id = $1 ORDER BY created_at DESC LIMIT 40',
      [chat.id]
    );
    allRecent.reverse();

    const splitIndex = Math.max(0, allRecent.length - 24);
    const olderTurns = allRecent.slice(0, splitIndex);
    const recentTurns = allRecent.slice(splitIndex);
    const olderRecap = buildOlderTurnsRecap(olderTurns);

    const systemPrompt = buildSystemPrompt({
      persona,
      mode: chat.mode,
      userDisplayName: user.display_name,
      userGender: user.gender,
      userAge: user.age,
      context: contextRow,
      olderRecap,
      interactiveMode: Number(chat.interactive_mode ?? 0) === 1,
    });

    const llmMessages = normalizeMessagesForLlm(systemPrompt, recentTurns);

    const abortController = new AbortController();
    req.on('close', () => abortController.abort());

    try {
      let leadingBuffer = '';
      let streamDecided = false;

      const result = await streamChatCompletion({
        apiConfig,
        messages: llmMessages,
        onToken: (delta) => {
          if (minorChat) return;
          if (streamDecided) {
            writeSseEvent(res, 'delta', { content: delta });
            return;
          }
          leadingBuffer += delta;
          const trimmed = leadingBuffer.trimStart();
          if (trimmed.length === 0) return;
          if (!trimmed.toUpperCase().startsWith('[[PHOTO:'.slice(0, Math.min(trimmed.length, 8)))) {
            streamDecided = true;
            writeSseEvent(res, 'delta', { content: leadingBuffer });
            leadingBuffer = '';
          }
        },
        signal: abortController.signal,
      });

      if (minorChat && containsMinorUnsafeContent(result.fullText)) {
        log.warn('Suppressed unsafe LLM output for under-18 persona', {
          chatId: chat.id,
          userId: user.id,
          personaId: persona.id,
        });
        await db.execute('DELETE FROM messages WHERE id = $1', [userMsgId]);
        writeSseEvent(res, 'warning', {
          warning:
            'Warning: Private Chat and adult topics are strictly disabled when the user or personality is under 18.',
          trigger: 'hard_block',
        });
        res.end();
        return;
      }

      const llmPhoto = extractLlmPhotoTag(result.fullText);
      if (llmPhoto.hasPhoto && minorChat) {
        const photoCheck = evaluateGuardrail({
          text: llmPhoto.imagePrompt,
          mode: chat.mode,
          userGender: user.gender,
          userAge: user.age,
          persona,
        });
        if (!photoCheck.allowed) {
          log.warn('Suppressed unsafe LLM photo tag for under-18 persona', {
            chatId: chat.id,
            userId: user.id,
            personaId: persona.id,
          });
          await db.execute('DELETE FROM messages WHERE id = $1', [userMsgId]);
          writeSseEvent(res, 'warning', {
            warning:
              photoCheck.warning ??
              'Warning: This personality is under 18. Adult, sexual, explicit, or private-mode topics are not allowed.',
            trigger: 'hard_block',
          });
          res.end();
          return;
        }
      }

      if (llmPhoto.hasPhoto && hasImageQuota(user)) {
        writeSseEvent(res, 'generating_image', { prompt: llmPhoto.imagePrompt });
        const photoRes = await generateContextualPhotoAndCaption({
          db,
          chat,
          persona,
          user,
          prompt: llmPhoto.imagePrompt,
          userMsgId,
          captionOverride: llmPhoto.cleanedText || undefined,
        });
        const replyTime = new Date(
          Math.max(Date.now(), Date.parse(userCreatedAt) + 1)
        ).toISOString();
        await db.execute(
          `INSERT INTO messages (
            id, chat_id, role, content, image_data_url, guardrail_triggered, is_private, prompt_tokens, completion_tokens, created_at
          ) VALUES ($1, $2, 'assistant', $3, $4, 'none', $5, $6, $7, $8)`,
          [
            assistantMsgId,
            chat.id,
            photoRes.caption,
            photoRes.imageDataUrl,
            isPrivateTurn,
            result.promptTokens,
            result.completionTokens,
            replyTime,
          ]
        );
        await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [replyTime, chat.id]);
        await recordChatUsage(db, {
          userId: user.id,
          chatId: chat.id,
          model: result.model,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
        });
        await recordImageUsage(db, {
          userId: user.id,
          chatId: chat.id,
          model: photoRes.model,
        });

        writeSseEvent(res, 'done', {
          guardrailTriggered: 'none',
          conversationStopped:
            isConversationStopper(parsed.data.content) || isAssistantFarewell(photoRes.caption),
          assistantMessage: {
            id: assistantMsgId,
            chat_id: chat.id,
            role: 'assistant',
            content: photoRes.caption,
            image_data_url: photoRes.imageDataUrl,
            image_prompt: null,
            guardrail_triggered: 'none',
            prompt_tokens: result.promptTokens,
            completion_tokens: result.completionTokens,
            created_at: replyTime,
          },
          tokensUsed: user.tokens_used + result.promptTokens + result.completionTokens,
          tokenQuota: user.token_quota,
          creditsUsed: user.image_credits_used + 1,
          creditsQuota: user.image_credits_quota,
        });
        res.end();
        return;
      }

      const finalContent = llmPhoto.cleanedText || result.fullText || '...';
      if (minorChat || (!streamDecided && leadingBuffer)) {
        writeSseEvent(res, 'delta', { content: finalContent });
      }

      const assistantCreatedAt = new Date(
        Math.max(Date.now(), Date.parse(userCreatedAt) + 1)
      ).toISOString();
      await db.execute(
        `INSERT INTO messages (
          id, chat_id, role, content, guardrail_triggered, is_private, prompt_tokens, completion_tokens, created_at
        ) VALUES ($1, $2, 'assistant', $3, 'none', $4, $5, $6, $7)`,
        [
          assistantMsgId,
          chat.id,
          finalContent,
          isPrivateTurn,
          result.promptTokens,
          result.completionTokens,
          assistantCreatedAt,
        ]
      );

      await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [
        assistantCreatedAt,
        chat.id,
      ]);

      await recordChatUsage(db, {
        userId: user.id,
        chatId: chat.id,
        model: result.model,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
      });

      const updatedTokensUsed = user.tokens_used + result.promptTokens + result.completionTokens;

      writeSseEvent(res, 'done', {
        guardrailTriggered: 'none',
        conversationStopped: isConversationStopper(parsed.data.content) || isAssistantFarewell(finalContent),
        assistantMessage: {
          id: assistantMsgId,
          chat_id: chat.id,
          role: 'assistant',
          content: finalContent,
          image_data_url: null,
          image_prompt: null,
          guardrail_triggered: 'none',
          prompt_tokens: result.promptTokens,
          completion_tokens: result.completionTokens,
          created_at: assistantCreatedAt,
        },
        tokensUsed: updatedTokensUsed,
        tokenQuota: user.token_quota,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Chat API request failed.';
      log.error('Chat completion failed during SSE stream', {
        chatId: chat.id,
        userId: user.id,
        configName: apiConfig.name,
        error: err,
      });
      writeSseEvent(res, 'error', {
        error: `${message} Check "${apiConfig.name}" (${apiConfig.base_url}) in Admin Panel.`,
      });
    } finally {
      res.end();
    }
  });

  router.post('/:id/image', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = createImageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Image prompt is required.' });
      return;
    }

    const user = req.user!;
    if (!hasImageQuota(user)) {
      res.status(429).json({ error: 'Image generation quota reached. Ask an admin for more credits.' });
      return;
    }

    const chat = await getUserChatById(db, String(req.params.id), user.id);

    if (!chat) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }

    const persona = (await getPersonaById(db, chat.persona_id))!;
    if (isRestrictedRRatedForUser(persona, user)) {
      log.warn('Blocked under-18 user image request for R-rated persona', {
        chatId: chat.id,
        userId: user.id,
        userAge: user.age,
        personaId: persona.id,
      });
      res.status(403).json({ error: R_RATED_RESTRICTION_MSG });
      return;
    }
    const isPrivateTurn = chat.mode === 'private' && isPrivateAllowed(persona, user) ? 1 : 0;
    const now = new Date().toISOString();
    const userMsgId = randomUUID();
    const userText = parsed.data.prompt.trim();

    const decision = evaluateGuardrail({
      text: parsed.data.prompt,
      mode: chat.mode,
      userGender: user.gender,
      userAge: user.age,
      persona,
    });

    if (!decision.allowed && decision.suppressReply) {
      log.warn('Blocked minor image prompt with warning-only response', {
        chatId: chat.id,
        userId: user.id,
        personaId: persona.id,
        reason: decision.reason,
      });
      res.json({
        blocked: true,
        suppressReply: true,
        trigger: decision.trigger,
        warning:
          decision.warning ??
          'Warning: This personality is under 18. Adult, sexual, explicit, or private-mode topics are not allowed.',
        userMessage: null,
        assistantMessage: null,
      });
      return;
    }

    await db.execute(
      `INSERT INTO messages (id, chat_id, role, content, image_prompt, guardrail_triggered, is_private, created_at)
       VALUES ($1, $2, 'user', $3, $4, 'none', $5, $6)`,
      [userMsgId, chat.id, userText, userText, isPrivateTurn, now]
    );

    if (!decision.allowed && decision.reply) {
      const assistantMsgId = randomUUID();
      const replyTime = new Date(Date.now() + 1).toISOString();
      await db.execute(
        `INSERT INTO messages (id, chat_id, role, content, guardrail_triggered, created_at)
         VALUES ($1, $2, 'assistant', $3, $4, $5)`,
        [assistantMsgId, chat.id, decision.reply, decision.trigger, replyTime]
      );

      await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [replyTime, chat.id]);

      res.json({
        blocked: true,
        trigger: decision.trigger,
        userMessage: {
          id: userMsgId,
          chat_id: chat.id,
          role: 'user',
          content: userText,
          image_data_url: null,
          image_prompt: parsed.data.prompt,
          guardrail_triggered: 'none',
          created_at: now,
        },
        assistantMessage: {
          id: assistantMsgId,
          chat_id: chat.id,
          role: 'assistant',
          content: decision.reply,
          image_data_url: null,
          image_prompt: null,
          guardrail_triggered: decision.trigger,
          created_at: replyTime,
        },
      });
      return;
    }

    await rememberFactsFromMessage(db, chat.id, userText);

    const apiConfig = await resolveApiConfig(db, 'image');

    try {
      const photoRes = await generateContextualPhotoAndCaption({
        db,
        chat,
        persona,
        user,
        prompt: parsed.data.prompt,
        userMsgId,
        includeChatContext: false,
      });

      const assistantMsgId = randomUUID();
      const replyTime = new Date().toISOString();

      await db.execute(
        `INSERT INTO messages (
          id, chat_id, role, content, image_data_url, image_prompt, guardrail_triggered, is_private, created_at
        ) VALUES ($1, $2, 'assistant', $3, $4, NULL, 'none', $5, $6)`,
        [assistantMsgId, chat.id, photoRes.caption, photoRes.imageDataUrl, isPrivateTurn, replyTime]
      );

      await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [replyTime, chat.id]);

      await recordImageUsage(db, {
        userId: user.id,
        chatId: chat.id,
        model: photoRes.model,
      });

      res.json({
        blocked: false,
        userMessage: {
          id: userMsgId,
          chat_id: chat.id,
          role: 'user',
          content: userText,
          image_data_url: null,
          image_prompt: null,
          guardrail_triggered: 'none',
          created_at: now,
        },
        assistantMessage: {
          id: assistantMsgId,
          chat_id: chat.id,
          role: 'assistant',
          content: photoRes.caption,
          image_data_url: photoRes.imageDataUrl,
          image_prompt: null,
          guardrail_triggered: 'none',
          created_at: replyTime,
        },
        creditsUsed: user.image_credits_used + 1,
        creditsQuota: user.image_credits_quota,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Image generation failed.';
      log.error('Manual chat image generation failed', {
        chatId: chat.id,
        userId: user.id,
        configName: apiConfig.name,
        error: err,
      });
      res.status(502).json({
        error: `${message} Check "${apiConfig.name}" (${apiConfig.base_url}) in Admin Panel.`,
      });
    }
  });

  // Auto self-reply when an open chat is idle (>30s standard, or 5s idle / >15s typing in interactive mode).
  router.post('/:id/idle-ping', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (!hasChatQuota(user)) {
      res.json({ skipped: true, reason: 'quota' });
      return;
    }

    const parsedBody = idlePingSchema.safeParse(req.body);
    const hasExplicitTrigger =
      typeof req.body?.trigger === 'string' && parsedBody.success && Boolean(parsedBody.data);
    const requestedTrigger: InteractiveTrigger =
      hasExplicitTrigger && parsedBody.data ? parsedBody.data.trigger : 'idle';

    const chat = await getUserChatById(db, String(req.params.id), user.id);
    if (!chat) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }

    const interactiveActive = Number(chat.interactive_mode ?? 0) === 1;
    if (!interactiveActive && requestedTrigger !== 'idle') {
      res.json({ skipped: true, reason: 'interactive_disabled' });
      return;
    }
    const effectiveTrigger: InteractiveTrigger = hasExplicitTrigger
      ? requestedTrigger
      : interactiveActive
        ? 'interactive'
        : 'idle';

    const persona = (await getPersonaById(db, chat.persona_id))!;
    if (isRestrictedRRatedForUser(persona, user)) {
      res.json({ skipped: true, reason: 'r_rated_restricted' });
      return;
    }
    const isPrivateTurn = chat.mode === 'private' && isPrivateAllowed(persona, user) ? 1 : 0;
    const contextRow = await getChatContext(db, chat.id);
    const allRecent = await db.query<{
      role: 'user' | 'assistant' | 'system';
      content: string;
      created_at: string;
    }>(
      'SELECT role, content, created_at FROM messages WHERE chat_id = $1 ORDER BY created_at DESC LIMIT 24',
      [chat.id]
    );
    allRecent.reverse();

    if (interactiveActive && hasConversationStopped(allRecent)) {
      res.json({ skipped: true, reason: 'stopper', conversationStopped: true });
      return;
    }

    const lastMsg = allRecent[allRecent.length - 1];
    const minCooldownMs = interactiveActive ? 4_000 : 25_000;
    if (lastMsg?.created_at && Date.now() - Date.parse(lastMsg.created_at) < minCooldownMs) {
      res.json({ skipped: true, reason: 'recent_activity' });
      return;
    }

    const consecutiveAiTurns = countTrailingAssistantTurns(allRecent);
    if (interactiveActive && consecutiveAiTurns >= 8) {
      res.json({ skipped: true, reason: 'max_nudges' });
      return;
    }

    try {
      const apiConfig = await resolveApiConfig(db, 'chat');
      const systemPrompt = buildSystemPrompt({
        persona,
        mode: chat.mode,
        userDisplayName: user.display_name,
        userGender: user.gender,
        userAge: user.age,
        context: contextRow,
        interactiveMode: interactiveActive,
      });
      const idlePrompt = buildInteractivePrompt({
        userDisplayName: user.display_name,
        trigger: effectiveTrigger,
        consecutiveAiTurns,
      });

      const llmMessages = normalizeMessagesForLlm(systemPrompt, [
        ...allRecent.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: idlePrompt },
      ]);

      const result = await streamChatCompletion({
        apiConfig,
        messages: llmMessages,
        onToken: () => {},
      });

      const content = extractLlmPhotoTag(result.fullText).cleanedText || result.fullText.trim();
      const minorIdle = isMinorPersona(persona) || (user.age ?? 18) < 18;
      if (!content || (minorIdle && containsMinorUnsafeContent(content))) {
        if (content) {
          log.warn('Blocked unsafe idle self-reply for under-18 persona', {
            chatId: chat.id,
            personaId: persona.id,
          });
        }
        res.json({ skipped: true, reason: content ? 'guardrail' : 'empty' });
        return;
      }

      const assistantMsgId = randomUUID();
      const createdAt = new Date().toISOString();
      await db.execute(
        `INSERT INTO messages (
          id, chat_id, role, content, guardrail_triggered, is_private, prompt_tokens, completion_tokens, created_at
        ) VALUES ($1, $2, 'assistant', $3, 'none', $4, $5, $6, $7)`,
        [assistantMsgId, chat.id, content, isPrivateTurn, result.promptTokens, result.completionTokens, createdAt]
      );
      await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [createdAt, chat.id]);

      await recordChatUsage(db, {
        userId: user.id,
        chatId: chat.id,
        model: result.model,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
      });

      log.info(
        interactiveActive ? 'Sent interactive auto-reply' : 'Sent 30s idle self-reply',
        {
          chatId: chat.id,
          personaId: persona.id,
          trigger: effectiveTrigger,
          model: result.model,
        }
      );

      res.json({
        skipped: false,
        conversationStopped: isAssistantFarewell(content),
        assistantMessage: {
          id: assistantMsgId,
          chat_id: chat.id,
          role: 'assistant',
          content,
          image_data_url: null,
          image_prompt: null,
          guardrail_triggered: 'none',
          prompt_tokens: result.promptTokens,
          completion_tokens: result.completionTokens,
          created_at: createdAt,
        },
        tokensUsed: user.tokens_used + result.promptTokens + result.completionTokens,
      });
    } catch (err) {
      log.debug('Skipped idle self-reply due to chat API error', { chatId: chat.id, error: err });
      res.json({ skipped: true, reason: 'offline' });
    }
  });

  return router;
}
