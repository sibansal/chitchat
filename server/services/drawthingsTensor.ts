import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import zlib from 'node:zlib';

interface FpzipModule {
  _fpzip_read_from_buffer(inputPtr: number): number;
  _fpzip_read_header(fpzPtr: number): number;
  _fpzip_read(fpzPtr: number, outputPtr: number): number;
  _fpzip_read_close(fpzPtr: number): void;
  _malloc(size: number): number;
  _free(ptr: number): void;
  HEAPU8: Uint8Array;
}

const require = createRequire(import.meta.url);
let cachedFpzipPromise: Promise<FpzipModule> | null = null;

async function getFpzip(): Promise<FpzipModule> {
  if (!cachedFpzipPromise) {
    cachedFpzipPromise = (async () => {
      const wasmPath = path.resolve(process.cwd(), 'server/fpzip/fpzip_wasm.wasm');
      const cjsPath = path.resolve(process.cwd(), 'server/fpzip/fpzip_wasm.cjs');
      const fpzipFactory = require(cjsPath) as (opts: { wasmBinary: Buffer }) => Promise<FpzipModule>;
      const wasmBinary = fs.readFileSync(wasmPath);
      return fpzipFactory({ wasmBinary });
    })();
  }
  return cachedFpzipPromise;
}

async function decompressFpzip(data: Uint8Array): Promise<Float32Array> {
  const fpzip = await getFpzip();
  let inputPtr: number | null = null;
  let fpzPtr: number | null = null;
  let outputPtr: number | null = null;

  try {
    inputPtr = fpzip._malloc(data.length);
    fpzip.HEAPU8.set(data, inputPtr);

    fpzPtr = fpzip._fpzip_read_from_buffer(inputPtr);
    if (!fpzip._fpzip_read_header(fpzPtr)) {
      throw new Error('Failed to read fpzip header.');
    }

    const [type, _prec, nx, ny, nz, nf] = new Int32Array(fpzip.HEAPU8.buffer, fpzPtr, 6);
    const elemBytes = type === 0 ? 4 : 8;
    const byteSize = nx * ny * nz * nf * elemBytes;
    outputPtr = fpzip._malloc(byteSize);

    const bytesRead = fpzip._fpzip_read(fpzPtr, outputPtr);
    if (bytesRead !== data.length) {
      throw new Error(`fpzip read ${bytesRead} of ${data.length} bytes.`);
    }

    const floats = new Float32Array(byteSize / 4);
    floats.set(new Float32Array(fpzip.HEAPU8.buffer, outputPtr, byteSize / 4));
    return floats;
  } finally {
    if (inputPtr !== null) fpzip._free(inputPtr);
    if (fpzPtr !== null) fpzip._fpzip_read_close(fpzPtr);
    if (outputPtr !== null) fpzip._free(outputPtr);
  }
}

function float16BitsToFloat32(bits: number): number {
  const sign = (bits & 0x8000) ? -1 : 1;
  const exp = (bits & 0x7c00) >> 10;
  const frac = bits & 0x03ff;
  if (exp === 0) {
    return frac === 0 ? 0 : sign * Math.pow(2, -14) * (frac / 1024);
  }
  if (exp === 31) {
    return frac === 0 ? sign * Infinity : NaN;
  }
  return sign * Math.pow(2, exp - 15) * (1 + frac / 1024);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([tag, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, tag, data, crcBuf]);
}

function encodeRgbToPng(width: number, height: number, rgb: Uint8Array): Buffer {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const dstRow = y * stride;
    raw[dstRow] = 0;
    const srcRow = y * width * 3;
    raw.set(rgb.subarray(srcRow, srcRow + width * 3), dstRow + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/** Decode standard image bytes (PNG/JPEG/WebP) OR Draw Things tensor payloads into a Data URL. */
export async function decodeDrawThingsBytesToDataUrl(buf: Buffer): Promise<string | null> {
  if (buf.length < 4) return null;

  // Check standard raster formats first.
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return `data:image/png;base64,${buf.toString('base64')}`;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  }
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) {
    return `data:image/webp;base64,${buf.toString('base64')}`;
  }

  if (buf.length <= 68) return null;

  const header = new Uint32Array(17);
  for (let i = 0; i < 17; i++) {
    header[i] = buf.readUInt32LE(i * 4);
  }
  const magic = header[0];
  const height = header[6];
  const width = header[7];
  const channels = header[8];

  if (!width || !height || (channels !== 3 && channels !== 4) || width > 4096 || height > 4096) {
    return null;
  }

  const payload = buf.subarray(68);
  let floats: Float32Array;
  if (magic === 1012247) {
    floats = await decompressFpzip(payload);
  } else {
    const count = Math.min(width * height * channels, Math.floor(payload.length / 2));
    floats = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      floats[i] = float16BitsToFloat32(payload.readUInt16LE(i * 2));
    }
  }

  const pixelCount = width * height;
  const rgb = new Uint8Array(pixelCount * 3);

  if (channels === 4) {
    // SD latent preview (4 channels) -> approximate RGB preview
    for (let i = 0; i < pixelCount; i++) {
      const base = i * 4;
      const v0 = floats[base] ?? 0;
      const v1 = floats[base + 1] ?? 0;
      const v2 = floats[base + 2] ?? 0;
      const v3 = floats[base + 3] ?? 0;
      rgb[i * 3] = clampByte(49.521 * v0 + 29.0283 * v1 - 23.9673 * v2 - 39.4981 * v3 + 99.9368);
      rgb[i * 3 + 1] = clampByte(41.1373 * v0 + 42.4951 * v1 + 24.7349 * v2 - 50.8279 * v3 + 99.8421);
      rgb[i * 3 + 2] = clampByte(40.2919 * v0 + 18.9304 * v1 + 30.0236 * v2 - 81.9976 * v3 + 99.5384);
    }
  } else {
    for (let i = 0; i < pixelCount * 3; i++) {
      rgb[i] = clampByte(((floats[i] ?? 0) + 1) * 127);
    }
  }

  const pngBuf = encodeRgbToPng(width, height, rgb);
  return `data:image/png;base64,${pngBuf.toString('base64')}`;
}
