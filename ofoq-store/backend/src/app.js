import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { createRouter, parseCookies, parseJson, readBody } from './lib/router.js';
import { HttpError } from './lib/errors.js';
import { rateLimiter } from './lib/security.js';
import auth from './routes/auth.js';
import catalog from './routes/catalog.js';
import admin from './routes/admin.js';
import webhooks from './routes/webhooks.js';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
const STATIC = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'],
  '/app.css': ['app.css', 'text/css'], '/theme.js': ['theme.js', 'text/javascript'] };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'self'",
};

export function createApp() {
  const router = createRouter();
  [auth, catalog, admin, webhooks].forEach((register) => register(router));
  const globalLimit = rateLimiter({ limit: 300, windowMs: 60_000 });

  return http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v);
    if (config.production) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const send = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(data));
    try {
      const url = new URL(req.url, 'http://local');
      if (req.method === 'GET' && STATIC[url.pathname]) {
        const [file, type] = STATIC[url.pathname];
        const data = await readFile(path.join(dist, file)).catch(() => { throw new HttpError(404, 'build the frontend first'); });
        return res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` }).end(data);
      }
      const ip = (config.trustProxy && req.headers['x-forwarded-for']?.split(',').pop().trim()) || req.socket.remoteAddress;
      if (!globalLimit(ip)) throw new HttpError(429, 'rate limit exceeded');
      const route = router.match(req.method, url.pathname);
      if (!route) throw new HttpError(404, 'not found');

      const ctx = { req, res, ip, params: route.params, search: url.searchParams, cookies: parseCookies(req.headers.cookie), body: {} };
      if (req.method !== 'GET') {
        ctx.raw = await readBody(req);
        if (!url.pathname.startsWith('/api/webhooks/')) {
          // Same-origin + JSON-only blocks cross-site form posts, including on public routes.
          const origin = req.headers.origin;
          if (origin && origin !== new URL(config.appUrl).origin) throw new HttpError(403, 'cross-origin request rejected');
          if (ctx.raw && !req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'JSON only');
          ctx.body = parseJson(ctx.raw);
        }
      }
      let result;
      for (const handler of route.handlers) result = await handler(ctx);
      if (!res.headersSent) send(200, result);
    } catch (e) {
      const dbStatus = { 23505: 409, 23503: 400, 23514: 400, '22P02': 400 }[e.code];
      const status = e instanceof HttpError ? e.status : dbStatus ?? 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) send(status, { error: e instanceof HttpError ? e.message : dbStatus ? 'invalid or conflicting data' : 'internal error' });
    }
  });
}
