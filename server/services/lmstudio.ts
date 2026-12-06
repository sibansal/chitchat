import type { AiApiConfig } from '../types.js';
import { buildApiHeaders, buildEndpointUrl, parseJsonObject } from '../utils/httpConfig.js';
import { createLogger } from '../utils/logger.js';
import { sanitizeJsonValue } from '../utils/text.js';

const log = createLogger('chat-api');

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

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** Query chat provider models (/api/v1/models for LM Studio, /v1/models for generic OpenAI). */
export async function fetchChatConfigModels(apiConfig: AiApiConfig): Promise<{
  ok: boolean;
  models: LmStudioModelInfo[];
  source?: string;
  error?: string;
}> {
  const baseUrl = normalizeBaseUrl(apiConfig.base_url);
  const headers = buildApiHeaders(apiConfig.api_key, apiConfig.custom_headers_json);
  log.info('Checking chat API models', {
    configName: apiConfig.name,
    provider: apiConfig.provider_type,
    baseUrl,
  });

  if (apiConfig.provider_type === 'lmstudio') {
    try {
      const nativeRes = await fetch(`${baseUrl}/api/v1/models`, {
        headers,
        signal: AbortSignal.timeout(4000),
      });
      if (nativeRes.ok) {
        const payload = (await nativeRes.json()) as {
          models?: Array<{
            key?: string;
            id?: string;
            loaded_instances?: unknown[];
            architecture?: unknown;
          }>;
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
      // Fall through to /v1/models.
    }
  }

  try {
    const compatRes = await fetch(`${baseUrl}/v1/models`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (compatRes.ok) {
      const payload = (await compatRes.json()) as { data?: Array<{ id: string }> };
      const models: LmStudioModelInfo[] = (payload.data ?? []).map((m) => ({
        id: m.id,
        state: 'loaded',
      }));
      return { ok: true, models, source: '/v1/models' };
    }

    // Generic APIs may not expose /v1/models; probe base URL directly.
    if (apiConfig.provider_type === 'generic_chat') {
      const probeRes = await fetch(baseUrl, { headers, signal: AbortSignal.timeout(4000) });
      if (probeRes.status < 500) {
        return { ok: true, models: [], source: 'base_url' };
      }
    }

    log.warn('Chat API model discovery failed with HTTP error', {
      configName: apiConfig.name,
      status: compatRes.status,
    });
    return { ok: false, models: [], error: `Chat API returned HTTP ${compatRes.status}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection failed';
    log.error('Cannot reach Chat API during model check', { baseUrl, error: err });
    return { ok: false, models: [], error: `Cannot reach Chat API at ${baseUrl}: ${msg}` };
  }
}

/** Stream or fetch chat completions from LM Studio or any generic OpenAI-style chat API. */
export async function streamChatCompletion(params: {
  apiConfig: AiApiConfig;
  messages: ChatTurnMessage[];
  onToken: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<StreamChatResult> {
  const { apiConfig, messages, onToken, signal } = params;
  const endpointUrl = buildEndpointUrl(
    apiConfig.base_url,
    apiConfig.endpoint_path || '/v1/chat/completions'
  );
  const headers = buildApiHeaders(apiConfig.api_key, apiConfig.custom_headers_json);
  const customParams = parseJsonObject(apiConfig.custom_params_json);
  const modelToUse = apiConfig.model.trim() || 'local-model';

  const body: Record<string, unknown> = {
    model: modelToUse,
    messages,
    temperature: apiConfig.temperature,
    max_tokens: apiConfig.max_tokens,
    presence_penalty: 0.45,
    frequency_penalty: 0.35,
    stream: true,
    ...customParams,
  };

  if (body.stream === true && apiConfig.provider_type === 'lmstudio' && !('stream_options' in body)) {
    body.stream_options = { include_usage: true };
  }

  const sanitizedBody = sanitizeJsonValue(body);
  const startedAt = Date.now();

  log.info('Sending Chat API completion request', {
    configName: apiConfig.name,
    provider: apiConfig.provider_type,
    endpointUrl,
    model: modelToUse,
    messageCount: messages.length,
    stream: Boolean(sanitizedBody.stream),
  });
  log.debug('Final crafted Chat API prompt payload', {
    endpointUrl,
    model: sanitizedBody.model,
    temperature: sanitizedBody.temperature,
    max_tokens: sanitizedBody.max_tokens,
    messages: sanitizedBody.messages,
  });

  const res = await fetch(endpointUrl, {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(sanitizedBody),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    log.error('Chat API returned non-OK response', {
      configName: apiConfig.name,
      endpointUrl,
      status: res.status,
      errText,
    });
    throw new Error(`${apiConfig.name} error (${res.status}): ${errText || res.statusText}`);
  }

  const contentType = res.headers.get('content-type') ?? '';
  let fullText = '';
  let promptTokens = 0;
  let completionTokens = 0;
  let resolvedModel = modelToUse;

  if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
    const jsonPayload = (await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string }; text?: string }>;
      message?: { content?: string };
      content?: string;
      response?: string;
      text?: string;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    if (jsonPayload.model) resolvedModel = jsonPayload.model;
    fullText =
      jsonPayload.choices?.[0]?.message?.content ??
      jsonPayload.choices?.[0]?.text ??
      jsonPayload.message?.content ??
      jsonPayload.content ??
      jsonPayload.response ??
      jsonPayload.text ??
      '';
    if (fullText) onToken(fullText);
    promptTokens = jsonPayload.usage?.prompt_tokens ?? 0;
    completionTokens = jsonPayload.usage?.completion_tokens ?? 0;
  } else {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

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
            choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };

          if (parsed.model) resolvedModel = parsed.model;
          const delta =
            parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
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
  }

  if (promptTokens === 0) {
    const inputChars = messages.reduce((sum, m) => sum + m.content.length, 0);
    promptTokens = Math.max(1, Math.ceil(inputChars / 4));
  }
  if (completionTokens === 0) {
    completionTokens = Math.max(1, Math.ceil(fullText.length / 4));
  }

  log.info('Chat API completion finished', {
    configName: apiConfig.name,
    model: resolvedModel,
    promptTokens,
    completionTokens,
    replyChars: fullText.length,
    durationMs: Date.now() - startedAt,
  });

  return {
    fullText,
    promptTokens,
    completionTokens,
    model: resolvedModel,
  };
}
