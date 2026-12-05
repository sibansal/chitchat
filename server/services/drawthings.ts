import type { AiApiConfig, ChatMode, PersonaRecord } from '../types.js';
import { buildApiHeaders, buildEndpointUrl, parseJsonObject } from '../utils/httpConfig.js';

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** Check whether the configured Draw Things or generic image HTTP server is reachable. */
export async function checkImageConfigStatus(apiConfig: AiApiConfig): Promise<{
  ok: boolean;
  info?: unknown;
  error?: string;
}> {
  const baseUrl = normalizeBaseUrl(apiConfig.base_url);
  const headers = buildApiHeaders(apiConfig.api_key, apiConfig.custom_headers_json);
  try {
    const res = await fetch(`${baseUrl}/`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok && apiConfig.provider_type === 'drawthings') {
      return { ok: false, error: `Image server returned HTTP ${res.status}` };
    }
    if (res.status >= 500) {
      return { ok: false, error: `Image server returned HTTP ${res.status}` };
    }
    const info = await res.json().catch(() => ({ status: 'reachable', httpStatus: res.status }));
    return { ok: true, info };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection failed';
    return { ok: false, error: `Cannot reach Image API at ${baseUrl}: ${msg}` };
  }
}

/** Poll Draw Things or A1111-compatible /sdapi/v1/progress for real-time blurred preview. */
export async function fetchImageGenerationProgress(apiConfig: AiApiConfig): Promise<{
  supported: boolean;
  progress: number;
  previewDataUrl: string | null;
}> {
  const baseUrl = normalizeBaseUrl(apiConfig.base_url);
  const headers = buildApiHeaders(apiConfig.api_key, apiConfig.custom_headers_json);
  try {
    const res = await fetch(`${baseUrl}/sdapi/v1/progress?skip_current_image=false`, {
      headers,
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) {
      return { supported: false, progress: 0, previewDataUrl: null };
    }
    const data = (await res.json()) as {
      progress?: number;
      current_image?: string | null;
    };
    const rawPct = typeof data.progress === 'number' ? data.progress : 0;
    const pct = rawPct <= 1 ? Math.round(rawPct * 100) : Math.round(rawPct);
    const preview = data.current_image
      ? data.current_image.startsWith('data:image/')
        ? data.current_image
        : `data:image/png;base64,${data.current_image}`
      : null;

    return {
      supported: true,
      progress: Math.max(0, Math.min(100, pct)),
      previewDataUrl: preview,
    };
  } catch {
    return { supported: false, progress: 0, previewDataUrl: null };
  }
}

/** Generate an image via Draw Things or any generic image REST API. */
export async function generateConfiguredImage(params: {
  apiConfig: AiApiConfig;
  prompt: string;
  mode: ChatMode;
  negativePrompt?: string;
  width?: number;
  height?: number;
  persona?: PersonaRecord;
  sendPersona?: boolean;
}): Promise<{
  imageDataUrl: string;
  prompt: string;
  model: string;
}> {
  const { apiConfig, prompt, mode, negativePrompt, width, height, persona, sendPersona } = params;
  const defaultPath =
    apiConfig.provider_type === 'drawthings' ? '/sdapi/v1/txt2img' : '/v1/images/generations';
  const endpointUrl = buildEndpointUrl(
    apiConfig.base_url,
    apiConfig.endpoint_path || defaultPath
  );
  const headers = buildApiHeaders(apiConfig.api_key, apiConfig.custom_headers_json);
  const customParams = parseJsonObject(apiConfig.custom_params_json);

  const shouldUsePersona = sendPersona ?? apiConfig.include_persona === 1;
  const finalPrompt =
    shouldUsePersona && persona
      ? `${prompt.trim()}, featuring ${persona.name} (${persona.persona_gender}, ${persona.tagline})`
      : prompt.trim();

  const baseNeg =
    negativePrompt?.trim() ||
    apiConfig.negative_prompt.trim() ||
    'blurry, low quality, deformed, watermark';
  const finalNegative = mode === 'censored' ? `${baseNeg}, nsfw, nude, explicit` : baseNeg;

  const targetWidth = width ?? apiConfig.width;
  const targetHeight = height ?? apiConfig.height;

  const body: Record<string, unknown> =
    apiConfig.provider_type === 'drawthings'
      ? {
          prompt: finalPrompt,
          negative_prompt: finalNegative,
          width: targetWidth,
          height: targetHeight,
          steps: apiConfig.steps,
          cfg_scale: apiConfig.cfg_scale,
          seed: -1,
          ...(apiConfig.model.trim() ? { model: apiConfig.model.trim() } : {}),
          ...customParams,
        }
      : {
          prompt: finalPrompt,
          negative_prompt: finalNegative,
          width: targetWidth,
          height: targetHeight,
          size: `${targetWidth}x${targetHeight}`,
          steps: apiConfig.steps,
          cfg_scale: apiConfig.cfg_scale,
          ...(apiConfig.model.trim() ? { model: apiConfig.model.trim() } : {}),
          ...(shouldUsePersona && persona
            ? {
                persona: {
                  id: persona.id,
                  name: persona.name,
                  gender: persona.persona_gender,
                  tagline: persona.tagline,
                },
              }
            : {}),
          ...customParams,
        };

  const res = await fetch(endpointUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`${apiConfig.name} error (${res.status}): ${errText || res.statusText}`);
  }

  const contentType = res.headers.get('content-type') ?? '';
  let imageDataUrl = '';

  if (contentType.startsWith('image/')) {
    const buf = Buffer.from(await res.arrayBuffer());
    imageDataUrl = `data:${contentType.split(';')[0]};base64,${buf.toString('base64')}`;
  } else {
    const payload = (await res.json()) as {
      images?: string[];
      data?: Array<{ b64_json?: string; url?: string }>;
      image?: string;
      url?: string;
    };

    const candidate =
      payload.images?.[0] ??
      payload.data?.[0]?.b64_json ??
      payload.data?.[0]?.url ??
      payload.image ??
      payload.url;

    if (!candidate) {
      throw new Error(`${apiConfig.name} returned no image data.`);
    }

    if (
      candidate.startsWith('data:image/') ||
      candidate.startsWith('http://') ||
      candidate.startsWith('https://')
    ) {
      imageDataUrl = candidate;
    } else {
      imageDataUrl = `data:image/png;base64,${candidate}`;
    }
  }

  return {
    imageDataUrl,
    prompt: finalPrompt,
    model: apiConfig.model.trim() || apiConfig.name,
  };
}
