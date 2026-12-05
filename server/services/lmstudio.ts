import type { AiSettings } from '../types.js';

export interface LmStudioModelInfo {
  id: string;
  state?: string;
  architecture?: string;
}

export interface ChatTurnMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamChatResult {
  fullText: string;
  promptTokens: number;
  completionTokens: number;
  model: string;
}

function buildHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** Query LM Studio native v1 models first, then OpenAI-compatible v1 models. */
export async function fetchLmStudioModels(settings: AiSettings): Promise<{
  ok: boolean;
  models: LmStudioModelInfo[];
  source?: string;
  error?: string;
}> {
  const baseUrl = normalizeBaseUrl(settings.lm_studio_url);
  const headers = buildHeaders(settings.lm_studio_api_key);

  try {
    const nativeRes = await fetch(`${baseUrl}/api/v1/models`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (nativeRes.ok) {
      const payload = (await nativeRes.json()) as {
        models?: Array<{ key?: string; id?: string; loaded_instances?: unknown[]; architecture?: string }>;
        data?: Array<{ id?: string }>;
      };
      const items = payload.models ?? payload.data ?? [];
      const models: LmStudioModelInfo[] = items
        .map((m) => {
          const item = m as {
            key?: string;
            id?: string;
            loaded_instances?: unknown[];
            architecture?: unknown;
          };
          return {
            id: item.key ?? item.id ?? 'unknown',
            state:
              Array.isArray(item.loaded_instances) && item.loaded_instances.length > 0
                ? 'loaded'
                : 'available',
            architecture: typeof item.architecture === 'string' ? item.architecture : undefined,
          };
        })
        .filter((m) => m.id !== 'unknown');
      return { ok: true, models, source: '/api/v1/models' };
    }
  } catch {
    // Fall through to OpenAI-compatible /v1/models endpoint.
  }

  try {
    const compatRes = await fetch(`${baseUrl}/v1/models`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (!compatRes.ok) {
      return { ok: false, models: [], error: `LM Studio returned HTTP ${compatRes.status}` };
    }
    const payload = (await compatRes.json()) as { data?: Array<{ id: string }> };
    const models: LmStudioModelInfo[] = (payload.data ?? []).map((m) => ({
      id: m.id,
      state: 'loaded',
    }));
    return { ok: true, models, source: '/v1/models' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection failed';
    return { ok: false, models: [], error: `Cannot reach LM Studio at ${baseUrl}: ${msg}` };
  }
}

/** Stream chat completion deltas from LM Studio OpenAI-compatible endpoint. */
export async function streamLmStudioChat(params: {
  settings: AiSettings;
  messages: ChatTurnMessage[];
  onToken: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<StreamChatResult> {
  const { settings, messages, onToken, signal } = params;
  const baseUrl = normalizeBaseUrl(settings.lm_studio_url);
  const headers = buildHeaders(settings.lm_studio_api_key);
  const modelToUse = settings.lm_studio_model.trim() || 'local-model';

  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify({
      model: modelToUse,
      messages,
      temperature: settings.lm_temperature,
      max_tokens: settings.lm_max_tokens,
      presence_penalty: 0.45,
      frequency_penalty: 0.35,
      stream: true,
      stream_options: { include_usage: true },
    }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new Error(`LM Studio error (${res.status}): ${errText || res.statusText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let resolvedModel = modelToUse;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;

      try {
        const parsed = JSON.parse(data) as {
          model?: string;
          choices?: Array<{ delta?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };

        if (parsed.model) resolvedModel = parsed.model;
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          fullText += delta;
          onToken(delta);
        }
        if (parsed.usage) {
          promptTokens = parsed.usage.prompt_tokens ?? promptTokens;
          completionTokens = parsed.usage.completion_tokens ?? completionTokens;
        }
      } catch {
        // Ignore partial or non-JSON keep-alive SSE payloads.
      }
    }
  }

  if (promptTokens === 0) {
    const inputChars = messages.reduce((sum, m) => sum + m.content.length, 0);
    promptTokens = Math.max(1, Math.ceil(inputChars / 4));
  }
  if (completionTokens === 0) {
    completionTokens = Math.max(1, Math.ceil(fullText.length / 4));
  }

  return {
    fullText,
    promptTokens,
    completionTokens,
    model: resolvedModel,
  };
}
