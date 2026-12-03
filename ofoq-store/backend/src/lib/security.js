import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export const hmac = (algo, key, data, enc = 'hex') => crypto.createHmac(algo, key).update(data).digest(enc);

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function verifyPassword(password, stored) {
  const [, salt, key] = stored.split('$');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), 64, SCRYPT);
  return safeEqual(actual.toString('base64'), key);
}

// Minimal HS256 JWT: the algorithm is fixed, so "alg" confusion is impossible.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const HEADER = b64({ alg: 'HS256', typ: 'JWT' });
export function signJwt(payload, secret, ttlSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${HEADER}.${b64({ ...payload, iat: now, exp: now + ttlSeconds, jti: crypto.randomUUID() })}`;
  return `${body}.${hmac('sha256', secret, body, 'base64url')}`;
}
export function verifyJwt(token, secret) {
  const [h, p, s, extra] = String(token || '').split('.');
  if (h !== HEADER || !p || !s || extra !== undefined) return null;
  if (!safeEqual(s, hmac('sha256', secret, `${h}.${p}`, 'base64url'))) return null;
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  return claims.exp > Date.now() / 1000 ? claims : null;
}

// CSRF token bound to the session id.
export const csrfFor = (jti, secret) => hmac('sha256', secret, `csrf:${jti}`, 'base64url');

// AES-256-GCM vault for third-party API keys.
const keyOf = (k) => crypto.createHash('sha256').update(k).digest();
export function encrypt(obj, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyOf(key), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj)), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}
export function decrypt(text, key) {
  const [iv, tag, data] = text.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', keyOf(key), iv, { authTagLength: 16 });
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(data), d.final()]).toString());
}

// Fixed-window rate limiter. In-memory: switch to Redis when running more than one instance.
export function rateLimiter({ limit, windowMs }) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset <= now) hits.delete(k); }, windowMs).unref();
  return (key) => {
    const now = Date.now();
    let e = hits.get(key);
    if (!e || e.reset <= now) hits.set(key, (e = { count: 0, reset: now + windowMs }));
    return ++e.count <= limit;
  };
}
