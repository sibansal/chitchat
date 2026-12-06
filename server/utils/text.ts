/** Strip unpaired UTF-16 surrogates so JSON.stringify never emits invalid Unicode escapes. */
export function sanitizeUtf16(text: string): string {
  return text.replace(
    /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g,
    ''
  );
}

/** Truncate text safely without splitting UTF-16 surrogate pairs (e.g. emojis). */
export function truncateSafe(text: string, maxLength: number): string {
  if (maxLength <= 0 || !text) return '';
  const clean = sanitizeUtf16(text);
  if (clean.length <= maxLength) return clean;
  return sanitizeUtf16(clean.slice(0, maxLength));
}

/** Recursively sanitize all string values inside a JSON-serializable structure. */
export function sanitizeJsonValue<T>(value: T): T {
  if (typeof value === 'string') {
    return sanitizeUtf16(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[sanitizeUtf16(k)] = sanitizeJsonValue(v);
    }
    return out as T;
  }
  return value;
}

/** Normalize an image reply/caption to one short line with zero echoed prompt text. */
export function formatImageReplyOneLiner(rawText: string, imagePrompt?: string): string {
  let cleaned = sanitizeUtf16(rawText)
    .replace(/\[\[PHOTO:[\s\S]*?\]\]/gi, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^(?:prompt|image\s*prompt|caption)\s*:\s*/i, '')
    .trim();

  if (!cleaned || /^here you go[.!]*$/i.test(cleaned)) {
    return '';
  }

  const normalizedPrompt = sanitizeUtf16(imagePrompt ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (normalizedPrompt.length >= 6) {
    const escaped = normalizedPrompt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'gi'), '').replace(/\s+/g, ' ').trim();
    cleaned = cleaned.replace(/^[,:\-–—\s]+|[,:\-–—\s]+$/g, '').trim();
  }

  if (!cleaned || /^here you go[.!]*$/i.test(cleaned)) {
    return '';
  }

  const firstSentenceMatch = cleaned.match(/^(.+?[.!?])(?:\s|$)/);
  if (firstSentenceMatch && firstSentenceMatch[1].trim().length >= 3) {
    cleaned = firstSentenceMatch[1].trim();
  }

  return truncateSafe(cleaned, 140);
}
