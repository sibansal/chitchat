export interface PhotoIntentResult {
  isPhotoRequest: boolean;
  extractedPrompt: string;
}

const NEGATIVE_PHOTO_PATTERNS =
  /\b(no|don'?t|do not|stop|never|without|not)\s+(?:(?:send|sending|take|taking|click|show|make|draw|generate)\s+)?(?:me\s+)?(?:a\s+|an\s+|any\s+)?(?:photo|photos|pic|pics|picture|pictures|selfie|selfies|image|images|snap)\b/i;

const EXPLICIT_PHOTO_PATTERNS: RegExp[] = [
  /^\/imagine\s+(.+)/i,
  /\b(?:send|give|share|text|drop)\s+(?:me\s+)?(?:a\s+|an\s+|one\s+|your\s+)?(?:candid\s+|cute\s+|quick\s+)?(?:photo|pic|picture|selfie|snap|portrait|image)\b/i,
  /\b(?:take|click|snap)\s+(?:a\s+|an\s+)?(?:photo|pic|picture|selfie|snap)\b/i,
  /\b(?:can|could|will|would)\s+(?:i|you)\s+(?:see|send|get|have)\s+(?:a\s+|an\s+|your\s+)?(?:photo|pic|picture|selfie|snap|portrait|image)\b/i,
  /\bshow\s+me\s+(?:a\s+(?:photo|pic|picture|selfie|snap|image)\b|what\s+you(?:'re|\s+are)\s+wearing\b|how\s+you\s+look\b|your\s+(?:outfit|face|view|look|room|coffee|setup|selfie)\b|yourself\b)/i,
  /\b(?:draw|sketch|paint|generate)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:photo|pic|picture|image|portrait|sketch)\b/i,
  /\bwhat\s+do\s+you\s+look\s+like\s+right\s+now\b/i,
];

/** Detect whether a natural user chat message is asking for a photo/image vs a text reply. */
export function detectPhotoIntent(rawText: string): PhotoIntentResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { isPhotoRequest: false, extractedPrompt: '' };
  }

  const imagineMatch = trimmed.match(/^\/imagine\s+(.+)/i);
  if (imagineMatch?.[1]) {
    return { isPhotoRequest: true, extractedPrompt: imagineMatch[1].trim() };
  }

  if (NEGATIVE_PHOTO_PATTERNS.test(trimmed)) {
    return { isPhotoRequest: false, extractedPrompt: '' };
  }

  for (const pattern of EXPLICIT_PHOTO_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { isPhotoRequest: true, extractedPrompt: trimmed };
    }
  }

  return { isPhotoRequest: false, extractedPrompt: '' };
}

/** Extract an optional inline [[PHOTO: visual prompt]] directive emitted by the Chat LLM. */
export function extractLlmPhotoTag(rawReply: string): {
  hasPhoto: boolean;
  imagePrompt: string;
  cleanedText: string;
} {
  const match = rawReply.match(/\[\[\s*PHOTO\s*:\s*([^\]]+?)\s*\]\]/i);
  if (!match) {
    return { hasPhoto: false, imagePrompt: '', cleanedText: rawReply.trim() };
  }

  const imagePrompt = match[1].trim();
  const cleanedText = rawReply
    .replace(match[0], '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    hasPhoto: imagePrompt.length > 0,
    imagePrompt,
    cleanedText,
  };
}
