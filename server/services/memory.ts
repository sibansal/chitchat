import { randomUUID } from 'node:crypto';
import type { DbClient } from '../db/database.js';
import { getChatContext } from '../db/queries.js';
import type { PinnedFact } from '../types.js';
import { parsePinnedFacts } from './promptBuilder.js';
import { truncateSafe } from '../utils/text.js';

interface FactPattern {
  label: string;
  regex: RegExp;
}

const USER_FACT_PATTERNS: FactPattern[] = [
  { label: 'Name', regex: /\b(?:my name is|call me|i am|i'm)\s+([A-Z][a-zA-Z]{1,20})\b/ },
  { label: 'City', regex: /\b(?:i live in|i'm from|i am from|based in|currently in)\s+([A-Za-z][A-Za-z\s]{1,28}?)(?=[.,!?]|$|\band\b|\bbut\b)/i },
  { label: 'Work', regex: /\b(?:i work as(?:\s+an?)?|i'm an?|i am an?|my job is)\s+([A-Za-z][A-Za-z\s-]{2,32}?)(?=[.,!?]|$|\band\b|\bbut\b)/i },
  { label: 'Favorite', regex: /\bmy favou?rite\s+(?:[a-z]+\s+)?is\s+([^.,!?\n]{2,45}?)(?=[.,!?]|$|\band i\b|\bbut\b)/i },
  { label: 'Likes', regex: /\bi (?:really )?(?:love|like|enjoy)\s+([^.,!?\n]{3,45}?)(?=[.,!?]|$|\band i\b|\bbut\b)/i },
  { label: 'Mood', regex: /\bi(?:'m| am) feeling\s+([^.,!?\n]{3,35})/i },
  { label: 'Pet', regex: /\bi have a\s+(?:pet\s+)?(dog|cat|puppy|kitten|bird|rabbit)(?:\s+named\s+([A-Za-z]{2,20}))?/i },
];

/** Extract concrete personal facts from a user message for long-term chat memory. */
export function extractFactsFromUserMessage(text: string): Array<{ label: string; value: string }> {
  const found: Array<{ label: string; value: string }> = [];
  const trimmed = text.trim();
  if (!trimmed || trimmed.startsWith('/imagine')) return found;

  for (const rule of USER_FACT_PATTERNS) {
    const match = trimmed.match(rule.regex);
    if (!match) continue;
    if (rule.label === 'Pet') {
      const petType = match[1];
      const petName = match[2];
      found.push({
        label: 'Pet',
        value: petName ? `${petType} named ${petName}` : petType,
      });
      continue;
    }
    const rawValue = match[1]?.trim();
    if (!rawValue || rawValue.length < 2) continue;
    // Skip generic mood/stop words for "I am" name matches
    if (rule.label === 'Name' && /^(Good|Fine|Okay|Tired|Happy|Sad|Busy|Here|Back|Sorry)$/i.test(rawValue)) {
      continue;
    }
    found.push({ label: rule.label, value: rawValue });
  }

  return found;
}

/** Merge newly remembered user facts into chat_contexts so the persona remembers across turns. */
export async function rememberFactsFromMessage(
  db: DbClient,
  chatId: string,
  userMessage: string
): Promise<PinnedFact[]> {
  const extracted = extractFactsFromUserMessage(userMessage);
  const existingCtx = await getChatContext(db, chatId);
  const currentFacts = existingCtx ? parsePinnedFacts(existingCtx.pinned_facts_json) : [];

  if (extracted.length === 0) {
    return currentFacts;
  }

  const nextFacts = [...currentFacts];
  let changed = false;

  for (const item of extracted) {
    const existingIdx = nextFacts.findIndex(
      (f) => f.label.toLowerCase() === item.label.toLowerCase() && item.label !== 'Likes'
    );
    const duplicate = nextFacts.some(
      (f) =>
        f.label.toLowerCase() === item.label.toLowerCase() &&
        f.value.toLowerCase() === item.value.toLowerCase()
    );
    if (duplicate) continue;

    if (existingIdx >= 0) {
      nextFacts[existingIdx] = { ...nextFacts[existingIdx], value: item.value };
      changed = true;
    } else {
      nextFacts.push({ id: randomUUID(), label: item.label, value: item.value });
      changed = true;
    }
  }

  if (!changed) return currentFacts;

  const trimmedFacts = nextFacts.slice(-16);
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO chat_contexts (chat_id, scenario, pinned_facts_json, reference_notes, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (chat_id) DO UPDATE SET
       pinned_facts_json = EXCLUDED.pinned_facts_json,
       updated_at = EXCLUDED.updated_at`,
    [
      chatId,
      existingCtx?.scenario ?? '',
      JSON.stringify(trimmedFacts),
      existingCtx?.reference_notes ?? '',
      now,
    ]
  );

  return trimmedFacts;
}

/** Summarize older messages outside the recent turn window so nothing is forgotten. */
export function buildOlderTurnsRecap(
  olderMessages: Array<{ role: string; content: string }>
): string {
  if (olderMessages.length === 0) return '';
  const snippets = olderMessages
    .filter((m) => m.content.trim().length > 0)
    .slice(-10)
    .map((m) => {
      const speaker = m.role === 'user' ? 'Them' : 'You';
      const clean = truncateSafe(m.content.replace(/\s+/g, ' ').trim(), 120);
      return `${speaker}: ${clean}`;
    });
  return snippets.join('\n');
}
