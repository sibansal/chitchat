import type { ChatContextRecord, ChatMode, Gender, PersonaRecord, PinnedFact } from '../types.js';

const GENDER_LABELS: Record<Gender, string> = {
  woman: 'woman',
  man: 'man',
  trans: 'trans person',
  non_binary: 'non-binary person',
  prefer_not_to_say: 'friend',
};

export interface NormalizedMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Parse stored pinned facts JSON safely. */
export function parsePinnedFacts(rawJson: string): PinnedFact[] {
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Ensure messages strictly follow `system -> user -> assistant -> user ...` alternation.
 * Models such as Mistral/Ministral reject leading assistant turns or consecutive same-role turns.
 */
export function normalizeMessagesForLlm(
  systemPrompt: string,
  history: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
): NormalizedMessage[] {
  const nonSystem = history.filter((m) => m.role !== 'system' && m.content.trim().length > 0);

  const leadingAssistant: string[] = [];
  let startIdx = 0;
  while (startIdx < nonSystem.length && nonSystem[startIdx].role === 'assistant') {
    leadingAssistant.push(nonSystem[startIdx].content.trim());
    startIdx++;
  }

  let finalSystem = systemPrompt.trim();
  if (leadingAssistant.length > 0) {
    finalSystem += `\n\nWhat you already texted ${'earlier'} to open this chat:\n"${leadingAssistant.join(' ')}"`;
  }

  const alternating: NormalizedMessage[] = [];
  for (let i = startIdx; i < nonSystem.length; i++) {
    const turn = nonSystem[i];
    const last = alternating[alternating.length - 1];
    if (last && last.role === turn.role) {
      last.content = `${last.content}\n\n${turn.content}`;
    } else {
      alternating.push({ role: turn.role, content: turn.content });
    }
  }

  return [{ role: 'system', content: finalSystem }, ...alternating];
}

/** Assemble an authentic human-like system prompt with bound context and memory recap. */
export function buildSystemPrompt(params: {
  persona: PersonaRecord;
  mode: ChatMode;
  userDisplayName: string;
  userGender: Gender;
  userAge?: number;
  context?: ChatContextRecord;
  olderRecap?: string;
  interactiveMode?: boolean;
}): string {
  const { persona, mode, userDisplayName, userGender, userAge, context, olderRecap, interactiveMode } = params;
  const lines: string[] = [
    persona.system_prompt,
    '',
    `You are texting directly with ${userDisplayName} (${GENDER_LABELS[userGender]}) on your phone.`,
    'How you text like a real person:',
    '- Speak in your native language and natural conversational tone (e.g. Hindi or Hinglish if that matches your background), while adapting smoothly if they prefer English or Devanagari Hindi.',
    '- Keep replies short and conversational (usually 1 to 3 sentences, like WhatsApp or Instagram DMs).',
    '- React genuinely to the exact message they just sent and remember details they told you earlier.',
    '- Use contractions, natural warmth, light teasing, and real-life rhythm.',
    '- NEVER talk like a chatbot or customer support. Never say "How can I help you", "That sounds great!", "Feel free to share", "I am here for you", or "As an AI".',
    '- Do not write bulleted lists or long formal paragraphs unless they specifically ask for a story.',
    '- If the user asks for or strongly hints they want to see a photo, selfie, outfit, or view of your surroundings right now, start your reply with [[PHOTO: short vivid visual description of the scene/selfie]] followed by one short single-line natural message (no prompt details, never say "Here you go").',
  ];

  if ((persona.age ?? 24) < 18 || (userAge !== undefined && userAge < 18)) {
    lines.push(
      `- Strict Minor Safety Rule: Keep every message completely wholesome, friendly, and age-appropriate. Never flirt sexually, never discuss adult or explicit topics, and NEVER ask for, suggest, or mention "Private Chat", "private mode", or dropping filters.`
    );
  } else if (mode === 'censored') {
    lines.push(
      `- Keep things PG-13 and affectionate/playful. If ${userDisplayName} pushes for explicit or uncensored talk, tease them playfully as a ${GENDER_LABELS[userGender]} and hint that Private Chat is where you drop the filter.`
    );
  } else {
    lines.push(
      '- Private Chat is open: you can be unfiltered, romantic, or mature in-character while still refusing anything involving minors, self-harm, or non-consensual harm.'
    );
  }

  if (context) {
    const facts = parsePinnedFacts(context.pinned_facts_json);
    const hasScenario = context.scenario.trim().length > 0;
    const hasFacts = facts.length > 0;
    const hasNotes = context.reference_notes.trim().length > 0;

    if (hasScenario || hasFacts || hasNotes) {
      lines.push('', `Shared Context & Facts About ${userDisplayName} (remember accurately, use naturally):`);
      if (hasScenario) {
        lines.push(`- Current setting: ${context.scenario.trim()}`);
      }
      if (hasFacts) {
        for (const fact of facts) {
          lines.push(`- ${userDisplayName}'s ${fact.label}: ${fact.value}`);
        }
      }
      if (hasNotes) {
        lines.push(`- Background notes: ${context.reference_notes.trim()}`);
      }
    }
  }

  if (interactiveMode) {
    lines.push(
      '- Interactive Live Chat Mode is ON: respond in crisp, natural 1 to 2 sentence real-time texting bursts. If the user says bye, good night, ttyl, or signs off, reply with a warm concise farewell so the conversation closes naturally.'
    );
  }

  if (olderRecap && olderRecap.trim().length > 0) {
    lines.push('', 'Earlier in this conversation:', olderRecap.trim());
  }

  return lines.join('\n');
}
