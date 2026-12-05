import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../db/database.js';
import { getAiSettings, getChatContext, getPersonaById, getUserChatById } from '../db/queries.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/auth.js';
import { generateDrawThingsImage } from '../services/drawthings.js';
import { evaluateGuardrail } from '../services/guardrails.js';
import { streamLmStudioChat } from '../services/lmstudio.js';
import { buildOlderTurnsRecap, rememberFactsFromMessage } from '../services/memory.js';
import { buildSystemPrompt, normalizeMessagesForLlm, parsePinnedFacts } from '../services/promptBuilder.js';
import { hasChatQuota, hasImageQuota, recordChatUsage, recordImageUsage } from '../services/tokens.js';
import type { MessageRecord } from '../types.js';

const createChatSchema = z.object({
  persona_id: z.string().min(1),
  mode: z.enum(['censored', 'private']).default('censored'),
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
});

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
  negative_prompt: z.string().max(500).optional(),
});

function writeSseEvent(res: { write: (chunk: string) => boolean }, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function createChatsRouter(db: DbClient): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db);

  router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
    const rows = await db.query(
      `SELECT
        c.*,
        p.name AS persona_name,
        p.avatar_emoji AS persona_avatar,
        p.avatar_url AS persona_avatar_url,
        p.accent_color AS persona_color,
        p.tagline AS persona_tagline,
        (SELECT content FROM messages m WHERE m.chat_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message
      FROM chats c
      JOIN personalities p ON p.id = c.persona_id
      WHERE c.user_id = $1
      ORDER BY c.updated_at DESC`,
      [req.user!.id]
    );

    res.json({ chats: rows });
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

    const chatId = randomUUID();
    const now = new Date().toISOString();
    const title = parsed.data.title?.trim() || `${persona.name} Chat`;

    await db.execute(
      `INSERT INTO chats (id, user_id, persona_id, title, mode, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [chatId, req.user!.id, persona.id, title, parsed.data.mode, now, now]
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

    res.status(201).json({
      chat: {
        id: chatId,
        user_id: req.user!.id,
        persona_id: persona.id,
        title,
        mode: parsed.data.mode,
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
        traits: JSON.parse(persona.traits_json),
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

    const nextTitle = parsed.data.title ?? chat.title;
    const nextMode = parsed.data.mode ?? chat.mode;
    const now = new Date().toISOString();

    await db.execute('UPDATE chats SET title = $1, mode = $2, updated_at = $3 WHERE id = $4', [
      nextTitle,
      nextMode,
      now,
      chat.id,
    ]);

    res.json({ chat: { ...chat, title: nextTitle, mode: nextMode, updated_at: now } });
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
    const userMsgId = randomUUID();
    const userCreatedAt = new Date().toISOString();

    await db.execute(
      `INSERT INTO messages (id, chat_id, role, content, guardrail_triggered, created_at)
       VALUES ($1, $2, 'user', $3, 'none', $4)`,
      [userMsgId, chat.id, parsed.data.content, userCreatedAt]
    );

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const decision = evaluateGuardrail({
      text: parsed.data.content,
      mode: chat.mode,
      userGender: user.gender,
      persona,
    });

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

    const settings = await getAiSettings(db);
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
      context: contextRow,
      olderRecap,
    });

    const llmMessages = normalizeMessagesForLlm(systemPrompt, recentTurns);

    const assistantMsgId = randomUUID();
    writeSseEvent(res, 'start', { userMessageId: userMsgId, assistantMessageId: assistantMsgId });

    const abortController = new AbortController();
    req.on('close', () => abortController.abort());

    try {
      const result = await streamLmStudioChat({
        settings,
        messages: llmMessages,
        onToken: (delta) => writeSseEvent(res, 'delta', { content: delta }),
        signal: abortController.signal,
      });

      const assistantCreatedAt = new Date().toISOString();
      await db.execute(
        `INSERT INTO messages (
          id, chat_id, role, content, guardrail_triggered, prompt_tokens, completion_tokens, created_at
        ) VALUES ($1, $2, 'assistant', $3, 'none', $4, $5, $6)`,
        [
          assistantMsgId,
          chat.id,
          result.fullText || '...',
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
        assistantMessage: {
          id: assistantMsgId,
          chat_id: chat.id,
          role: 'assistant',
          content: result.fullText || '...',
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
      const message = err instanceof Error ? err.message : 'LM Studio request failed.';
      writeSseEvent(res, 'error', {
        error: `${message} Check LM Studio server URL (${settings.lm_studio_url}) in Admin Panel.`,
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
    const now = new Date().toISOString();
    const userMsgId = randomUUID();
    const userText = `/imagine ${parsed.data.prompt}`;

    await db.execute(
      `INSERT INTO messages (id, chat_id, role, content, image_prompt, guardrail_triggered, created_at)
       VALUES ($1, $2, 'user', $3, $4, 'none', $5)`,
      [userMsgId, chat.id, userText, parsed.data.prompt, now]
    );

    const decision = evaluateGuardrail({
      text: parsed.data.prompt,
      mode: chat.mode,
      userGender: user.gender,
      persona,
    });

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

    const settings = await getAiSettings(db);

    try {
      const imgResult = await generateDrawThingsImage({
        settings,
        prompt: parsed.data.prompt,
        mode: chat.mode,
        negativePrompt: parsed.data.negative_prompt,
      });

      const assistantMsgId = randomUUID();
      const replyTime = new Date().toISOString();
      const caption = `Here is what I pictured for "${parsed.data.prompt}":`;

      await db.execute(
        `INSERT INTO messages (
          id, chat_id, role, content, image_data_url, image_prompt, guardrail_triggered, created_at
        ) VALUES ($1, $2, 'assistant', $3, $4, $5, 'none', $6)`,
        [assistantMsgId, chat.id, caption, imgResult.imageDataUrl, imgResult.prompt, replyTime]
      );

      await db.execute('UPDATE chats SET updated_at = $1 WHERE id = $2', [replyTime, chat.id]);

      await recordImageUsage(db, {
        userId: user.id,
        chatId: chat.id,
        model: imgResult.model,
      });

      res.json({
        blocked: false,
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
          content: caption,
          image_data_url: imgResult.imageDataUrl,
          image_prompt: imgResult.prompt,
          guardrail_triggered: 'none',
          created_at: replyTime,
        },
        creditsUsed: user.image_credits_used + 1,
        creditsQuota: user.image_credits_quota,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Draw Things generation failed.';
      res.status(502).json({
        error: `${message} Check Draw Things HTTP server (${settings.draw_things_url}) in Admin Panel.`,
      });
    }
  });

  return router;
}
