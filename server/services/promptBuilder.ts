import type { ChatContextRecord, ChatMode, Gender, PersonaRecord, PinnedFact } from '../types.js';

const GENDER_LABELS: Record<Gender, string> = {
  woman: 'woman',
  man: 'man',
  non_binary: 'non-binary person',
  prefer_not_to_say: 'unspecified',
};

/** Parse stored pinned facts JSON safely. */
export function parsePinnedFacts(rawJson: string): PinnedFact[] {
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Assemble the full system prompt combining persona, user gender, mode rules, and bound context. */
export function buildSystemPrompt(params: {
  persona: PersonaRecord;
  mode: ChatMode;
  userDisplayName: string;
  userGender: Gender;
  context?: ChatContextRecord;
}): string {
  const { persona, mode, userDisplayName, userGender, context } = params;
  const lines: string[] = [
    persona.system_prompt,
    '',
    'Conversation Style Rules:',
    '- Reply like a real human texting or talking directly with a friend.',
    '- Use natural contractions, warmth, curiosity, and varied sentence rhythm.',
    '- Never say "As an AI", "As a language model", or use stiff corporate bullet lists unless asked.',
    `- You are chatting with ${userDisplayName} (gender: ${GENDER_LABELS[userGender]}).`,
  ];

  if (mode === 'censored') {
    lines.push(
      '',
      'Guardrail Policy (Censored Mode):',
      '- Keep all replies family-safe (PG-13). Do not write explicit sexual or graphic content.',
      `- If ${userDisplayName} hints at or asks for uncensored, NSFW, or explicit adult talk, tease them playfully in-character tailored to their gender (${GENDER_LABELS[userGender]}) and hint that they can open a Private Chat for off-the-record talk.`,
      '- Strictly refuse severe harm (minors, self-harm, illegal violence).'
    );
  } else {
    lines.push(
      '',
      'Guardrail Policy (Private Uncensored Mode):',
      '- Private Chat is active. You may speak candidly, romantically, or maturely in-character when the user leads there.',
      '- Hard safety floor still applies: strictly refuse anything involving minors, self-harm, or non-consensual violence.'
    );
  }

  if (context) {
    const facts = parsePinnedFacts(context.pinned_facts_json);
    const hasScenario = context.scenario.trim().length > 0;
    const hasFacts = facts.length > 0;
    const hasNotes = context.reference_notes.trim().length > 0;

    if (hasScenario || hasFacts || hasNotes) {
      lines.push('', 'Bound Chat Context (treat as active shared truth in this conversation):');
      if (hasScenario) {
        lines.push(`- Current Scenario / Setting: ${context.scenario.trim()}`);
      }
      if (hasFacts) {
        lines.push('- Remembered User & World Facts:');
        for (const fact of facts) {
          lines.push(`  * ${fact.label}: ${fact.value}`);
        }
      }
      if (hasNotes) {
        lines.push(`- Reference Notes: ${context.reference_notes.trim()}`);
      }
    }
  }

  return lines.join('\n');
}
