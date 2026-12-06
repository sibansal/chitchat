import type { NextFunction, Request, Response } from 'express';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 50,
};

const SENSITIVE_KEY_RE =
  /^(api_?key|password|password_hash|token|raw_token|token_hash|authorization|secret|jwt_secret)$/i;

/** Read active log level dynamically from LOG_LEVEL or environment defaults. */
export function getLogLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.trim().toLowerCase();
  if (raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error' || raw === 'silent') {
    return raw;
  }
  if (process.env.VITEST) {
    return 'warn';
  }
  return 'debug';
}

function shouldLog(level: Exclude<LogLevel, 'silent'>): boolean {
  return LEVEL_WEIGHT[level] >= LEVEL_WEIGHT[getLogLevel()];
}

/** Redact secrets and summarize huge Base64 image blobs before writing to logs. */
export function sanitizeLogMeta(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[MaxDepth]';
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      ...(value.stack ? { stack: value.stack } : {}),
    };
  }
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') && value.includes('base64,')) {
      const header = value.slice(0, value.indexOf('base64,') + 6);
      return `[${header} (${value.length} chars)]`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogMeta(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(k) && typeof v === 'string' && v.length > 0) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogMeta(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function formatLine(
  level: Exclude<LogLevel, 'silent'>,
  scope: string,
  message: string,
  meta?: Record<string, unknown>
): string {
  const ts = new Date().toISOString();
  const base = `${ts} [${level.toUpperCase()}] [${scope}] ${message}`;
  if (!meta || Object.keys(meta).length === 0) {
    return base;
  }
  const safeMeta = sanitizeLogMeta(meta);
  const serialized = level === 'debug' ? JSON.stringify(safeMeta, null, 2) : JSON.stringify(safeMeta);
  return level === 'debug' ? `${base}\n${serialized}` : `${base} ${serialized}`;
}

export interface Logger {
  debug: (message: string, meta?: Record<string, unknown>) => void;
  info: (message: string, meta?: Record<string, unknown>) => void;
  warn: (message: string, meta?: Record<string, unknown>) => void;
  error: (message: string, meta?: Record<string, unknown>) => void;
  child: (childScope: string) => Logger;
}

/** Create a scoped structured logger backed by stdout/stderr. */
export function createLogger(scope = 'server'): Logger {
  function emit(
    level: Exclude<LogLevel, 'silent'>,
    message: string,
    meta?: Record<string, unknown>
  ): void {
    if (!shouldLog(level)) return;
    const line = formatLine(level, scope, message, meta);
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  return {
    debug: (message, meta) => emit('debug', message, meta),
    info: (message, meta) => emit('info', message, meta),
    warn: (message, meta) => emit('warn', message, meta),
    error: (message, meta) => emit('error', message, meta),
    child: (childScope) => createLogger(`${scope}:${childScope}`),
  };
}

export const logger = createLogger('chitchat');

const httpLogger = createLogger('http');

/** Express middleware that logs API request method, path, status, and duration. */
export function createRequestLoggerMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.path.startsWith('/api')) {
      next();
      return;
    }

    const startMs = Date.now();
    res.on('finish', () => {
      const durationMs = Date.now() - startMs;
      const meta = {
        method: req.method,
        path: req.originalUrl || req.path,
        status: res.statusCode,
        durationMs,
      };
      const isQuietPoll =
        req.path === '/api/chats/image-progress' || req.path === '/api/health';

      if (res.statusCode >= 500) {
        httpLogger.error(`${req.method} ${req.path} failed`, meta);
      } else if (res.statusCode >= 400) {
        httpLogger.warn(`${req.method} ${req.path} rejected`, meta);
      } else if (isQuietPoll) {
        httpLogger.debug(`${req.method} ${req.path}`, meta);
      } else {
        httpLogger.info(`${req.method} ${req.path}`, meta);
      }
    });
    next();
  };
}
