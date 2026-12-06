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
