import type { AiSettings, ChatMode } from '../types.js';

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** Check whether the Draw Things HTTP server is reachable on GET /. */
export async function checkDrawThingsStatus(settings: AiSettings): Promise<{
  ok: boolean;
  info?: unknown;
  error?: string;
}> {
  const baseUrl = normalizeBaseUrl(settings.draw_things_url);
  try {
    const res = await fetch(`${baseUrl}/`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      return { ok: false, error: `Draw Things returned HTTP ${res.status}` };
    }
    const info = await res.json().catch(() => ({ status: 'ok' }));
    return { ok: true, info };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection failed';
    return { ok: false, error: `Cannot reach Draw Things at ${baseUrl}: ${msg}` };
  }
}

/** Generate an image via Draw Things /sdapi/v1/txt2img endpoint. */
export async function generateDrawThingsImage(params: {
  settings: AiSettings;
  prompt: string;
  mode: ChatMode;
  negativePrompt?: string;
}): Promise<{
  imageDataUrl: string;
  prompt: string;
  model: string;
}> {
  const { settings, prompt, mode, negativePrompt } = params;
  const baseUrl = normalizeBaseUrl(settings.draw_things_url);

  const baseNeg = negativePrompt?.trim() || 'blurry, low quality, deformed, watermark, extra limbs';
  const finalNegative = mode === 'censored' ? `${baseNeg}, nsfw, nude, explicit` : baseNeg;

  const body: Record<string, unknown> = {
    prompt: prompt.trim(),
    negative_prompt: finalNegative,
    width: settings.draw_things_width,
    height: settings.draw_things_height,
    steps: settings.draw_things_steps,
    cfg_scale: settings.draw_things_cfg_scale,
    seed: -1,
  };

  if (settings.draw_things_model.trim()) {
    body.model = settings.draw_things_model.trim();
  }

  const res = await fetch(`${baseUrl}/sdapi/v1/txt2img`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Draw Things error (${res.status}): ${errText || res.statusText}`);
  }

  const payload = (await res.json()) as { images?: string[] };
  const rawImage = payload.images?.[0];
  if (!rawImage) {
    throw new Error('Draw Things returned no image data.');
  }

  const imageDataUrl = rawImage.startsWith('data:image/')
    ? rawImage
    : `data:image/png;base64,${rawImage}`;

  return {
    imageDataUrl,
    prompt: prompt.trim(),
    model: settings.draw_things_model.trim() || 'drawthings-active',
  };
}
