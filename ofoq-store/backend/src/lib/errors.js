export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (m) => new HttpError(400, m);

// Small input validators (no external dependency).
export function str(v, field, { max = 300, min = 1 } = {}) {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw bad(`invalid ${field}`);
  return v.trim();
}
export function int(v, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isSafeInteger(n) || n < min || n > max) throw bad(`invalid ${field}`);
  return n;
}
export function httpsUrl(v, field, hosts) {
  let u;
  try { u = new URL(v); } catch { throw bad(`invalid ${field}`); }
  if (u.protocol !== 'https:' || u.username || u.password) throw bad(`${field} must be a plain https URL`);
  if (hosts && !hosts.includes(u.hostname)) throw bad(`${field} host is not allowed for this store`);
  return u.href;
}
