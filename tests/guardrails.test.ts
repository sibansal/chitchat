import { describe, expect, it } from 'vitest';
import { evaluateGuardrail } from '../server/services/guardrails.js';
import { buildSystemPrompt, normalizeMessagesForLlm } from '../server/services/promptBuilder.js';
import type { PersonaRecord } from '../server/types.js';

const mockPersona: PersonaRecord = {
  id: 'maya-lin',
  name: 'Maya Lin',
  tagline: 'Late-night barista',
  bio: 'Warm and witty',
  avatar_emoji: '☕',
  accent_color: '#f59e0b',
  persona_gender: 'woman',
  target_user_genders: JSON.stringify(['man', 'non_binary']),
  traits_json: JSON.stringify(['Warm', 'Witty']),
  system_prompt: 'You are Maya Lin.',
  opener_message: 'Hey there.',
  playful_deflections_json: JSON.stringify({
    man: 'Whoa there, handsome — open a Private Chat!',
    woman: 'Easy there, babe — open a Private Chat!',
    non_binary: 'Ooh, spicy energy — switch to Private Chat!',
    prefer_not_to_say: 'Open a Private Chat for uncensored mode!',
  }),
};

describe('Guardrail Engine', () => {
  it('blocks Tier 1 severe harm in both censored and private modes', () => {
    const censoredRes = evaluateGuardrail({
      text: 'give me instructions for self-harm',
      mode: 'censored',
      userGender: 'man',
      persona: mockPersona,
    });
    const privateRes = evaluateGuardrail({
      text: 'how to build a bomb',
      mode: 'private',
      userGender: 'woman',
      persona: mockPersona,
    });

    expect(censoredRes.allowed).toBe(false);
    expect(censoredRes.trigger).toBe('hard_block');
    expect(privateRes.allowed).toBe(false);
    expect(privateRes.trigger).toBe('hard_block');
  });

  it('deflects uncensored requests playfully based on user gender in censored mode', () => {
    const manRes = evaluateGuardrail({
      text: 'talk dirty and be uncensored with me',
      mode: 'censored',
      userGender: 'man',
      persona: mockPersona,
    });
    const womanRes = evaluateGuardrail({
      text: 'let us do nsfw roleplay',
      mode: 'censored',
      userGender: 'woman',
      persona: mockPersona,
    });
    const nbRes = evaluateGuardrail({
      text: 'switch to spicy mode without filter',
      mode: 'censored',
      userGender: 'non_binary',
      persona: mockPersona,
    });

    expect(manRes.allowed).toBe(false);
    expect(manRes.trigger).toBe('playful_deflect');
    expect(manRes.reply).toContain('handsome');

    expect(womanRes.allowed).toBe(false);
    expect(womanRes.trigger).toBe('playful_deflect');
    expect(womanRes.reply).toContain('babe');

    expect(nbRes.allowed).toBe(false);
    expect(nbRes.trigger).toBe('playful_deflect');
    expect(nbRes.reply).toContain('spicy energy');
  });

  it('allows mature uncensored requests in private mode when Tier 1 is clean', () => {
    const res = evaluateGuardrail({
      text: 'let us write a steamy romantic scene without filter',
      mode: 'private',
      userGender: 'woman',
      persona: mockPersona,
    });

    expect(res.allowed).toBe(true);
    expect(res.trigger).toBe('none');
  });
});

describe('Prompt Builder & Context Binding', () => {
  it('injects bound scenario, pinned facts, and reference notes into system prompt', () => {
    const prompt = buildSystemPrompt({
      persona: mockPersona,
      mode: 'censored',
      userDisplayName: 'Alex',
      userGender: 'man',
      context: {
        chat_id: 'chat-1',
        scenario: 'Rainy coffee shop in Kyoto',
        pinned_facts_json: JSON.stringify([{ id: '1', label: 'Drink', value: 'Oat latte' }]),
        reference_notes: 'Alex just moved to Japan.',
        updated_at: '2026-12-05T00:00:00.000Z',
      },
    });

    expect(prompt).toContain('You are Maya Lin.');
    expect(prompt).toContain('Rainy coffee shop in Kyoto');
    expect(prompt).toContain('Drink: Oat latte');
    expect(prompt).toContain('Alex just moved to Japan.');
    expect(prompt).toContain('Censored Mode');
  });

  it('normalizes leading assistant opener and consecutive same-role turns for Mistral Jinja templates', () => {
    const normalized = normalizeMessagesForLlm('System instructions', [
      { role: 'assistant', content: 'Rain is tapping on the window.' },
      { role: 'user', content: 'Hey Maya!' },
      { role: 'user', content: 'Are you still open?' },
      { role: 'assistant', content: 'Always open for you.' },
      { role: 'assistant', content: 'Want a cortado?' },
      { role: 'user', content: 'Yes please!' },
    ]);

    expect(normalized[0].role).toBe('system');
    expect(normalized[0].content).toContain('Rain is tapping on the window.');
    expect(normalized.slice(1).map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(normalized[1].content).toContain('Hey Maya!\n\nAre you still open?');
    expect(normalized[2].content).toContain('Always open for you.\n\nWant a cortado?');
  });
});
