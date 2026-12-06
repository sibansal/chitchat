import fs from 'node:fs';
import path from 'node:path';
import type { AiApiConfig, ChatContextRecord, ChatMode, PersonaRecord } from '../types.js';
import {
  checkGrpcImageStatus,
  generateGrpcImage,
  getActiveGrpcProgress,
} from './drawthingsGrpc.js';
import { parsePinnedFacts } from './promptBuilder.js';
import { buildApiHeaders, buildEndpointUrl, parseJsonObject } from '../utils/httpConfig.js';
import { createLogger } from '../utils/logger.js';
import { truncateSafe } from '../utils/text.js';

const log = createLogger('image-api');

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function loadPersonaAvatarBase64(avatarUrl: string): string | null {
  if (!avatarUrl) return null;
  if (avatarUrl.startsWith('data:image/')) {
    const commaIdx = avatarUrl.indexOf(',');
    return commaIdx >= 0 ? avatarUrl.slice(commaIdx + 1) : null;
  }
  if (!avatarUrl.startsWith('/avatars/')) return null;
  const localPath = path.resolve(process.cwd(), 'public', avatarUrl.replace(/^\/+/, ''));
  try {
    if (fs.existsSync(localPath)) {
      return fs.readFileSync(localPath).toString('base64');
    }
  } catch {
    // Ignore missing or unreadable local avatar files.
  }
  return null;
}

/** Check whether the configured Draw Things or generic image HTTP server is reachable. */
export async function checkImageConfigStatus(apiConfig: AiApiConfig): Promise<{
  ok: boolean;
  info?: unknown;
  error?: string;
}> {
  if (apiConfig.provider_type === 'drawthings_grpc' || apiConfig.provider_type === 'generic_grpc') {
    return checkGrpcImageStatus(apiConfig);
  }
  const baseUrl = normalizeBaseUrl(apiConfig.base_url);
  const headers = buildApiHeaders(apiConfig.api_key, apiConfig.custom_headers_json);
  try {
    const res = await fetch(`${baseUrl}/`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok && apiConfig.provider_type === 'drawthings') {
      log.warn('Draw Things HTTP status returned non-OK', { baseUrl, status: res.status });
      return { ok: false, error: `Image server returned HTTP ${res.status}` };
    }
    if (res.status >= 500) {
      log.warn('Image server status returned 5xx', { baseUrl, status: res.status });
      return { ok: false, error: `Image server returned HTTP ${res.status}` };
    }
    const info = await res.json().catch(() => ({ status: 'reachable', httpStatus: res.status }));
    log.info('Image API status check succeeded', { configName: apiConfig.name, baseUrl, status: res.status });
    return { ok: true, info };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection failed';
    log.error('Cannot reach Image API', { configName: apiConfig.name, baseUrl, error: err });
    return { ok: false, error: `Cannot reach Image API at ${baseUrl}: ${msg}` };
  }
}

/** Poll Draw Things / A1111 HTTP progress or active gRPC stream progress for live preview. */
export async function fetchImageGenerationProgress(
  apiConfig: AiApiConfig,
  userId?: string
): Promise<{
  supported: boolean;
  isGrpc: boolean;
  progress: number;
  previewDataUrl: string | null;
}> {
  if (apiConfig.provider_type === 'drawthings_grpc' || apiConfig.provider_type === 'generic_grpc') {
    const active = userId ? getActiveGrpcProgress(userId) : null;
    return active
      ? {
          supported: true,
          isGrpc: true,
          progress: active.progress,
          previewDataUrl: active.previewDataUrl,
        }
      : { supported: true, isGrpc: true, progress: 0, previewDataUrl: null };
  }
  const baseUrl = normalizeBaseUrl(apiConfig.base_url);
  const headers = buildApiHeaders(apiConfig.api_key, apiConfig.custom_headers_json);
  try {
    const res = await fetch(`${baseUrl}/sdapi/v1/progress?skip_current_image=false`, {
      headers,
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) {
      return { supported: false, isGrpc: false, progress: 0, previewDataUrl: null };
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
      isGrpc: false,
      progress: Math.max(0, Math.min(100, pct)),
      previewDataUrl: preview,
    };
  } catch {
    return { supported: false, isGrpc: false, progress: 0, previewDataUrl: null };
  }
}

/** Condense bound chat context and recent turns into a clean prompt snippet for image generation. */
export function buildImageContextSnippet(
  chatContext?: ChatContextRecord,
  recentMessages?: Array<{ role: string; content: string }>
): string {
  const parts: string[] = [];

  if (chatContext) {
    const scenario = chatContext.scenario.trim();
    if (scenario) {
      parts.push(`scene context: ${truncateSafe(scenario, 180)}`);
    }

    const facts = parsePinnedFacts(chatContext.pinned_facts_json);
    if (facts.length > 0) {
      const factList = facts
        .slice(0, 5)
        .map((f) => `${f.label}: ${f.value}`)
        .join(', ');
      parts.push(`details: ${truncateSafe(factList, 180)}`);
    }

    const notes = chatContext.reference_notes.trim();
    if (notes) {
      parts.push(`notes: ${truncateSafe(notes, 140)}`);
    }
  }

  if (recentMessages && recentMessages.length > 0) {
    const snippetTurns = recentMessages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0)
      .slice(-4)
      .map((m) => truncateSafe(m.content.replace(/\s+/g, ' ').trim(), 90));
    if (snippetTurns.length > 0) {
      parts.push(`recent chat context: ${truncateSafe(snippetTurns.join(' | '), 260)}`);
    }
  }

  return parts.join(', ');
}

/** Generate an image using Admin-configured Draw Things or generic image REST API settings. */
export async function generateConfiguredImage(params: {
  apiConfig: AiApiConfig;
  prompt: string;
  mode: ChatMode;
  persona?: PersonaRecord;
  chatContext?: ChatContextRecord;
  recentMessages?: Array<{ role: string; content: string }>;
  userId?: string;
}): Promise<{
  imageDataUrl: string;
  prompt: string;
  model: string;
}> {
  const { apiConfig, prompt, mode, persona, chatContext, recentMessages, userId } = params;
  const defaultPath =
    apiConfig.provider_type === 'drawthings' ? '/sdapi/v1/txt2img' : '/v1/images/generations';
  const endpointUrl = buildEndpointUrl(
    apiConfig.base_url,
    apiConfig.endpoint_path || defaultPath
  );
  const headers = buildApiHeaders(apiConfig.api_key, apiConfig.custom_headers_json);
  const customParams = parseJsonObject(apiConfig.custom_params_json);

  const shouldUsePersona = apiConfig.include_persona === 1 && Boolean(persona);
  const shouldKeepFaceSame = apiConfig.keep_face_same === 1 && Boolean(persona);
  const shouldUsePhiRatio = apiConfig.use_phi_beauty_ratio === 1;
  const contextSnippet = buildImageContextSnippet(chatContext, recentMessages);

  const promptParts = [prompt.trim()];
  if (contextSnippet) {
    promptParts.push(contextSnippet);
  }
  if (shouldUsePersona && persona) {
    promptParts.push(`featuring ${persona.name} (${persona.persona_gender}, ${persona.tagline})`);
  }
  if (shouldKeepFaceSame && persona) {
    const faceDesc = persona.face_description.trim();
    if (faceDesc) {
      promptParts.push(faceDesc);
    }
    promptParts.push('same person, consistent facial identity, identical face');
  }
  if (shouldUsePhiRatio) {
    promptParts.push(
      'phi 1.618 golden ratio facial proportions, balanced symmetrical facial harmony, natural photogenic bone structure'
    );
  }
  const modeAppend =
    mode === 'censored'
      ? apiConfig.prompt_append_safe.trim()
      : apiConfig.prompt_append_private.trim();
  if (modeAppend) {
    promptParts.push(modeAppend);
  }
  const finalPrompt = promptParts.join(', ');

  const modeNegative =
    mode === 'censored'
      ? apiConfig.negative_prompt_safe.trim()
      : apiConfig.negative_prompt_private.trim();
  const finalNegative =
    modeNegative ||
    apiConfig.negative_prompt.trim() ||
    (mode === 'censored'
      ? 'blurry, low quality, deformed, watermark, nsfw, nude, explicit'
      : 'blurry, low quality, deformed, watermark');

  log.info('Starting image generation', {
    configName: apiConfig.name,
    provider: apiConfig.provider_type,
    mode,
    personaId: persona?.id,
    model: apiConfig.model.trim() || apiConfig.name,
    width: apiConfig.width,
    height: apiConfig.height,
    steps: apiConfig.steps,
  });
  log.debug('Final crafted Image Generation prompt', {
    configName: apiConfig.name,
    provider: apiConfig.provider_type,
    mode,
    model: apiConfig.model.trim() || apiConfig.name,
    size: `${apiConfig.width}x${apiConfig.height}`,
    steps: apiConfig.steps,
    cfgScale: apiConfig.cfg_scale,
    keepFaceSame: shouldKeepFaceSame,
    usePhiRatio: shouldUsePhiRatio,
    finalPrompt,
    finalNegative,
  });

  if (apiConfig.provider_type === 'drawthings_grpc' || apiConfig.provider_type === 'generic_grpc') {
    return generateGrpcImage({
      apiConfig,
      prompt: finalPrompt,
      negativePrompt: finalNegative,
      chatContext: contextSnippet,
      userId,
    });
  }

  const body: Record<string, unknown> =
    apiConfig.provider_type === 'drawthings'
      ? {
          prompt: finalPrompt,
          negative_prompt: finalNegative,
          width: apiConfig.width,
          height: apiConfig.height,
          steps: apiConfig.steps,
          cfg_scale: apiConfig.cfg_scale,
          seed: -1,
          ...(apiConfig.model.trim() ? { model: apiConfig.model.trim() } : {}),
          ...customParams,
        }
      : {
          prompt: finalPrompt,
          negative_prompt: finalNegative,
          width: apiConfig.width,
          height: apiConfig.height,
          size: `${apiConfig.width}x${apiConfig.height}`,
          steps: apiConfig.steps,
          cfg_scale: apiConfig.cfg_scale,
          keep_face_same: shouldKeepFaceSame,
          use_phi_beauty_ratio: shouldUsePhiRatio,
          ...(apiConfig.model.trim() ? { model: apiConfig.model.trim() } : {}),
          ...(contextSnippet ? { chat_context: contextSnippet } : {}),
          ...(shouldUsePersona && persona
            ? {
                persona: {
                  id: persona.id,
                  name: persona.name,
                  gender: persona.persona_gender,
                  tagline: persona.tagline,
                  face_description: persona.face_description,
                },
              }
            : {}),
          ...(shouldKeepFaceSame && persona
            ? {
                face_reference_base64: loadPersonaAvatarBase64(persona.avatar_url),
              }
            : {}),
          ...customParams,
        };

  const startedAt = Date.now();
  const res = await fetch(endpointUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    log.error('HTTP image API returned error', {
      configName: apiConfig.name,
      endpointUrl,
      status: res.status,
      errText,
    });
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
      log.error('Image API response contained no image payload', { configName: apiConfig.name });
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

  log.info('HTTP image generation completed', {
    configName: apiConfig.name,
    model: apiConfig.model.trim() || apiConfig.name,
    durationMs: Date.now() - startedAt,
    outputType: contentType || 'json',
  });

  return {
    imageDataUrl,
    prompt: finalPrompt,
    model: apiConfig.model.trim() || apiConfig.name,
  };
}
