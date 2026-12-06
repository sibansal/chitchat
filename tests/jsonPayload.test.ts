import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildOlderTurnsRecap } from '../server/services/memory.js';
import { streamChatCompletion } from '../server/services/lmstudio.js';
import type { AiApiConfig } from '../server/types.js';
import { buildApiHeaders } from '../server/utils/httpConfig.js';
import {
  formatImageReplyOneLiner,
  sanitizeJsonValue,
  sanitizeUtf16,
  truncateSafe,
} from '../server/utils/text.js';

const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('UTF-16 safe JSON payload and header builders', () => {
  it('truncates text with emojis across boundary without leaving lone surrogates', () => {
    const withEmoji = `${'a'.repeat(119)}😊 trailing`;
    const cut = truncateSafe(withEmoji, 120);
    expect(cut).toBe('a'.repeat(119));
    expect(LONE_SURROGATE_RE.test(cut)).toBe(false);

    const keepsWholeEmoji = truncateSafe(`${'a'.repeat(118)}😊 trailing`, 120);
    expect(keepsWholeEmoji).toBe(`${'a'.repeat(118)}😊`);
    expect(LONE_SURROGATE_RE.test(keepsWholeEmoji)).toBe(false);
  });

  it('keeps buildOlderTurnsRecap valid UTF-16 when emojis land at char 120', () => {
    const recap = buildOlderTurnsRecap([
      { role: 'assistant', content: `${'x'.repeat(119)}😳 more words here` },
      { role: 'user', content: 'Hello there 😊' },
    ]);
    expect(LONE_SURROGATE_RE.test(recap)).toBe(false);
    expect(JSON.stringify({ recap })).not.toMatch(/\\ud[89a-f]/i);
  });

  it('sanitizes nested objects cleanly', () => {
    const dirty = {
      msg: `hi \uD83D there \uDE0A ok 😊`,
      nested: [{ note: sanitizeUtf16(`abc\uD800`) }],
    };
    const cleaned = sanitizeJsonValue(dirty);
    expect(cleaned.msg).toBe('hi  there  ok 😊');
    expect(cleaned.nested[0]?.note).toBe('abc');
  });

  it('deduplicates Content-Type and Authorization headers case-insensitively', () => {
    const headers = buildApiHeaders(
      'secret-key',
      JSON.stringify({ 'content-type': 'application/json; charset=utf-8', 'X-Custom': '1' })
    );
    expect(Object.keys(headers).filter((k) => k.toLowerCase() === 'content-type')).toEqual([
      'content-type',
    ]);
    expect(headers['content-type']).toBe('application/json; charset=utf-8');
    expect(headers.Authorization).toBe('Bearer secret-key');
    expect(headers['X-Custom']).toBe('1');
  });

  it('sanitizes outbound chat completion JSON payloads before calling fetch', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'free-ai',
          choices: [{ message: { content: 'Hello back!' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const apiConfig: AiApiConfig = {
      id: 'cfg-1',
      kind: 'chat',
      name: 'FreeAPILLM',
      provider_type: 'generic_chat',
      base_url: 'https://api.freeapillm.com',
      endpoint_path: '/v1/chat/completions',
      model: 'free-ai',
      api_key: '',
      temperature: 0.8,
      max_tokens: 400,
      width: 512,
      height: 512,
      steps: 20,
      cfg_scale: 7,
      negative_prompt: '',
      negative_prompt_safe: '',
      negative_prompt_private: '',
      prompt_append_safe: '',
      prompt_append_private: '',
      include_persona: 1,
      keep_face_same: 1,
      use_phi_beauty_ratio: 1,
      custom_params_json: '{}',
      custom_headers_json: '{}',
      is_active: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const result = await streamChatCompletion({
      apiConfig,
      messages: [
        { role: 'system', content: `Prompt ${'y'.repeat(119)}\uD83D` },
        { role: 'user', content: 'Hey 😊' },
      ],
      onToken: () => {},
    });

    expect(result.fullText).toBe('Hello back!');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sentBody = String(init.body ?? '');
    expect(sentBody).not.toMatch(/\\ud[89a-f]/i);
    expect(() => JSON.parse(sentBody)).not.toThrow();
  });

  it('formats image captions as single-liners without repeating the image prompt', () => {
    expect(
      formatImageReplyOneLiner(
        'Prompt: cafe window in rain\nJust took this quick shot!\nWant to see another angle?',
        'cafe window in rain'
      )
    ).toBe('Just took this quick shot!');

    expect(formatImageReplyOneLiner('cafe window in rain', 'cafe window in rain')).toBe('');
    expect(formatImageReplyOneLiner('Here you go!', 'anything')).toBe('');
  });
});
