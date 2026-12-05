import crypto from 'node:crypto';

/** Hash a plain password with a random 16-byte scrypt salt. */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/** Check a plain password against a stored scrypt salt:hash string. */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

/** Hash an API access token using SHA-256. */
export function hashApiToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Create a new prefixed API access token and its display prefix. */
export function createApiTokenSecret(): { rawToken: string; prefix: string; hash: string } {
  const randomPart = crypto.randomBytes(24).toString('hex');
  const rawToken = `cc_${randomPart}`;
  return {
    rawToken,
    prefix: rawToken.slice(0, 10),
    hash: hashApiToken(rawToken),
  };
}
