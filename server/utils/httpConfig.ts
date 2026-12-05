/** Safely parse a stored JSON object string into a key-value map. */
export function parseJsonObject(raw: string | undefined | null): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore malformed JSON and fall back to empty object.
  }
  return {};
}

/** Build full endpoint URL from base URL and optional path. */
export function buildEndpointUrl(baseUrl: string, endpointPath?: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = (endpointPath ?? '').trim();
  if (!cleanPath) return cleanBase;
  if (cleanPath.startsWith('http://') || cleanPath.startsWith('https://')) {
    return cleanPath;
  }
  return `${cleanBase}${cleanPath.startsWith('/') ? '' : '/'}${cleanPath}`;
}

/** Build HTTP headers including bearer API key and optional custom headers. */
export function buildApiHeaders(apiKey: string, customHeadersJson: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const custom = parseJsonObject(customHeadersJson);
  for (const [k, v] of Object.entries(custom)) {
    if (typeof v === 'string' && k.trim()) {
      headers[k.trim()] = v;
    }
  }
  if (apiKey.trim() && !headers.Authorization) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}
