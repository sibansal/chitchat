import { describe, expect, it } from 'vitest';
import {
  buildInteractivePrompt,
  countTrailingAssistantTurns,
  hasConversationStopped,
  isAssistantFarewell,
  isConversationStopper,
} from '../server/services/interactive.js';

describe('Interactive Mode Stoppers & Prompt Builder', () => {
  it('detects common user stoppers including shorthand "by" and "good night"', () => {
    expect(isConversationStopper('by')).toBe(true);
    expect(isConversationStopper('ok by!')).toBe(true);
    expect(isConversationStopper('bye bye 👋')).toBe(true);
    expect(isConversationStopper('good night 🌙')).toBe(true);
    expect(isConversationStopper('goodnight, talk tomorrow')).toBe(true);
    expect(isConversationStopper('gotta go now, ttyl!')).toBe(true);
    expect(isConversationStopper('gn')).toBe(true);
    expect(isConversationStopper('im off to sleep')).toBe(true);
  });

  it('avoids false positives on casual uses of "by" or "night"', () => {
    expect(isConversationStopper('by the way, did you eat?')).toBe(false);
    expect(isConversationStopper('just wanted to stop by and say hi')).toBe(false);
    expect(isConversationStopper('tonight is going to be fun')).toBe(false);
    expect(isConversationStopper('step by step we will get it done')).toBe(false);
    expect(isConversationStopper('hey how is your day going')).toBe(false);
  });

  it('tracks stopped vs resumed conversations cleanly', () => {
    expect(
      hasConversationStopped([
        { role: 'user', content: 'getting late, good night!' },
        { role: 'assistant', content: 'Sleep well!' },
      ])
    ).toBe(true);

    expect(
      hasConversationStopped([
        { role: 'user', content: 'ok by' },
      ])
    ).toBe(true);

    expect(
      hasConversationStopped([
        { role: 'user', content: 'good night!' },
        { role: 'assistant', content: 'Sweet dreams!' },
        { role: 'user', content: 'morning! back again' },
      ])
    ).toBe(false);

    expect(isAssistantFarewell('Good night! Talk tomorrow!')).toBe(true);
    expect(isAssistantFarewell('Haha totally, what happened next?')).toBe(false);
  });

  it('counts trailing assistant turns after latest user turn', () => {
    expect(
      countTrailingAssistantTurns([
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hey' },
        { role: 'assistant', content: 'you there?' },
      ])
    ).toBe(2);
    expect(countTrailingAssistantTurns([{ role: 'user', content: 'hi' }])).toBe(0);
  });

  it('crafts tailored prompts for interactive bursts and long typing', () => {
    const typingPrompt = buildInteractivePrompt({
      userDisplayName: 'Alex',
      trigger: 'typing_too_long',
      consecutiveAiTurns: 0,
    });
    expect(typingPrompt).toContain('started typing');

    const interactivePrompt = buildInteractivePrompt({
      userDisplayName: 'Alex',
      trigger: 'interactive',
      consecutiveAiTurns: 2,
      styleSeed: 1,
    });
    expect(interactivePrompt).toContain('Keep the conversation flowing naturally');
    expect(interactivePrompt).toContain('Never ask "still there?"');
    expect(interactivePrompt).toContain('Move the topic forward');

    const idleCheckinPrompt = buildInteractivePrompt({
      userDisplayName: 'Alex',
      trigger: 'idle',
      consecutiveAiTurns: 5,
    });
    expect(idleCheckinPrompt).toContain('30 seconds');
    expect(idleCheckinPrompt).toContain('still there?');
  });
});
