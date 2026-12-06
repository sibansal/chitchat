import path from 'node:path';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import * as flatbuffers from 'flatbuffers';
import type { AiApiConfig } from '../types.js';
import { createLogger } from '../utils/logger.js';
import { decodeDrawThingsBytesToDataUrl } from './drawthingsTensor.js';

const log = createLogger('grpc-image');

export interface LiveImageProgressState {
  supported: boolean;
  progress: number;
  previewDataUrl: string | null;
  updatedAt: number;
}

const activeGrpcProgress = new Map<string, LiveImageProgressState>();
const PROTO_PATH = path.resolve(process.cwd(), 'server/proto/imageService.proto');

let cachedGrpcRoot: grpc.GrpcObject | null = null;

function getGrpcRoot(): grpc.GrpcObject {
  if (cachedGrpcRoot) return cachedGrpcRoot;
  const packageDef = protoLoader.loadSync(PROTO_PATH, {
    keepCase: true,
    longs: Number,
    enums: String,
    defaults: true,
    oneofs: true,
  });
  cachedGrpcRoot = grpc.loadPackageDefinition(packageDef);
  return cachedGrpcRoot;
}

export function parseGrpcTarget(baseUrl: string): { target: string; useTls: boolean } {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  const useTls = trimmed.startsWith('grpcs://') || trimmed.startsWith('https://');
  const stripped = trimmed.replace(/^(grpcs?|https?):\/\//i, '').split('/')[0];
  return {
    target: stripped || 'localhost:7859',
    useTls,
  };
}

function createCredentials(useTls: boolean): grpc.ChannelCredentials {
  return useTls ? grpc.credentials.createSsl() : grpc.credentials.createInsecure();
}

function bufferToImageDataUrl(buf: Buffer | Uint8Array | string | null | undefined): string | null {
  if (!buf) return null;
  if (typeof buf === 'string') {
    if (!buf.trim()) return null;
    return buf.startsWith('data:image/') ? buf : `data:image/png;base64,${buf}`;
  }
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.length === 0) return null;
  const isJpeg = b.length >= 2 && b[0] === 0xff && b[1] === 0xd8;
  const mime = isJpeg ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${b.toString('base64')}`;
}

export function getActiveGrpcProgress(userId: string): LiveImageProgressState | null {
  const entry = activeGrpcProgress.get(userId);
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > 120_000) {
    activeGrpcProgress.delete(userId);
    return null;
  }
  return entry;
}

export async function checkGrpcImageStatus(apiConfig: AiApiConfig): Promise<{
  ok: boolean;
  info?: unknown;
  error?: string;
}> {
  const { target, useTls } = parseGrpcTarget(apiConfig.base_url);
  const root = getGrpcRoot();
  const ServiceCtor =
    apiConfig.provider_type === 'drawthings_grpc'
      ? (root.ImageGenerationService as grpc.ServiceClientConstructor)
      : (root.GenericImageService as grpc.ServiceClientConstructor);

  const client = new ServiceCtor(target, createCredentials(useTls));

  return new Promise((resolve) => {
    const deadline = new Date(Date.now() + 3500);
    client.waitForReady(deadline, (err?: Error) => {
      if (err) {
        client.close();
        log.warn('gRPC status check failed to connect', { target, error: err.message });
        resolve({ ok: false, error: `Cannot reach gRPC server at ${target}: ${err.message}` });
        return;
      }

      if (apiConfig.provider_type === 'drawthings_grpc') {
        const dtClient = client as unknown as {
          Echo: (
            req: { name: string },
            meta: grpc.Metadata,
            cb: (e: grpc.ServiceError | null, res?: { message?: string }) => void
          ) => void;
        };
        const meta = new grpc.Metadata();
        if (apiConfig.api_key.trim()) {
          meta.set('authorization', `Bearer ${apiConfig.api_key.trim()}`);
        }
        dtClient.Echo({ name: 'chitchat' }, meta, (echoErr, reply) => {
          client.close();
          if (echoErr) {
            resolve({
              ok: true,
              info: { target, protocol: 'gRPC', note: echoErr.message },
            });
            return;
          }
          resolve({
            ok: true,
            info: { target, protocol: 'gRPC', message: reply?.message ?? 'connected' },
          });
        });
      } else {
        client.close();
        resolve({ ok: true, info: { target, protocol: 'generic_grpc' } });
      }
    });
  });
}

function buildDrawThingsConfigurationBuffer(apiConfig: AiApiConfig, modelOverride?: string): Buffer {
  const builder = new flatbuffers.Builder(256);
  const modelName = (modelOverride ?? apiConfig.model).trim();
  const modelOffset = modelName ? builder.createString(modelName) : 0;

  const startWidth = Math.max(1, Math.round((apiConfig.width || 768) / 64));
  const startHeight = Math.max(1, Math.round((apiConfig.height || 768) / 64));
  const seed = Math.floor(Math.random() * 0x7fffffff);
  const steps = Math.max(1, apiConfig.steps || 20);
  const cfgScale = apiConfig.cfg_scale || 7.0;

  builder.startObject(18);
  builder.addFieldInt64(0, BigInt(0), BigInt(0));
  builder.addFieldInt16(1, startWidth, 0);
  builder.addFieldInt16(2, startHeight, 0);
  builder.addFieldInt32(3, seed, 0);
  builder.addFieldInt32(4, steps, 0);
  builder.addFieldFloat32(5, cfgScale, 0);
  builder.addFieldFloat32(6, 1.0, 0);
  if (modelOffset) {
    builder.addFieldOffset(7, modelOffset, 0);
  }
  builder.addFieldInt8(8, 0, 0);
  builder.addFieldInt32(9, 1, 1);
  builder.addFieldInt32(10, 1, 1);
  builder.addFieldInt8(11, 0, 0);
  builder.addFieldInt16(12, 0, 0);
  builder.addFieldInt16(13, 0, 0);
  builder.addFieldFloat32(14, 0.7, 0.7);
  builder.addFieldFloat32(16, 1.5, 1.5);
  builder.addFieldInt8(17, 0, 0);
  const rootOffset = builder.endObject();
  builder.finish(rootOffset);
  return Buffer.from(builder.asUint8Array());
}

async function queryDrawThingsEcho(
  client: unknown,
  sharedSecret: string
): Promise<{
  files: string[];
  override?: unknown;
  sharedSecretMissing: boolean;
}> {
  return new Promise((resolve, reject) => {
    const dtClient = client as {
      Echo: (
        req: { name: string; sharedSecret?: string },
        cb: (
          err: grpc.ServiceError | null,
          reply?: { files?: string[]; override?: unknown; sharedSecretMissing?: boolean }
        ) => void
      ) => void;
    };
    dtClient.Echo(
      { name: 'chitchat', ...(sharedSecret ? { sharedSecret } : {}) },
      (err, reply) => {
        if (err) {
          reject(err);
          return;
        }
        resolve({
          files: reply?.files ?? [],
          override: reply?.override,
          sharedSecretMissing: Boolean(reply?.sharedSecretMissing),
        });
      }
    );
  });
}

async function resolveChunkToDataUrl(
  raw: Buffer | Uint8Array | string | null | undefined
): Promise<string | null> {
  if (!raw) return null;
  if (typeof raw === 'string') {
    return bufferToImageDataUrl(raw);
  }
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (buf.length === 0) return null;
  return (await decodeDrawThingsBytesToDataUrl(buf)) ?? bufferToImageDataUrl(buf);
}

function resolveDrawThingsModel(requested: string, files: string[]): string {
  const cleanReq = requested.trim();
  if (files.length === 0) return cleanReq;
  if (cleanReq && files.includes(cleanReq)) return cleanReq;

  const isAuxFile = (name: string) =>
    /^(vae_|clip_|t5_|umt5_|pile_t5_|siglip_)|_(clip_|vae_|lora_|controlnet_|inpaint)/i.test(name);
  const checkpoints = files.filter((f) => f.endsWith('.ckpt') && !isAuxFile(f));
  const pool = checkpoints.length > 0 ? checkpoints : files;

  if (cleanReq) {
    const lower = cleanReq.toLowerCase();
    const match =
      pool.find((f) => f.toLowerCase() === lower) ??
      pool.find((f) => f.toLowerCase().startsWith(lower)) ??
      pool.find((f) => f.toLowerCase().includes(lower));
    if (match) return match;
  }

  return pool[0] ?? cleanReq;
}

export async function generateGrpcImage(params: {
  apiConfig: AiApiConfig;
  prompt: string;
  negativePrompt: string;
  chatContext?: string;
  userId?: string;
}): Promise<{
  imageDataUrl: string;
  prompt: string;
  model: string;
}> {
  const { apiConfig, prompt, negativePrompt, chatContext, userId } = params;
  const { target, useTls } = parseGrpcTarget(apiConfig.base_url);
  const root = getGrpcRoot();
  const isDrawThings = apiConfig.provider_type === 'drawthings_grpc';
  const ServiceCtor = isDrawThings
    ? (root.ImageGenerationService as grpc.ServiceClientConstructor)
    : (root.GenericImageService as grpc.ServiceClientConstructor);

  const client = new ServiceCtor(target, createCredentials(useTls), {
    'grpc.max_receive_message_length': 32 * 1024 * 1024,
  });

  const meta = new grpc.Metadata();
  if (apiConfig.api_key.trim()) {
    meta.set('authorization', `Bearer ${apiConfig.api_key.trim()}`);
  }

  if (userId) {
    activeGrpcProgress.set(userId, {
      supported: true,
      progress: 4,
      previewDataUrl: null,
      updatedAt: Date.now(),
    });
  }

  const totalSteps = Math.max(1, apiConfig.steps || 20);

  let echoOverride: unknown;
  let fallbackModel = apiConfig.model.trim();
  if (isDrawThings) {
    try {
      const echo = await queryDrawThingsEcho(client, apiConfig.api_key.trim());
      if (echo.sharedSecretMissing) {
        if (userId) activeGrpcProgress.delete(userId);
        client.close();
        throw new Error(
          `${apiConfig.name} gRPC requires the Shared Secret in the API Key field.`
        );
      }
      echoOverride = echo.override;
      fallbackModel = resolveDrawThingsModel(fallbackModel, echo.files);
      log.info('Draw Things gRPC Echo resolved model', {
        target,
        requestedModel: apiConfig.model.trim(),
        resolvedModel: fallbackModel,
        availableFiles: echo.files.length,
      });
    } catch (echoErr) {
      if (echoErr instanceof Error && echoErr.message.includes('Shared Secret')) {
        log.warn('Draw Things gRPC missing Shared Secret', { target });
        throw echoErr;
      }
      log.debug('Draw Things gRPC Echo fell back silently', { target, error: echoErr });
    }
  }

  const startedAt = Date.now();
  log.info('Sending gRPC GenerateImage request', {
    configName: apiConfig.name,
    provider: apiConfig.provider_type,
    target,
    model: fallbackModel || apiConfig.name,
    width: apiConfig.width,
    height: apiConfig.height,
    steps: totalSteps,
  });
  log.debug('Final crafted gRPC Image Generation prompt', {
    target,
    model: fallbackModel || apiConfig.name,
    width: apiConfig.width,
    height: apiConfig.height,
    steps: totalSteps,
    cfgScale: apiConfig.cfg_scale,
    prompt,
    negativePrompt,
  });

  return new Promise((resolve, reject) => {
    let finalImageDataUrl = '';
    const imageChunks: Buffer[] = [];
    let decodeQueue = Promise.resolve();
    const stream = isDrawThings
      ? (client as unknown as { GenerateImage: (req: unknown, m: grpc.Metadata) => grpc.ClientReadableStream<Record<string, unknown>> }).GenerateImage(
          {
            scaleFactor: 1,
            hints: [],
            prompt,
            negativePrompt,
            configuration: buildDrawThingsConfigurationBuffer(apiConfig, fallbackModel),
            ...(echoOverride ? { override: echoOverride } : {}),
            user: 'chitchat',
            contents: [],
          },
          meta
        )
      : (client as unknown as { GenerateImage: (req: unknown, m: grpc.Metadata) => grpc.ClientReadableStream<Record<string, unknown>> }).GenerateImage(
          {
            prompt,
            negative_prompt: negativePrompt,
            width: apiConfig.width,
            height: apiConfig.height,
            steps: apiConfig.steps,
            cfg_scale: apiConfig.cfg_scale,
            model: apiConfig.model.trim(),
            chat_context: chatContext ?? '',
          },
          meta
        );

    stream.on('data', (chunk: Record<string, unknown>) => {
      if (typeof chunk.error === 'string' && chunk.error.trim()) {
        stream.cancel();
        if (userId) activeGrpcProgress.delete(userId);
        client.close();
        reject(new Error(chunk.error));
        return;
      }

      const rawPreview = (chunk.previewImage ?? chunk.preview_image) as
        | Buffer
        | Uint8Array
        | string
        | undefined;

      let pct = userId ? (activeGrpcProgress.get(userId)?.progress ?? 4) : 4;
      if (typeof chunk.progress === 'number' && chunk.progress > 0) {
        pct = chunk.progress <= 1 ? Math.round(chunk.progress * 100) : Math.round(chunk.progress);
      } else if (chunk.currentSignpost && typeof chunk.currentSignpost === 'object') {
        const signpost = chunk.currentSignpost as {
          sampling?: { step?: number };
          secondPassSampling?: { step?: number };
        };
        const step = signpost.sampling?.step ?? signpost.secondPassSampling?.step;
        if (typeof step === 'number') {
          pct = Math.round((step / totalSteps) * 100);
        }
      }

      if (userId) {
        activeGrpcProgress.set(userId, {
          supported: true,
          progress: Math.max(4, Math.min(98, pct)),
          previewDataUrl: activeGrpcProgress.get(userId)?.previewDataUrl ?? null,
          updatedAt: Date.now(),
        });
      }

      if (rawPreview && userId) {
        const currentPct = Math.max(4, Math.min(98, pct));
        decodeQueue = decodeQueue
          .then(async () => {
            const decodedPreview = await resolveChunkToDataUrl(rawPreview);
            if (decodedPreview && activeGrpcProgress.has(userId)) {
              const prev = activeGrpcProgress.get(userId)!;
              activeGrpcProgress.set(userId, {
                supported: true,
                progress: Math.max(prev.progress, currentPct),
                previewDataUrl: decodedPreview,
                updatedAt: Date.now(),
              });
            }
          })
          .catch(() => {});
      }

      const generatedList = chunk.generatedImages as Array<Buffer | Uint8Array> | undefined;
      if (Array.isArray(generatedList) && generatedList.length > 0) {
        for (const item of generatedList) {
          const b = Buffer.isBuffer(item) ? item : Buffer.from(item);
          if (b.length > 0) imageChunks.push(b);
        }
      } else if (chunk.image) {
        const imgRaw = chunk.image as Buffer | Uint8Array | string;
        decodeQueue = decodeQueue
          .then(async () => {
            finalImageDataUrl = (await resolveChunkToDataUrl(imgRaw)) ?? finalImageDataUrl;
          })
          .catch(() => {});
      }
    });

    stream.on('error', (err: Error) => {
      if (userId) activeGrpcProgress.delete(userId);
      client.close();
      log.error('gRPC image stream failed', {
        configName: apiConfig.name,
        target,
        error: err.message,
      });
      reject(new Error(`${apiConfig.name} gRPC error: ${err.message}`));
    });

    stream.on('end', () => {
      void decodeQueue
        .then(async () => {
          if (userId) activeGrpcProgress.delete(userId);
          client.close();
          if (!finalImageDataUrl && imageChunks.length > 0) {
            const merged = Buffer.concat(imageChunks);
            finalImageDataUrl = (await resolveChunkToDataUrl(merged)) ?? '';
          }
          if (!finalImageDataUrl) {
            log.error('gRPC image stream ended without image output', {
              configName: apiConfig.name,
              target,
            });
            reject(new Error(`${apiConfig.name} gRPC stream ended without an image.`));
            return;
          }
          log.info('gRPC image generation completed', {
            configName: apiConfig.name,
            target,
            model: fallbackModel || apiConfig.name,
            durationMs: Date.now() - startedAt,
          });
          resolve({
            imageDataUrl: finalImageDataUrl,
            prompt,
            model: fallbackModel || apiConfig.name,
          });
        })
        .catch((err) => {
          if (userId) activeGrpcProgress.delete(userId);
          client.close();
          reject(err instanceof Error ? err : new Error('Failed to decode gRPC image response.'));
        });
    });
  });
}
