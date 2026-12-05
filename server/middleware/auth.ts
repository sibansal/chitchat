import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import type { DbClient } from '../db/database.js';
import { getUserById } from '../db/queries.js';
import type { PublicUser, UserRecord } from '../types.js';
import { hashApiToken } from '../utils/crypto.js';

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
}

interface JwtPayload {
  userId: string;
}

/** Remove sensitive password hash before attaching user to request or response. */
export function toPublicUser(user: UserRecord): PublicUser {
  const { password_hash: _ignored, ...rest } = user;
  return rest;
}

/** Issue a signed JWT session token for a user. */
export function signSessionToken(userId: string): string {
  return jwt.sign({ userId }, config.jwtSecret, { expiresIn: '7d' });
}

/** Authenticate incoming requests via JWT bearer token or personal cc_ API token. */
export function createAuthMiddleware(db: DbClient) {
  async function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const authHeader = req.headers.authorization;
    const rawToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (!rawToken) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    let user: UserRecord | undefined;

    if (rawToken.startsWith('cc_')) {
      const tokenHash = hashApiToken(rawToken);
      const tokenRow = await db.queryOne<{ id: string; user_id: string; is_revoked: number }>(
        'SELECT id, user_id, is_revoked FROM api_tokens WHERE token_hash = $1',
        [tokenHash]
      );

      if (!tokenRow || tokenRow.is_revoked === 1) {
        res.status(401).json({ error: 'API token is invalid or revoked.' });
        return;
      }

      await db.execute('UPDATE api_tokens SET last_used_at = $1 WHERE id = $2', [
        new Date().toISOString(),
        tokenRow.id,
      ]);

      user = await getUserById(db, tokenRow.user_id);
    } else {
      try {
        const decoded = jwt.verify(rawToken, config.jwtSecret) as JwtPayload;
        user = await getUserById(db, decoded.userId);
      } catch {
        res.status(401).json({ error: 'Session token is invalid or expired.' });
        return;
      }
    }

    if (!user || user.is_active === 0) {
      res.status(403).json({ error: 'Account is missing or disabled.' });
      return;
    }

    req.user = toPublicUser(user);
    next();
  }

  function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    if (!req.user || req.user.role !== 'admin') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    next();
  }

  return { requireAuth, requireAdmin };
}
