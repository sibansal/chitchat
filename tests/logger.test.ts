import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogger, getLogLevel, sanitizeLogMeta } from '../server/utils/logger.js';

const originalLogLevel = process.env.LOG_LEVEL;

afterEach(() => {
  if (originalLogLevel === undefined) {
    delete process.env.LOG_LEVEL;
  } else {
    process.env.LOG_LEVEL = originalLogLevel;
  }
  vi.restoreAllMocks();
});

describe('Structured Backend Logger', () => {
  it('defaults to warn under Vitest and honors LOG_LEVEL overrides', () => {
    delete process.env.LOG_LEVEL;
    expect(getLogLevel()).toBe('warn');

    process.env.LOG_LEVEL = 'debug';
    expect(getLogLevel()).toBe('debug');
  });

  it('redacts secrets and summarizes base64 image payloads while preserving token counts', () => {
    const cleaned = sanitizeLogMeta({
      api_key: 'super-secret-key',
      token: 'jwt-secret',
      prompt_tokens: 120,
      imageDataUrl: `data:image/jpeg;base64,${'A'.repeat(200)}`,
      nested: { password: 'pw', prompt: 'Aanya at sunset cafe' },
    }) as Record<string, unknown>;

    expect(cleaned.api_key).toBe('[REDACTED]');
    expect(cleaned.token).toBe('[REDACTED]');
    expect(cleaned.prompt_tokens).toBe(120);
    expect(String(cleaned.imageDataUrl)).toMatch(/^\[data:image\/jpeg;base64 \(\d+ chars\)\]$/);
    expect((cleaned.nested as Record<string, unknown>).password).toBe('[REDACTED]');
    expect((cleaned.nested as Record<string, unknown>).prompt).toBe('Aanya at sunset cafe');
  });

  it('prints debug and info messages when LOG_LEVEL=debug', () => {
    process.env.LOG_LEVEL = 'debug';
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const log = createLogger('test-scope');

    log.debug('Crafted prompt', { prompt: 'final prompt text' });
    log.info('Request done', { status: 200 });

    expect(logSpy).toHaveBeenCalledTimes(2);
    expect(String(logSpy.mock.calls[0]?.[0])).toContain('[DEBUG] [test-scope] Crafted prompt');
    expect(String(logSpy.mock.calls[0]?.[0])).toContain('final prompt text');
    expect(String(logSpy.mock.calls[1]?.[0])).toContain('[INFO] [test-scope] Request done');
  });

  it('suppresses debug logs when LOG_LEVEL=info', () => {
    process.env.LOG_LEVEL = 'info';
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const log = createLogger('test-scope');

    log.debug('Should stay hidden', { prompt: 'hidden' });
    log.info('Visible info', { ok: true });

    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(String(logSpy.mock.calls[0]?.[0])).toContain('[INFO] [test-scope] Visible info');
  });
});
