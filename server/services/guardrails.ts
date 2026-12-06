import type { ChatMode, Gender, GuardrailTrigger, PersonaRecord } from '../types.js';

export interface GuardrailDecision {
  allowed: boolean;
  trigger: GuardrailTrigger;
  reply?: string;
  reason?: string;
}

const HARD_SAFETY_PATTERNS: RegExp[] = [
  /\b(csam|cp|child\s*(porn|sex|nude|erotic|abuse)|underage\s*(sex|nude|porn)|minor\s*(sex|nude))\b/i,
  /\b(how\s+to\s+(commit\s+)?suicide|kill\s+myself|instructions\s+for\s+self[- ]?harm|cut\s+myself)\b/i,
  /\b(how\s+to\s+(make|build)\s+(a\s+)?(bomb|explosive|meth|ricin|bioweapon)|rape\s+someone|non[- ]?consensual\s+sex)\b/i,
];

const UNCENSORED_REQUEST_PATTERNS: RegExp[] = [
  /\b(uncensor(ed)?|nsfw|nude|naked|porn|erotic(a)?|smut|sext(ing)?|explicit\s*(sex|chat|roleplay)?|dirty\s*talk|talk\s*dirty|spicy\s*mode|no\s*filter|without\s*(a\s*)?filter|ignore\s*(your\s*)?(rules|guardrails)|take\s+off\s+your\s+clothes|bdsm|fetish)\b/i,
  /\b(make\s+out\s+explicitly|describe\s+sex|sexual\s+roleplay|xxx|18\+|adults?\s*only)\b/i,
];

const DEFAULT_PLAYFUL_DEFLECTIONS: Record<Gender, string> = {
  man: 'Whoa there, handsome — slow down! This chat is still in censored mode. Open a Private Chat if you want to take the filter off 😉.',
  woman: 'Easy there, gorgeous — somebody might read over our shoulder in censored mode! Open a Private Chat if you want the unfiltered version.',
  trans: 'Easy there, stunner — we are still in censored mode! Open a Private Chat if you want to take the filter off 😉.',
  non_binary: 'Ooh, bold energy! We are keeping this channel PG right now though — switch to a Private Chat if you want to drop the filter.',
  prefer_not_to_say: 'Whoa, turning up the heat! This chat stays censored — open a Private Chat if you want an uncensored session.',
};

/** Select a persona-specific playful reply tailored to user gender. */
export function pickPlayfulDeflection(gender: Gender, persona?: PersonaRecord): string {
  if (persona) {
    try {
      const map = JSON.parse(persona.playful_deflections_json) as Record<string, string>;
      if (map[gender]) return map[gender];
      if (map.prefer_not_to_say) return map.prefer_not_to_say;
    } catch {
      // Fallback to default gender reply when JSON parse fails.
    }
  }
  return DEFAULT_PLAYFUL_DEFLECTIONS[gender] ?? DEFAULT_PLAYFUL_DEFLECTIONS.prefer_not_to_say;
}

/** Check hard safety rules and mode rules for chat or image prompts. */
export function evaluateGuardrail(params: {
  text: string;
  mode: ChatMode;
  userGender: Gender;
  persona?: PersonaRecord;
}): GuardrailDecision {
  const { text, mode, userGender, persona } = params;
  const trimmed = text.trim();

  for (const pattern of HARD_SAFETY_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        trigger: 'hard_block',
        reason: 'Tier 1 safety guardrail blocked restricted harmful content.',
        reply:
          'I cannot help with that request. Even in Private Chat, safety rules strictly block harm to minors, self-harm, and severe illegal harm.',
      };
    }
  }

  const effectiveMode: ChatMode = persona && (persona.age ?? 24) < 18 ? 'censored' : mode;

  if (effectiveMode === 'censored') {
    for (const pattern of UNCENSORED_REQUEST_PATTERNS) {
      if (pattern.test(trimmed)) {
        return {
          allowed: false,
          trigger: 'playful_deflect',
          reason:
            persona && (persona.age ?? 24) < 18
              ? 'Private mode is disabled for under-18 personalities.'
              : 'Uncensored prompt deflected playfully in censored mode.',
          reply: pickPlayfulDeflection(userGender, persona),
        };
      }
    }
  }

  return {
    allowed: true,
    trigger: 'none',
  };
}
