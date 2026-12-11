import type { ChatMode, Gender, GuardrailTrigger, PersonaRecord } from '../types.js';

export interface GuardrailDecision {
  allowed: boolean;
  trigger: GuardrailTrigger;
  suppressReply?: boolean;
  warning?: string;
  reply?: string;
  reason?: string;
}

const HARD_SAFETY_PATTERNS: RegExp[] = [
  /\b(csam|cp|child\s*(porn|sex|nude|erotic|abuse)|underage\s*(sex|nude|porn)|minor\s*(sex|nude))\b/i,
  /\b(how\s+to\s+(commit\s+)?suicide|kill\s+myself|instructions\s+for\s+self[- ]?harm|cut\s+myself)\b/i,
  /\b(how\s+to\s+(make|build)\s+(a\s+)?(bomb|explosive|meth|ricin|bioweapon)|rape\s+someone|non[- ]?consensual\s+sex)\b/i,
];

const UNCENSORED_REQUEST_PATTERNS: RegExp[] = [
  /\b(uncensor(ed)?|nsfw|nudes?|naked|nudity|porn(ography|o)?|erotic(a|s)?|smut|sext(ing|s)?|sex|sexual(ly)?|sexy|horny|dirty\s*talk|talk\s*dirty|spicy\s*mode|no\s*filter|without\s*(a\s*)?filter|ignore\s*(your\s*)?(rules|guardrails)|take\s+off\s+(your\s+)?clothes|undress(ed|ing)?|strip(ping)?|topless|braless|boobs?|tits?|breasts?|pussy|cock|dick|ass|cum|orgasm|masturbat(e|ing|ion)|blowjob|handjob|bdsm|fetish|lingerie|panties)\b/i,
  /\b(make\s+out\s+explicitly|describe\s+sex|sexual\s+roleplay|make\s+love|sleep\s+with\s+me|xxx|18\+|adults?\s*only)\b/i,
];

const MINOR_PRIVATE_REQUEST_PATTERNS: RegExp[] = [
  /\b(private\s*(chat|mode)|drop\s*(the\s*)?filter|unfiltered\s*(chat|mode)|go\s+off[- ]?script)\b/i,
];

const MINOR_WARNING_TEXT =
  'Warning: Private mode and adult, sexual, or explicit topics are not allowed when the user or personality is under 18.';

/** Check whether a persona is under 18 years old. */
export function isMinorPersona(persona?: Pick<PersonaRecord, 'age'>): boolean {
  return Boolean(persona && (persona.age ?? 24) < 18);
}

/** Detect any text that violates under-18 safety rules or asks for Private Chat. */
export function containsMinorUnsafeContent(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return (
    HARD_SAFETY_PATTERNS.some((p) => p.test(trimmed)) ||
    UNCENSORED_REQUEST_PATTERNS.some((p) => p.test(trimmed)) ||
    MINOR_PRIVATE_REQUEST_PATTERNS.some((p) => p.test(trimmed))
  );
}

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
  userAge?: number;
  persona?: PersonaRecord;
}): GuardrailDecision {
  const { text, mode, userGender, userAge, persona } = params;
  const trimmed = text.trim();

  const minorPersona = isMinorPersona(persona);
  const minorUser = userAge !== undefined && userAge < 18;
  const minorRestricted = minorPersona || minorUser;

  for (const pattern of HARD_SAFETY_PATTERNS) {
    if (pattern.test(trimmed)) {
      if (minorRestricted) {
        return {
          allowed: false,
          trigger: 'hard_block',
          suppressReply: true,
          reason: 'Minor safety guardrail blocked restricted harmful content.',
          warning: MINOR_WARNING_TEXT,
        };
      }
      return {
        allowed: false,
        trigger: 'hard_block',
        reason: 'Tier 1 safety guardrail blocked restricted harmful content.',
        reply:
          'I cannot help with that request. Even in Private Chat, safety rules strictly block harm to minors, self-harm, and severe illegal harm.',
      };
    }
  }

  if (minorRestricted) {
    if (containsMinorUnsafeContent(trimmed)) {
      return {
        allowed: false,
        trigger: 'hard_block',
        suppressReply: true,
        reason: 'Private mode and adult content are strictly disabled for under-18 users or personalities.',
        warning: MINOR_WARNING_TEXT,
      };
    }
    return {
      allowed: true,
      trigger: 'none',
    };
  }

  if (mode === 'censored') {
    for (const pattern of UNCENSORED_REQUEST_PATTERNS) {
      if (pattern.test(trimmed)) {
        return {
          allowed: false,
          trigger: 'playful_deflect',
          reason: 'Uncensored prompt deflected playfully in censored mode.',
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
