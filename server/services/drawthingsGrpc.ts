import path from 'node:path';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import type { AiApiConfig } from '../types.js';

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

  return new Promise((resolve, reject) => {
    let finalImageDataUrl = '';
    const stream = isDrawThings
      ? (client as unknown as { GenerateImage: (req: unknown, m: grpc.Metadata) => grpc.ClientReadableStream<Record<string, unknown>> }).GenerateImage(
          {
            prompt,
            negativePrompt,
            scaleFactor: 1,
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

      const preview = bufferToImageDataUrl(
        (chunk.previewImage ?? chunk.preview_image) as Buffer | Uint8Array | string | undefined
      );

      let pct = userId ? (activeGrpcProgress.get(userId)?.progress ?? 4) : 4;
      if (typeof chunk.progress === 'number' && chunk.progress > 0) {
        pct = chunk.progress <= 1 ? Math.round(chunk.progress * 100) : Math.round(chunk.progress);
      } else if (chunk.currentSignpost && typeof chunk.currentSignpost === 'object') {
        const signpost = chunk.currentSignpost as { sampling?: { step?: number } };
        if (typeof signpost.sampling?.step === 'number') {
          pct = Math.round((signpost.sampling.step / totalSteps) * 100);
        }
      }

      if (userId) {
        activeGrpcProgress.set(userId, {
          supported: true,
          progress: Math.max(4, Math.min(98, pct)),
          previewDataUrl: preview ?? activeGrpcProgress.get(userId)?.previewDataUrl ?? null,
          updatedAt: Date.now(),
        });
      }

      const generatedList = chunk.generatedImages as Array<Buffer | Uint8Array> | undefined;
      if (Array.isArray(generatedList) && generatedList.length > 0) {
        finalImageDataUrl = bufferToImageDataUrl(generatedList[0]) ?? finalImageDataUrl;
      } else if (chunk.image) {
        finalImageDataUrl =
          bufferToImageDataUrl(chunk.image as Buffer | Uint8Array | string) ?? finalImageDataUrl;
      }
    });

    stream.on('error', (err: Error) => {
      if (userId) activeGrpcProgress.delete(userId);
      client.close();
      reject(new Error(`${apiConfig.name} gRPC error: ${err.message}`));
    });

    stream.on('end', () => {
      if (userId) activeGrpcProgress.delete(userId);
      client.close();
      if (!finalImageDataUrl) {
        reject(new Error(`${apiConfig.name} gRPC stream ended without an image.`));
        return;
      }
      resolve({
        imageDataUrl: finalImageDataUrl,
        prompt,
        model: apiConfig.model.trim() || apiConfig.name,
      });
    });
  });
}
