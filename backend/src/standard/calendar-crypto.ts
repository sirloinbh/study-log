// Managed file. Edit it in sirloinbh/project-standards templates/google-calendar/backend/src/standard/
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

// Keeps the Google refresh token encrypted at rest and signs the OAuth `state` (#1723, from study-log#366). The key is
// CALENDAR_TOKEN_KEY: 32 random bytes, base64. Nothing here logs or returns the key or a token.
export function parseKey(text: string | undefined): Buffer | undefined {
  if (!text) return undefined;
  const key = Buffer.from(text.trim(), 'base64');
  return key.length === 32 ? key : undefined;
}

// iv (12) + auth tag (16) + ciphertext, base64.
export function encryptToken(plain: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

// Throws when the key is wrong or the text was changed.
export function decryptToken(encrypted: string, key: Buffer) {
  const raw = Buffer.from(encrypted, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

const stateLifetimeMs = 10 * 60 * 1000;

const sign = (payload: string, key: Buffer) =>
  createHmac('sha256', key).update(`calendar-state:${payload}`).digest('base64url');

// `<expiry ms>.<nonce>.<signature>`: only this server can make one, and it stops working after ten minutes. The
// signature also covers the user who started the sign-in, so the state works for that user alone (study-log#757).
export function makeState(key: Buffer, userId: string, now = Date.now()) {
  const payload = `${now + stateLifetimeMs}.${randomBytes(12).toString('base64url')}`;
  return `${payload}.${sign(`${payload}.${userId}`, key)}`;
}

export function checkState(state: string, key: Buffer, userId: string, now = Date.now()) {
  const parts = state.split('.');
  const [expires, nonce, signature] = parts;
  if (parts.length !== 3 || expires === undefined || nonce === undefined || signature === undefined)
    return false;
  const payload = `${expires}.${nonce}`;
  const expected = Buffer.from(sign(`${payload}.${userId}`, key));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(expires) > now;
}
