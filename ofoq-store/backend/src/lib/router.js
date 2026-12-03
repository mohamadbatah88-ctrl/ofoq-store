import { HttpError, bad } from './errors.js';

/** Tiny Express-style router over node:http. */
export function createRouter() {
  const routes = [];
  const add = (method) => (path, ...handlers) => {
    const keys = [];
    const re = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`);
    routes.push({ method, re, keys, handlers });
  };
  return {
    get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE'),
    match(method, pathname) {
      for (const r of routes) {
        const m = r.method === method && r.re.exec(pathname);
        if (m) return { handlers: r.handlers, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]])) };
      }
      return null;
    },
  };
}

export async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > limit) throw new HttpError(413, 'payload too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export function parseJson(raw) {
  if (!raw) return {};
  let v;
  try { v = JSON.parse(raw); } catch { throw bad('invalid JSON'); }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('JSON object expected');
  return v;
}
export const parseCookies = (h = '') =>
  Object.fromEntries(h.split(';').map((p) => p.trim().split('=')).filter((p) => p.length === 2));
