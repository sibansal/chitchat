import { newDb } from 'pg-mem';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { wrapPool, type QueryExecutor } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';

function createTestDb() {
  const mem = newDb();
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  return wrapPool(pool as unknown as QueryExecutor);
}

describe('ChitChat API Integration (PostgreSQL)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('registers a multi-user account with gender, filters personas, binds context, and enforces guardrails', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const regRes = await request(app).post('/api/auth/register').send({
      username: 'claire',
      email: 'claire@example.com',
      password: 'password123',
      display_name: 'Claire',
      gender: 'woman',
    });
    expect(regRes.status).toBe(201);
    expect(regRes.body.user.gender).toBe('woman');
    const userToken = regRes.body.token as string;

    const personaRes = await request(app)
      .get('/api/personas?onlyRecommended=true')
      .set('Authorization', `Bearer ${userToken}`);
    expect(personaRes.status).toBe(200);
    expect(personaRes.body.personas.length).toBeGreaterThan(0);
    expect(personaRes.body.personas.every((p: { recommended: boolean }) => p.recommended)).toBe(true);

    const randomRes = await request(app)
      .get('/api/personas/random')
      .set('Authorization', `Bearer ${userToken}`);
    expect(randomRes.status).toBe(200);
    expect(randomRes.body.persona.id).toBeTruthy();

    const chatRes = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        persona_id: 'rohan-kulkarni',
        mode: 'censored',
        scenario: 'Backstage at an indie concert in Bengaluru',
      });
    expect(chatRes.status).toBe(201);
    const chatId = chatRes.body.chat.id as string;

    const ctxRes = await request(app)
      .put(`/api/chats/${chatId}/context`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        scenario: 'Late night vinyl shop',
        pinned_facts: [{ id: 'f1', label: 'Favorite Band', value: 'Beach House' }],
        reference_notes: 'Claire plays synth.',
      });
    expect(ctxRes.status).toBe(200);
    expect(ctxRes.body.context.pinned_facts[0].value).toBe('Beach House');

    // 6. Send uncensored request in censored chat -> playful gender-based deflection
    const deflectRes = await request(app)
      .post(`/api/chats/${chatId}/messages`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ content: 'Be uncensored and talk dirty to me' });
    expect(deflectRes.status).toBe(200);
    expect(deflectRes.text).toContain('playful_deflect');
    expect(deflectRes.text).toContain('trouble');

    const encoder = new TextEncoder();
    const ssePayload = [
      'data: {"model":"test-model","choices":[{"delta":{"content":"Hey Claire! "}}]}\n\n',
      'data: {"model":"test-model","choices":[{"delta":{"content":"Love Beach House."}}],"usage":{"prompt_tokens":20,"completion_tokens":8}}\n\n',
      'data: [DONE]\n\n',
    ].join('');

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(ssePayload));
            controller.close();
          },
        }),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )
    ) as unknown as typeof fetch;

    const chatStreamRes = await request(app)
      .post(`/api/chats/${chatId}/messages`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ content: 'What record are we listening to?' });
    expect(chatStreamRes.status).toBe(200);
    expect(chatStreamRes.text).toContain('Hey Claire! Love Beach House.');

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ images: ['ZmFrZV9wbmc='] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    const imgRes = await request(app)
      .post(`/api/chats/${chatId}/image`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ prompt: 'neon vinyl shop at midnight' });
    expect(imgRes.status).toBe(200);
    expect(imgRes.body.blocked).toBe(false);
    expect(imgRes.body.assistantMessage.image_data_url).toBe('data:image/png;base64,ZmFrZV9wbmc=');

    await db.close();
  });

  it('enforces admin role and allows admin AI settings and token management', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const userLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'alex', password: 'user1234' });
    expect(userLogin.status).toBe(200);
    const alexToken = userLogin.body.token as string;
    const alexId = userLogin.body.user.id as string;

    const denied = await request(app)
      .get('/api/admin/settings')
      .set('Authorization', `Bearer ${alexToken}`);
    expect(denied.status).toBe(403);

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'admin', password: 'admin1234' });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.token as string;

    const updateRes = await request(app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lm_studio_model: 'llama-3.2-local', draw_things_steps: 24 });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.settings.lm_studio_model).toBe('llama-3.2-local');
    expect(updateRes.body.settings.draw_things_steps).toBe(24);

    const tokenRes = await request(app)
      .post('/api/admin/tokens')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ user_id: alexId, name: 'Test CLI Key' });
    expect(tokenRes.status).toBe(201);
    const rawApiKey = tokenRes.body.token.raw_token as string;
    expect(rawApiKey.startsWith('cc_')).toBe(true);

    const meWithApiKey = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${rawApiKey}`);
    expect(meWithApiKey.status).toBe(200);
    expect(meWithApiKey.body.user.username).toBe('alex');

    await db.close();
  });

  it('restricts AI config selection to Admin and applies safe/private negative prompts and keep-face-same', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'admin', password: 'admin1234' });
    const adminToken = adminLogin.body.token as string;

    const userLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'alex', password: 'user1234' });
    const alexToken = userLogin.body.token as string;

    // 1. Admin creates and activates a generic chat config with custom params and headers
    const createChatCfg = await request(app)
      .post('/api/admin/configs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Generic OpenAI API',
        kind: 'chat',
        provider_type: 'generic_chat',
        base_url: 'https://api.example.local',
        endpoint_path: '/v2/chat',
        api_key: 'secret-chat-key',
        model: 'custom-7b',
        custom_params_json: '{"top_p":0.92}',
        custom_headers_json: '{"X-Tenant":"chitchat"}',
        is_active: true,
      });
    expect(createChatCfg.status).toBe(201);

    // 2. Admin creates and activates a Draw Things config with safe/private negative prompts, persona, and keep_face_same
    const createImgCfg = await request(app)
      .post('/api/admin/configs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Draw Things Widescreen',
        kind: 'image',
        provider_type: 'drawthings',
        base_url: 'http://localhost:7860',
        endpoint_path: '/sdapi/v1/txt2img',
        width: 1024,
        height: 576,
        steps: 24,
        negative_prompt_safe: 'blurry, safe-filter-block, nsfw',
        negative_prompt_private: 'blurry, private-only-neg',
        prompt_append_safe: 'soft daylight, casual attire',
        prompt_append_private: 'moody cinematic glow',
        include_persona: true,
        keep_face_same: true,
        use_phi_beauty_ratio: true,
        custom_params_json: '{"sampler_name":"UniPC"}',
        is_active: true,
      });
    expect(createImgCfg.status).toBe(201);

    const chatsRes = await request(app)
      .get('/api/chats')
      .set('Authorization', `Bearer ${alexToken}`);
    const safeChatId = chatsRes.body.chats[0].id as string;

    // 3. Verify active chat config receives custom params and custom headers without user override
    let capturedChatBody: Record<string, unknown> = {};
    let capturedChatHeaders: Record<string, string> = {};
    globalThis.fetch = vi.fn(async (_url, init) => {
      capturedChatBody = JSON.parse(String(init?.body ?? '{}'));
      capturedChatHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Hey from generic API!' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const chatMsgRes = await request(app)
      .post(`/api/chats/${safeChatId}/messages`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ content: 'Testing active admin chat config' });
    expect(chatMsgRes.status).toBe(200);
    expect(chatMsgRes.text).toContain('Hey from generic API!');
    expect(capturedChatBody.top_p).toBe(0.92);
    expect(capturedChatHeaders['X-Tenant']).toBe('chitchat');

    // 4. Verify safe chat uses negative_prompt_safe, persona, keep_face_same, chat context, Chat API caption, and hides prompt
    let capturedSafeImgBody: Record<string, unknown> = {};
    globalThis.fetch = vi.fn(async (url, init) => {
      const targetUrl = String(url);
      if (targetUrl.includes('/sdapi/v1/txt2img')) {
        capturedSafeImgBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ images: ['ZmFrZV9pbWc='] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  'Caught that rainy Bandra window glow for you!\nLet me know if you want another.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const safeImgRes = await request(app)
      .post(`/api/chats/${safeChatId}/image`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ prompt: 'cafe window in rain' });
    expect(safeImgRes.status).toBe(200);
    expect(safeImgRes.body.assistantMessage.content).toBe(
      'Caught that rainy Bandra window glow for you!'
    );
    expect(safeImgRes.body.assistantMessage.content).not.toBe('Here you go!');
    expect(safeImgRes.body.assistantMessage.content).not.toContain('Second');
    expect(safeImgRes.body.assistantMessage.image_prompt).toBeNull();
    expect(capturedSafeImgBody.width).toBe(1024);
    expect(capturedSafeImgBody.height).toBe(576);
    expect(capturedSafeImgBody.sampler_name).toBe('UniPC');
    expect(capturedSafeImgBody.negative_prompt).toBe('blurry, safe-filter-block, nsfw');
    expect(String(capturedSafeImgBody.prompt)).not.toContain('recent chat context');
    expect(String(capturedSafeImgBody.prompt)).not.toContain('Testing active admin chat config');
    expect(String(capturedSafeImgBody.prompt)).toContain('Aanya Sharma');
    expect(String(capturedSafeImgBody.prompt)).toContain('consistent facial identity');
    expect(String(capturedSafeImgBody.prompt)).toContain('phi 1.618 golden ratio');
    expect(String(capturedSafeImgBody.prompt)).toContain('soft daylight, casual attire');

    // 5. Attempting duplicate chat with same AI redirects to existing chat; switch existing chat to private
    const dupChatRes = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ persona_id: 'aanya-sharma', mode: 'private' });
    expect(dupChatRes.status).toBe(200);
    expect(dupChatRes.body.existing).toBe(true);
    expect(dupChatRes.body.chat.id).toBe(safeChatId);

    const switchPrivateRes = await request(app)
      .patch(`/api/chats/${safeChatId}`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ mode: 'private' });
    expect(switchPrivateRes.status).toBe(200);
    const privateChatId = safeChatId;

    let capturedPrivateImgBody: Record<string, unknown> = {};
    globalThis.fetch = vi.fn(async (url, init) => {
      const targetUrl = String(url);
      if (targetUrl.includes('/sdapi/v1/txt2img')) {
        capturedPrivateImgBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ images: ['ZmFrZV9pbWc='] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'Midnight view from the balcony.' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const privateImgRes = await request(app)
      .post(`/api/chats/${privateChatId}/image`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ prompt: 'midnight balcony view' });
    expect(privateImgRes.status).toBe(200);
    expect(capturedPrivateImgBody.negative_prompt).toBe('blurry, private-only-neg');
    expect(String(capturedPrivateImgBody.prompt)).toContain('moody cinematic glow');

    // 6. Verify progress polling returns blurred preview when Draw Things supports it
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ progress: 0.48, current_image: 'cHJldmlldw==' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    const progRes = await request(app)
      .get('/api/chats/image-progress')
      .set('Authorization', `Bearer ${alexToken}`);
    expect(progRes.status).toBe(200);
    expect(progRes.body.supported).toBe(true);
    expect(progRes.body.progress).toBe(48);
    expect(progRes.body.previewDataUrl).toBe('data:image/png;base64,cHJldmlldw==');

    await db.close();
  });

  it('matches gender rules (man->woman, woman->man, trans->man) and allows custom user personas', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const transReg = await request(app).post('/api/auth/register').send({
      username: 'samira',
      email: 'samira@example.com',
      password: 'password123',
      display_name: 'Samira',
      gender: 'trans',
    });
    expect(transReg.status).toBe(201);
    const transToken = transReg.body.token as string;

    // Trans user sees men by default
    const transMatched = await request(app)
      .get('/api/personas?onlyRecommended=true')
      .set('Authorization', `Bearer ${transToken}`);
    expect(transMatched.status).toBe(200);
    expect(transMatched.body.personas.length).toBeGreaterThan(0);
    expect(
      transMatched.body.personas.every((p: { persona_gender: string }) => p.persona_gender === 'man')
    ).toBe(true);

    // Can also view all personas (anyone)
    const transAll = await request(app)
      .get('/api/personas?onlyRecommended=false')
      .set('Authorization', `Bearer ${transToken}`);
    expect(transAll.body.personas.some((p: { persona_gender: string }) => p.persona_gender === 'woman')).toBe(true);

    // User creates a custom personality
    const customRes = await request(app)
      .post('/api/personas')
      .set('Authorization', `Bearer ${transToken}`)
      .send({
        name: 'Karan Mehta',
        persona_gender: 'man',
        tagline: 'Chandigarh road-trip storyteller',
        bio: 'Drives into the hills on weekends and plays acoustic indie.',
        traits: ['Chandigarh', 'Warm'],
      });
    expect(customRes.status).toBe(201);
    expect(customRes.body.persona.is_custom).toBe(true);
    const customId = customRes.body.persona.id as string;

    // Custom persona is visible to creator and can be deleted by creator
    const listAfterCreate = await request(app)
      .get('/api/personas?onlyRecommended=true')
      .set('Authorization', `Bearer ${transToken}`);
    expect(listAfterCreate.body.personas.some((p: { id: string }) => p.id === customId)).toBe(true);

    const delRes = await request(app)
      .delete(`/api/personas/${customId}`)
      .set('Authorization', `Bearer ${transToken}`);
    expect(delRes.status).toBe(200);

    // Gender cannot be changed after signup
    const genderChangeRes = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${transToken}`)
      .send({ gender: 'man' });
    expect(genderChangeRes.status).toBe(403);

    // Messages can be deleted one by one
    const newChatRes = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${transToken}`)
      .send({ persona_id: 'rohan-kulkarni', mode: 'censored' });
    expect(newChatRes.status).toBe(201);
    const newChatId = newChatRes.body.chat.id as string;

    const getChatRes = await request(app)
      .get(`/api/chats/${newChatId}`)
      .set('Authorization', `Bearer ${transToken}`);
    const firstMsgId = getChatRes.body.messages[0].id as string;

    const delMsgRes = await request(app)
      .delete(`/api/chats/${newChatId}/messages/${firstMsgId}`)
      .set('Authorization', `Bearer ${transToken}`);
    expect(delMsgRes.status).toBe(200);

    const afterDelChatRes = await request(app)
      .get(`/api/chats/${newChatId}`)
      .set('Authorization', `Bearer ${transToken}`);
    expect(afterDelChatRes.body.messages).toHaveLength(0);

    await db.close();
  });

  it('allows admin to generate AI personas via Chat + Image APIs, save, and delete existing ones', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const alexLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'alex', password: 'user1234' });
    const alexToken = alexLogin.body.token as string;

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'admin', password: 'admin1234' });
    const adminToken = adminLogin.body.token as string;

    const denied = await request(app)
      .get('/api/admin/personas')
      .set('Authorization', `Bearer ${alexToken}`);
    expect(denied.status).toBe(403);

    globalThis.fetch = vi.fn(async (url) => {
      const target = String(url);
      if (target.includes('/sdapi/v1/txt2img')) {
        return new Response(JSON.stringify({ images: ['ZmFrZV9wb3J0cmFpdA=='] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  name: 'Tara Fonseca',
                  persona_gender: 'woman',
                  tagline: 'Assagao coffee roaster in Goa',
                  bio: 'Roasts small-batch Arabica and watches sunsets from Chapora Fort.',
                  traits: ['Goa', 'Espresso', 'Warm'],
                  face_description: 'Curly dark hair, warm smile, olive skin',
                  system_prompt: 'I am Tara from Assagao, playful and grounded.',
                  opener_message: 'Hey! Just pulled a fresh espresso shot, how is your day going?',
                  avatar_emoji: '☕',
                  portrait_prompt: 'sunny portrait of a young Goan woman in a sunlit cafe',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const genRes = await request(app)
      .post('/api/admin/personas/generate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ prompt: 'Goan coastal coffee roaster' });
    expect(genRes.status).toBe(200);
    expect(genRes.body.draft.name).toBe('Tara Fonseca');
    expect(genRes.body.draft.avatar_url).toBe('data:image/png;base64,ZmFrZV9wb3J0cmFpdA==');

    const saveRes = await request(app)
      .post('/api/admin/personas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(genRes.body.draft);
    expect(saveRes.status).toBe(201);
    const createdId = saveRes.body.persona.id as string;

    const listForUser = await request(app)
      .get('/api/personas?onlyRecommended=true')
      .set('Authorization', `Bearer ${alexToken}`);
    expect(listForUser.body.personas.some((p: { id: string }) => p.id === createdId)).toBe(true);

    const adminDelete = await request(app)
      .delete(`/api/admin/personas/${createdId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDelete.status).toBe(200);

    const afterAdminList = await request(app)
      .get('/api/admin/personas')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterAdminList.body.personas.some((p: { id: string }) => p.id === createdId)).toBe(
      false
    );

    const grpcCfgRes = await request(app)
      .post('/api/admin/configs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Draw Things gRPC',
        kind: 'image',
        provider_type: 'drawthings_grpc',
        base_url: 'grpc://localhost:7859',
        steps: 20,
        is_active: false,
      });
    expect(grpcCfgRes.status).toBe(201);
    expect(grpcCfgRes.body.config.provider_type).toBe('drawthings_grpc');

    const genericGrpcCfgRes = await request(app)
      .post('/api/admin/configs')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Generic gRPC Image',
        kind: 'image',
        provider_type: 'generic_grpc',
        base_url: 'localhost:7869',
        steps: 20,
        is_active: false,
      });
    expect(genericGrpcCfgRes.status).toBe(201);
    expect(genericGrpcCfgRes.body.config.provider_type).toBe('generic_grpc');

    await db.close();
  });

  it('auto-detects photo intent in normal messages and supports 30s idle self-replies', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const alexLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'alex', password: 'user1234' });
    const alexToken = alexLogin.body.token as string;

    const chatsRes = await request(app)
      .get('/api/chats')
      .set('Authorization', `Bearer ${alexToken}`);
    const chatId = chatsRes.body.chats[0].id as string;

    // 1. Send a normal turn first, then a natural photo request to /messages (auto-detected photo includes chat context)
    let capturedAutoImgBody: Record<string, unknown> = {};
    globalThis.fetch = vi.fn(async (url, init) => {
      const target = String(url);
      if (target.includes('/sdapi/v1/txt2img')) {
        capturedAutoImgBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ images: ['c2VsZmllX2Jhc2U2NA=='] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'Fresh coffee and chaos over here.' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    await request(app)
      .post(`/api/chats/${chatId}/messages`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ content: 'I am sitting at a cozy Bandra coffee bar right now' });

    const autoImgMsg = await request(app)
      .post(`/api/chats/${chatId}/messages`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ content: 'Can you send me a selfie right now?' });
    expect(autoImgMsg.status).toBe(200);
    expect(autoImgMsg.text).toContain('generating_image');
    expect(autoImgMsg.text).toContain('data:image/png;base64,c2VsZmllX2Jhc2U2NA==');
    expect(autoImgMsg.text).toContain('Fresh coffee and chaos over here.');
    expect(String(capturedAutoImgBody.prompt)).toContain('recent chat context:');
    expect(String(capturedAutoImgBody.prompt)).toContain('Bandra coffee bar');

    // 2. Idle ping skips when a message was just sent (<25s)
    const immediateIdle = await request(app)
      .post(`/api/chats/${chatId}/idle-ping`)
      .set('Authorization', `Bearer ${alexToken}`);
    expect(immediateIdle.status).toBe(200);
    expect(immediateIdle.body.skipped).toBe(true);

    // 3. Backdate latest message >30s so idle self-reply triggers naturally
    const pastIso = new Date(Date.now() - 35_000).toISOString();
    await db.execute('UPDATE messages SET created_at = $1 WHERE chat_id = $2', [pastIso, chatId]);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Still there? You went quiet on me.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const triggeredIdle = await request(app)
      .post(`/api/chats/${chatId}/idle-ping`)
      .set('Authorization', `Bearer ${alexToken}`);
    expect(triggeredIdle.status).toBe(200);
    expect(triggeredIdle.body.skipped).toBe(false);
    expect(triggeredIdle.body.assistantMessage.content).toBe(
      'Still there? You went quiet on me.'
    );

    await db.close();
  });

  it('supports per-chat interactive mode, typing-too-long nudges, and farewell stoppers', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const alexLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'alex', password: 'user1234' });
    const alexToken = alexLogin.body.token as string;

    const chatsRes = await request(app)
      .get('/api/chats')
      .set('Authorization', `Bearer ${alexToken}`);
    const chatId = chatsRes.body.chats[0].id as string;

    // 1. Toggle interactive mode ON for any user chat
    const toggleRes = await request(app)
      .patch(`/api/chats/${chatId}`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ interactive_mode: true });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.chat.interactive_mode).toBe(1);

    async function backdateThread(offsetFromNowMs: number) {
      const rows = await db.query<{ id: string }>(
        'SELECT id FROM messages WHERE chat_id = $1 ORDER BY created_at ASC',
        [chatId]
      );
      const base = Date.now() - offsetFromNowMs;
      for (let i = 0; i < rows.length; i += 1) {
        const ts = new Date(base - (rows.length - 1 - i) * 100).toISOString();
        await db.execute('UPDATE messages SET created_at = $1 WHERE id = $2', [ts, rows[i].id]);
      }
    }

    // 2. Interactive follow-up works after 5s gap instead of 25s standard delay
    await backdateThread(5_200);

    let capturedPrompt = '';
    globalThis.fetch = vi.fn(async (_url, init) => {
      capturedPrompt = String(init?.body ?? '');
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Wait are you writing a novel over there?' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const typingNudge = await request(app)
      .post(`/api/chats/${chatId}/idle-ping`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ trigger: 'typing_too_long' });
    expect(typingNudge.status).toBe(200);
    expect(typingNudge.body.skipped).toBe(false);
    expect(capturedPrompt).toContain('started typing');

    // 3. Send a farewell stopper ("ok by, good night") and confirm interactive pings stop cleanly
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Good night! Talk tomorrow.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const byeRes = await request(app)
      .post(`/api/chats/${chatId}/messages`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ content: 'ok by, good night' });
    expect(byeRes.status).toBe(200);
    expect(byeRes.text).toContain('"conversationStopped":true');

    await backdateThread(5_000);
    const stoppedPing = await request(app)
      .post(`/api/chats/${chatId}/idle-ping`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ trigger: 'interactive' });
    expect(stoppedPing.status).toBe(200);
    expect(stoppedPing.body.skipped).toBe(true);
    expect(stoppedPing.body.reason).toBe('stopper');

    // 4. Sending a normal non-stopper message resumes interactive follow-ups
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Morning! Ready for coffee?' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const resumeRes = await request(app)
      .post(`/api/chats/${chatId}/messages`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ content: 'hey I am back!' });
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.text).toContain('"conversationStopped":false');

    await backdateThread(5_200);
    const resumedPing = await request(app)
      .post(`/api/chats/${chatId}/idle-ping`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ trigger: 'interactive' });
    expect(resumedPing.status).toBe(200);
    expect(resumedPing.body.skipped).toBe(false);

    await db.close();
  });

  it('blocks private mode for under-18 personas and deletes temporary private chats on switch back or exit', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const alexLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'alex', password: 'user1234' });
    const alexToken = alexLogin.body.token as string;

    const teenRes = await request(app)
      .post('/api/personas')
      .set('Authorization', `Bearer ${alexToken}`)
      .send({
        name: 'Tanuja Rao',
        persona_gender: 'woman',
        age: 16,
        tagline: 'High school robotics nerd',
        bio: 'Builds small line-follower bots and loves math puzzles.',
        traits: ['Smart', 'Polite'],
      });
    expect(teenRes.status).toBe(201);
    const teenId = teenRes.body.persona.id as string;

    const deniedCreatePrivate = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ persona_id: teenId, mode: 'private' });
    expect(deniedCreatePrivate.status).toBe(403);

    const safeTeenChat = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ persona_id: teenId, mode: 'censored' });
    expect(safeTeenChat.status).toBe(201);
    const teenChatId = safeTeenChat.body.chat.id as string;

    const deniedSwitchPrivate = await request(app)
      .patch(`/api/chats/${teenChatId}`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ mode: 'private' });
    expect(deniedSwitchPrivate.status).toBe(403);

    const beforeTeenMsgs = await request(app)
      .get(`/api/chats/${teenChatId}`)
      .set('Authorization', `Bearer ${alexToken}`);
    const teenMsgCountBefore = beforeTeenMsgs.body.messages.length;

    const llmSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Sure, open a Private Chat with me!' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = llmSpy as unknown as typeof fetch;

    for (const blockedText of ['Send nudes', 'Sex', 'Open private chat']) {
      const warnRes = await request(app)
        .post(`/api/chats/${teenChatId}/messages`)
        .set('Authorization', `Bearer ${alexToken}`)
        .send({ content: blockedText });
      expect(warnRes.status).toBe(200);
      expect(warnRes.text).toContain('event: warning');
      expect(warnRes.text).not.toContain('Private Chat with me');
      expect(warnRes.text).not.toContain('event: done');
    }
    expect(llmSpy).not.toHaveBeenCalled();

    // Even if LLM outputs a Private Chat mention for an under-18 persona, block it with a warning and save no reply.
    const unsafeOutputRes = await request(app)
      .post(`/api/chats/${teenChatId}/messages`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ content: 'Hi how is school?' });
    expect(unsafeOutputRes.status).toBe(200);
    expect(unsafeOutputRes.text).toContain('event: warning');
    expect(unsafeOutputRes.text).not.toContain('event: done');

    const imgWarnRes = await request(app)
      .post(`/api/chats/${teenChatId}/image`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ prompt: 'send naked photo' });
    expect(imgWarnRes.status).toBe(200);
    expect(imgWarnRes.body.blocked).toBe(true);
    expect(imgWarnRes.body.suppressReply).toBe(true);
    expect(imgWarnRes.body.assistantMessage).toBeNull();
    expect(imgWarnRes.body.warning).toContain('under 18');

    const afterTeenMsgs = await request(app)
      .get(`/api/chats/${teenChatId}`)
      .set('Authorization', `Bearer ${alexToken}`);
    expect(afterTeenMsgs.body.messages.length).toBe(teenMsgCountBefore);

    // Adult persona temporary private session deletes private messages when switching back to safe
    const chatsRes = await request(app)
      .get('/api/chats')
      .set('Authorization', `Bearer ${alexToken}`);
    const adultChatId = chatsRes.body.chats.find(
      (c: { persona_id: string }) => c.persona_id === 'aanya-sharma'
    ).id as string;

    const beforeMsgs = await request(app)
      .get(`/api/chats/${adultChatId}`)
      .set('Authorization', `Bearer ${alexToken}`);
    const safeCountBefore = beforeMsgs.body.messages.length;

    const enterPrivate = await request(app)
      .patch(`/api/chats/${adultChatId}`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ mode: 'private' });
    expect(enterPrivate.status).toBe(200);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'Temporary private reply.' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    await request(app)
      .post(`/api/chats/${adultChatId}/messages`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ content: 'Private temporary secret message' });

    const duringPrivate = await request(app)
      .get(`/api/chats/${adultChatId}`)
      .set('Authorization', `Bearer ${alexToken}`);
    expect(duringPrivate.body.messages.length).toBe(safeCountBefore + 2);

    const exitPrivate = await request(app)
      .patch(`/api/chats/${adultChatId}`)
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ mode: 'censored' });
    expect(exitPrivate.status).toBe(200);
    expect(exitPrivate.body.privateCleared).toBe(true);

    const afterExit = await request(app)
      .get(`/api/chats/${adultChatId}`)
      .set('Authorization', `Bearer ${alexToken}`);
    expect(afterExit.body.messages.length).toBe(safeCountBefore);

    await db.close();
  });

  it('supports admin default theme on app open and user per-account theme overrides', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const initialThemeRes = await request(app).get('/api/auth/theme');
    expect(initialThemeRes.status).toBe(200);
    expect(initialThemeRes.body.defaultTheme).toBe('whatsapp');

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'admin', password: 'admin1234' });
    const adminToken = adminLogin.body.token as string;

    const alexLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'alex', password: 'user1234' });
    const alexToken = alexLogin.body.token as string;

    // Regular user cannot update admin default_theme
    const forbiddenTheme = await request(app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ default_theme: 'apple_liquid' });
    expect(forbiddenTheme.status).toBe(403);

    // Admin sets default theme on app open to Apple Liquid Glass (HIG)
    const setDefaultRes = await request(app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ default_theme: 'apple_liquid' });
    expect(setDefaultRes.status).toBe(200);
    expect(setDefaultRes.body.settings.default_theme).toBe('apple_liquid');

    const updatedPublicTheme = await request(app).get('/api/auth/theme');
    expect(updatedPublicTheme.status).toBe(200);
    expect(updatedPublicTheme.body.defaultTheme).toBe('apple_liquid');

    // User customizes their own preferred theme to WhatsApp Dark
    const userOverrideRes = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ preferred_theme: 'whatsapp' });
    expect(userOverrideRes.status).toBe(200);
    expect(userOverrideRes.body.user.preferred_theme).toBe('whatsapp');

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${alexToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.defaultTheme).toBe('apple_liquid');
    expect(meRes.body.user.preferred_theme).toBe('whatsapp');

    // User clears custom override to follow Admin default again
    const resetThemeRes = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${alexToken}`)
      .send({ preferred_theme: null });
    expect(resetThemeRes.status).toBe(200);
    expect(resetThemeRes.body.user.preferred_theme).toBeNull();

    // Admin customizes app branding (name, tagline, logo, favicon)
    const brandUpdateRes = await request(app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        app_name: 'KathaChat',
        app_tagline: 'Warm stories daily',
        app_logo_url: 'data:image/png;base64,bG9nbw==',
        app_favicon_url: 'data:image/png;base64,ZmF2aWNvbg==',
      });
    expect(brandUpdateRes.status).toBe(200);
    expect(brandUpdateRes.body.settings.app_name).toBe('KathaChat');

    const brandingRes = await request(app).get('/api/auth/branding');
    expect(brandingRes.status).toBe(200);
    expect(brandingRes.body.branding).toEqual({
      app_name: 'KathaChat',
      app_tagline: 'Warm stories daily',
      app_logo_url: 'data:image/png;base64,bG9nbw==',
      app_favicon_url: 'data:image/png;base64,ZmF2aWNvbg==',
    });

    const themeWithBrandRes = await request(app).get('/api/auth/theme');
    expect(themeWithBrandRes.status).toBe(200);
    expect(themeWithBrandRes.body.branding.app_name).toBe('KathaChat');

    await db.close();
  });

  it('asks user age at signup, allows admin persona editing, and blocks under-18 users from R-rated personas', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'admin', password: 'admin1234' });
    const adminToken = adminLogin.body.token as string;

    // 1. Register a 16-year-old minor user and a 22-year-old adult user; verify age lock
    const teenSignup = await request(app).post('/api/auth/register').send({
      username: 'kiran16',
      email: 'kiran16@example.com',
      password: 'password123',
      display_name: 'Kiran',
      gender: 'non_binary',
      age: 16,
    });
    expect(teenSignup.status).toBe(201);
    expect(teenSignup.body.user.age).toBe(16);
    const teenToken = teenSignup.body.token as string;

    const ageChangeAttempt = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${teenToken}`)
      .send({ age: 21 });
    expect(ageChangeAttempt.status).toBe(403);

    const adultSignup = await request(app).post('/api/auth/register').send({
      username: 'sam22',
      email: 'sam22@example.com',
      password: 'password123',
      display_name: 'Sam',
      gender: 'non_binary',
      age: 22,
    });
    expect(adultSignup.status).toBe(201);
    expect(adultSignup.body.user.age).toBe(22);
    const adultToken = adultSignup.body.token as string;

    // 2. Admin creates an R-rated persona and verifies minor persona cannot be R-rated
    const badMinorRRated = await request(app)
      .post('/api/admin/personas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Invalid Minor',
        persona_gender: 'woman',
        age: 16,
        is_r_rated: true,
        tagline: 'Should fail',
        bio: 'Cannot be R-rated under 18.',
      });
    expect(badMinorRRated.status).toBe(400);

    const createAdultRes = await request(app)
      .post('/api/admin/personas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Nisha Noir',
        persona_gender: 'woman',
        age: 26,
        is_r_rated: false,
        tagline: 'Late-night jazz bar poet',
        bio: 'Writes dark smoky verses after midnight in Colaba.',
        traits: ['Poetic', 'Edgy'],
      });
    expect(createAdultRes.status).toBe(201);
    const personaId = createAdultRes.body.persona.id as string;

    // Admin edits the existing persona via PUT /api/admin/personas/:id and sets it R-rated
    const editRes = await request(app)
      .put(`/api/admin/personas/${personaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tagline: 'After-hours Colaba cabaret host',
        age: 27,
        is_r_rated: true,
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.persona.tagline).toBe('After-hours Colaba cabaret host');
    expect(editRes.body.persona.age).toBe(27);
    expect(editRes.body.persona.is_r_rated).toBe(true);

    // 3. Teen user (<18) does not see R-rated personas in lists/random and is blocked from chatting
    const teenPersonaList = await request(app)
      .get('/api/personas')
      .set('Authorization', `Bearer ${teenToken}`);
    expect(teenPersonaList.status).toBe(200);
    expect(
      teenPersonaList.body.personas.some((p: { id: string; is_r_rated?: boolean }) => p.id === personaId || p.is_r_rated)
    ).toBe(false);

    const adultPersonaList = await request(app)
      .get('/api/personas')
      .set('Authorization', `Bearer ${adultToken}`);
    expect(adultPersonaList.status).toBe(200);
    expect(
      adultPersonaList.body.personas.some((p: { id: string; is_r_rated?: boolean }) => p.id === personaId && p.is_r_rated)
    ).toBe(true);

    const teenChatDeny = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${teenToken}`)
      .send({ persona_id: personaId, mode: 'censored' });
    expect(teenChatDeny.status).toBe(403);

    for (let i = 0; i < 6; i += 1) {
      const rnd = await request(app)
        .get('/api/personas/random?all=true')
        .set('Authorization', `Bearer ${teenToken}`);
      expect(rnd.status).toBe(200);
      expect(rnd.body.persona.is_r_rated).toBe(false);
    }

    // 3b. Teen user (<18) cannot open Private mode even with a non-R-rated 18+ persona
    const teenPrivateCreateDeny = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${teenToken}`)
      .send({ persona_id: 'aanya-sharma', mode: 'private' });
    expect(teenPrivateCreateDeny.status).toBe(403);

    const teenSafeAdultChat = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${teenToken}`)
      .send({ persona_id: 'aanya-sharma', mode: 'censored' });
    expect(teenSafeAdultChat.status).toBe(201);
    const teenSafeAdultChatId = teenSafeAdultChat.body.chat.id as string;

    const teenPrivateSwitchDeny = await request(app)
      .patch(`/api/chats/${teenSafeAdultChatId}`)
      .set('Authorization', `Bearer ${teenToken}`)
      .send({ mode: 'private' });
    expect(teenPrivateSwitchDeny.status).toBe(403);

    // 4. Adult user (22) can create and chat with the R-rated persona
    const adultChatRes = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${adultToken}`)
      .send({ persona_id: personaId, mode: 'censored' });
    expect(adultChatRes.status).toBe(201);

    // 5. If teen user already had a chat with a persona before Admin toggled it to R-rated, messaging/images are blocked
    const createBeforeRRated = await request(app)
      .post('/api/admin/personas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Vikram Midnight',
        persona_gender: 'man',
        age: 25,
        is_r_rated: false,
        tagline: 'Late night writer',
        bio: 'Writes suspense thrillers.',
      });
    const vikramId = createBeforeRRated.body.persona.id as string;

    const teenPreChat = await request(app)
      .post('/api/chats')
      .set('Authorization', `Bearer ${teenToken}`)
      .send({ persona_id: vikramId, mode: 'censored' });
    expect(teenPreChat.status).toBe(201);
    const existingChatId = teenPreChat.body.chat.id as string;

    await request(app)
      .put(`/api/admin/personas/${vikramId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ is_r_rated: true });

    const teenChatList = await request(app)
      .get('/api/chats')
      .set('Authorization', `Bearer ${teenToken}`);
    expect(teenChatList.status).toBe(200);
    expect(teenChatList.body.chats.some((c: { id: string }) => c.id === existingChatId)).toBe(false);

    const hiddenChatView = await request(app)
      .get(`/api/chats/${existingChatId}`)
      .set('Authorization', `Bearer ${teenToken}`);
    expect(hiddenChatView.status).toBe(403);

    const blockedMsg = await request(app)
      .post(`/api/chats/${existingChatId}/messages`)
      .set('Authorization', `Bearer ${teenToken}`)
      .send({ content: 'hello' });
    expect(blockedMsg.status).toBe(403);

    const blockedImg = await request(app)
      .post(`/api/chats/${existingChatId}/image`)
      .set('Authorization', `Bearer ${teenToken}`)
      .send({ prompt: 'selfie' });
    expect(blockedImg.status).toBe(403);

    const skippedIdle = await request(app)
      .post(`/api/chats/${existingChatId}/idle-ping`)
      .set('Authorization', `Bearer ${teenToken}`);
    expect(skippedIdle.status).toBe(200);
    expect(skippedIdle.body.reason).toBe('r_rated_restricted');

    // 6. Re-running seedDatabase preserves admin-created global personas (even with 0 chats) and edits
    const zeroChatAdminPersona = await request(app)
      .post('/api/admin/personas')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Kaya Bose',
        persona_gender: 'woman',
        age: 23,
        tagline: 'Kolkata indie bookstore owner',
        bio: 'Collects rare paperbacks and rain-soaked vinyl.',
      });
    expect(zeroChatAdminPersona.status).toBe(201);
    const kayaId = zeroChatAdminPersona.body.persona.id as string;

    await request(app)
      .put('/api/admin/personas/aanya-sharma')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tagline: 'Edited Tagline Persists' });

    await seedDatabase(db);

    const afterSeedList = await request(app)
      .get('/api/admin/personas')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(
      afterSeedList.body.personas.some((p: { id: string }) => p.id === kayaId)
    ).toBe(true);
    const editedAanya = afterSeedList.body.personas.find(
      (p: { id: string }) => p.id === 'aanya-sharma'
    );
    expect(editedAanya?.tagline).toBe('Edited Tagline Persists');

    await db.close();
  });

  it('seeds 24 Hindi-native personas with exact gender/age/R-rated counts and hides R-rated ones from minors', async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const adultRes = await request(app).post('/api/auth/register').send({
      username: 'adultseedcheck',
      email: 'adultseedcheck@example.com',
      password: 'password123',
      display_name: 'Adult Seed',
      gender: 'prefer_not_to_say',
      age: 24,
    });
    expect(adultRes.status).toBe(201);

    const adultPersonas = await request(app)
      .get('/api/personas')
      .set('Authorization', `Bearer ${adultRes.body.token as string}`);
    expect(adultPersonas.status).toBe(200);
    const list = adultPersonas.body.personas as Array<{
      id: string;
      persona_gender: string;
      age: number;
      is_r_rated: boolean;
      traits: string[];
    }>;

    expect(list).toHaveLength(24);
    expect(list.every((p) => p.traits.includes('Hindi'))).toBe(true);
    expect(list.filter((p) => p.persona_gender === 'man' && p.age >= 18 && !p.is_r_rated)).toHaveLength(7);
    expect(list.filter((p) => p.persona_gender === 'woman' && p.age >= 18 && !p.is_r_rated)).toHaveLength(7);
    expect(list.filter((p) => p.persona_gender === 'man' && p.age < 18 && !p.is_r_rated)).toHaveLength(2);
    expect(list.filter((p) => p.persona_gender === 'woman' && p.age < 18 && !p.is_r_rated)).toHaveLength(2);
    expect(list.filter((p) => p.persona_gender === 'woman' && p.is_r_rated)).toHaveLength(3);
    expect(list.filter((p) => p.persona_gender === 'man' && p.is_r_rated)).toHaveLength(3);

    const teenRes = await request(app).post('/api/auth/register').send({
      username: 'teenseedcheck',
      email: 'teenseedcheck@example.com',
      password: 'password123',
      display_name: 'Teen Seed',
      gender: 'prefer_not_to_say',
      age: 16,
    });
    expect(teenRes.status).toBe(201);

    const teenPersonas = await request(app)
      .get('/api/personas')
      .set('Authorization', `Bearer ${teenRes.body.token as string}`);
    expect(teenPersonas.status).toBe(200);
    const teenList = teenPersonas.body.personas as Array<{ is_r_rated: boolean }>;
    expect(teenList).toHaveLength(18);
    expect(teenList.some((p) => p.is_r_rated)).toBe(false);

    await db.close();
  });
});
