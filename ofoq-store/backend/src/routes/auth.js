import { config } from '../config.js';
import { one, query } from '../db.js';
import { HttpError, bad, str } from '../lib/errors.js';
import { csrfFor, hashPassword, rateLimiter, signJwt, verifyJwt, verifyPassword } from '../lib/security.js';

const loginLimit = rateLimiter({ limit: 8, windowMs: 15 * 60_000 });
const TTL = 2 * 60 * 60;
const dummyHash = hashPassword('timing-equaliser');

function startSession(ctx, user) {
  const token = signJwt({ sub: String(user.id), ver: user.token_version }, config.jwtSecret, TTL);
  ctx.res.setHeader('Set-Cookie',
    `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${TTL}${config.production ? '; Secure' : ''}`);
  return { user: { id: user.id, email: user.email, role: user.role }, csrfToken: csrfFor(verifyJwt(token, config.jwtSecret).jti, config.jwtSecret) };
}

export default function auth(r) {
  r.post('/api/auth/register', async (ctx) => {
    if (!loginLimit(`reg:${ctx.ip}`)) throw new HttpError(429, 'too many attempts');
    const email = str(ctx.body.email, 'email', { max: 200 }).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('invalid email');
    const password = str(ctx.body.password, 'password', { min: 10, max: 200 });
    // Role is never read from the request.
    const user = await one(
      `INSERT INTO users (email,password_hash,full_name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING *`,
      [email, await hashPassword(password), str(ctx.body.fullName, 'fullName', { max: 100 })]);
    if (!user) throw new HttpError(409, 'registration failed');
    return startSession(ctx, user);
  });

  r.post('/api/auth/login', async (ctx) => {
    const email = str(ctx.body.email, 'email', { max: 200 }).toLowerCase();
    const password = str(ctx.body.password, 'password', { max: 200 });
    if (!loginLimit(`ip:${ctx.ip}`) || !loginLimit(`mail:${email}`)) throw new HttpError(429, 'too many attempts');
    const user = await one('SELECT * FROM users WHERE lower(email)=$1 AND is_active', [email]);
    const ok = await verifyPassword(password, user?.password_hash ?? (await dummyHash));
    if (!user || !ok) throw new HttpError(401, 'invalid credentials');
    return startSession(ctx, user);
  });

  r.post('/api/auth/logout', requireUser, async (ctx) => {
    await query('UPDATE users SET token_version = token_version + 1 WHERE id=$1', [ctx.user.id]);
    ctx.res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    return { ok: true };
  });
}

/** Guard: valid cookie, live user, current token version, and CSRF header on writes. */
export async function requireUser(ctx) {
  const claims = verifyJwt(ctx.cookies.session, config.jwtSecret);
  if (!claims) throw new HttpError(401, 'authentication required');
  const user = await one('SELECT * FROM users WHERE id=$1 AND is_active', [claims.sub]);
  if (!user || user.token_version !== claims.ver) throw new HttpError(401, 'session expired');
  if (ctx.req.method !== 'GET' && ctx.req.headers['x-csrf-token'] !== csrfFor(claims.jti, config.jwtSecret))
    throw new HttpError(403, 'bad CSRF token');
  ctx.user = user;
}
export async function requireOwner(ctx) {
  await requireUser(ctx);
  if (ctx.user.role !== 'super_admin') throw new HttpError(403, 'owner only');
}
