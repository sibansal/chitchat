export type InteractiveTrigger = 'idle' | 'interactive' | 'typing_too_long';

const EXPLICIT_STOPPER_RE =
  /\b(good\s*night|goodnight|nighty(?:\s+night)?|sweet\s+dreams|sleep\s+(?:tight|well)|going\s+to\s+(?:sleep|bed)|off\s+to\s+(?:sleep|bed)|heading\s+to\s+(?:sleep|bed)|time\s+to\s+(?:sleep|bed)|gonna\s+(?:sleep|bed)|good\s*bye|goodbye|b+bye+|bye+|byee+|cya|see\s+ya|see\s+(?:u|you)\s+(?:soon|later|tomorrow)|ttyl|talk\s+(?:to\s+you\s+)?later|talk\s+soon|catch\s+(?:u|you)\s+later|gotta\s+go|got\s+to\s+go|have\s+to\s+go|gtg|leaving\s+now|heading\s+out|signing\s+off|peace\s+out|stop\s+chatting|chat\s+later)\b/i;

const SHORT_STOPPER_RE =
  /^(?:(?:ok(?:ay)?|k|alright|alr|well|fine|yeah|yea|yep|sure|then|gn|night|nighty|tc)[,\s]+)*(?:by+e*|gn|nighty?|tc|take\s+care|later)[!.,~\s]*$/i;

const TRAILING_SHORTHAND_BY_RE = /(?:^|[.!?,]\s*)(?:ok(?:ay)?\s+|k\s+|alright\s+|gn\s+)?by+e*[!.,~\s]*$/i;
const FALSE_POSITIVE_PHRASAL_BY_RE =
  /\b(?:walk|pass|stand|stood|sit|sat|come|came|go|went|stop|stopped|drop|dropped|run|ran|get|got|live|side|one|step|day)\s+by[!.,~\s]*$/i;

const ASSISTANT_FAREWELL_RE =
  /\b(good\s*night|goodnight|sweet\s+dreams|sleep\s+(?:tight|well)|good\s*bye|goodbye|bye\s*bye|bye+|talk\s+(?:to\s+you\s+)?later|talk\s+soon|catch\s+(?:u|you)\s+later|see\s+(?:u|you)\s+(?:soon|later|tomorrow)|take\s+care)\b/i;

function stripTrailingSymbols(text: string): string {
  return text
    .trim()
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\u200d\ufe0f]+$/gu, '')
    .trim();
}

/** Detect natural user stoppers such as "by", "bye", "good night", "ttyl", or "gotta go". */
export function isConversationStopper(text: string): boolean {
  const cleaned = stripTrailingSymbols(text);
  if (!cleaned) return false;

  if (SHORT_STOPPER_RE.test(cleaned)) {
    return true;
  }

  if (
    TRAILING_SHORTHAND_BY_RE.test(cleaned) &&
    !FALSE_POSITIVE_PHRASAL_BY_RE.test(cleaned)
  ) {
    return true;
  }

  if (cleaned.length <= 240 && EXPLICIT_STOPPER_RE.test(cleaned)) {
    return true;
  }

  return false;
}

/** Detect whether the assistant reply itself explicitly said goodbye or goodnight. */
export function isAssistantFarewell(text: string): boolean {
  const cleaned = stripTrailingSymbols(text);
  if (!cleaned || cleaned.length > 260) return false;
  return ASSISTANT_FAREWELL_RE.test(cleaned);
}

/** Determine if the latest conversation turn ended on a farewell or pause stopper. */
export function hasConversationStopped(
  messages: Array<{ role: string; content: string }>
): boolean {
  if (messages.length === 0) return false;
  const latest = messages[messages.length - 1];
  if (latest.role === 'assistant' && isAssistantFarewell(latest.content)) {
    return true;
  }

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg.role === 'user') {
      return isConversationStopper(msg.content);
    }
  }
  return false;
}

/** Count consecutive trailing assistant messages after the most recent user message. */
export function countTrailingAssistantTurns(
  messages: Array<{ role: string; content: string }>
): number {
  let count = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'assistant') {
      count += 1;
    } else if (messages[i].role === 'user') {
      break;
    }
  }
  return count;
}

const INTERACTIVE_STYLES = [
  'Send a quick second thought or extra detail that naturally continues what you were just talking about.',
  'Ask a short, genuinely curious follow-up question to keep this exact topic moving forward.',
  'Drop a spontaneous related reaction, small personal story, or playful opinion connected to the conversation or setting.',
  'Add a warm or teasing remark that builds directly on the current topic.',
];

/** Build an in-character prompt for 30s idle check-ins, 5s conversation turns, or >15s long typing. */
export function buildInteractivePrompt(opts: {
  userDisplayName: string;
  trigger: InteractiveTrigger;
  consecutiveAiTurns: number;
  styleSeed?: number;
}): string {
  const { userDisplayName, trigger, consecutiveAiTurns, styleSeed } = opts;

  if (trigger === 'typing_too_long') {
    return (
      `[System instruction: ${userDisplayName} started typing a reply and has been typing or pausing mid-message for over 15 seconds without sending it yet. ` +
      `Send ONE short, casual, playful human text (4 to 16 words, single line) noticing they are taking a moment to type or teasing gently about what they are writing. ` +
      `Stay completely in character and never mention timers, typing indicators, prompts, or being an AI.]`
    );
  }

  if (trigger === 'interactive') {
    const idx =
      styleSeed !== undefined
        ? Math.abs(styleSeed) % INTERACTIVE_STYLES.length
        : Math.floor(Math.random() * INTERACTIVE_STYLES.length);
    const pickedStyle = INTERACTIVE_STYLES[idx];
    const followUpHint =
      consecutiveAiTurns >= 2
        ? 'Move the topic forward or introduce a natural related angle so it never feels repetitive.'
        : 'Keep the conversation momentum going naturally like a close friend.';

    return (
      `[System instruction: Keep the conversation flowing naturally with ${userDisplayName} by sending one short casual follow-up message rooted in the current topic, scenario, or shared details. ` +
      `${pickedStyle} ${followUpHint} ` +
      `IMPORTANT: Never ask "still there?", "are you there?", "you still around?", "did you go quiet?", or "hello?". Do not mention waiting, pauses, silence, timers, or being an AI. ` +
      `Write ONLY 1 short natural text (6 to 22 words).]`
    );
  }

  return (
    `[System instruction: ${userDisplayName} has not sent a message for 30 seconds. ` +
    `Send one short, natural, warm in-character check-in (1 to 2 sentences) like "still there?" or wondering if they got distracted, connected gently to the conversation or setting. ` +
    `Never mention timers, inactivity counters, or being an AI.]`
  );
}
