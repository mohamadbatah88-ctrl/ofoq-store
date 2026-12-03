import { query, one, tx } from '../db.js';
import { config } from '../config.js';
import { HttpError, httpsUrl, int, str } from '../lib/errors.js';
import { rateLimiter } from '../lib/security.js';
import { createOrder, releaseOrder } from '../services/orders.js';
import * as stripe from '../services/payments/stripe.js';
import * as paymob from '../services/payments/paymob.js';

const providers = { stripe, paymob };
const orderLimit = rateLimiter({ limit: 10, windowMs: 10 * 60_000 });
const PUBLIC = `p.id, p.name_ar, p.name_en, p.image_url, p.price_minor, p.rating, p.stock,
  c.slug AS category, s.code AS store, s.name AS store_name, (s.kind='internal') AS internal`;
const FROM = `FROM products p JOIN stores s ON s.id=p.store_id AND s.is_active JOIN categories c ON c.id=p.category_id`;
// Synced prices older than a day are hidden rather than shown stale.
const FRESH = `(p.synced_at IS NULL OR p.synced_at > now() - interval '24 hours')`;
const likeEscape = (s) => s.replace(/[\\%_]/g, '\\$&');

export function buildFilters(sp) {
  const where = ['p.is_active', FRESH], params = [];
  const add = (v) => `$${params.push(v)}`;
  const q = sp.get('q')?.trim().slice(0, 100);
  if (q) for (const word of q.split(/\s+/).slice(0, 6))
    where.push(`p.search_text LIKE '%' || normalize_ar(${add(likeEscape(word))}) || '%'`);
  if (sp.get('category')) where.push(`c.slug = ${add(sp.get('category'))}`);
  if (sp.get('store')) where.push(`s.code = ${add(sp.get('store'))}`);
  if (sp.get('min')) where.push(`p.price_minor >= ${add(int(sp.get('min'), 'min'))}`);
  if (sp.get('max')) where.push(`p.price_minor <= ${add(int(sp.get('max'), 'max'))}`);
  if (sp.get('rating')) where.push(`p.rating >= ${add(int(sp.get('rating'), 'rating', { max: 5 }))}`);
  return { where: where.join(' AND '), params };
}

export default function catalog(r) {
  r.get('/api/categories', () => query('SELECT * FROM categories ORDER BY position'));
  r.get('/api/stores', () => query('SELECT code,name FROM stores WHERE is_active ORDER BY id'));

  r.get('/api/products', async ({ search }) => {
    const { where, params } = buildFilters(search);
    const order = { price_asc: 'p.price_minor ASC', price_desc: 'p.price_minor DESC', rating: 'p.rating DESC NULLS LAST' }[search.get('sort')] ?? 'p.created_at DESC';
    const page = int(search.get('page') || 1, 'page', { min: 1, max: 1000 });
    const items = await query(`SELECT ${PUBLIC} ${FROM} WHERE ${where} ORDER BY ${order}, p.id LIMIT 24 OFFSET ${(page - 1) * 24}`, params);
    const { total } = await one(`SELECT count(*) AS total ${FROM} WHERE ${where}`, params);
    return { items, page, total: Number(total) };
  });

  r.get('/api/search/suggest', async ({ search }) => {
    if ((search.get('q')?.trim().length ?? 0) < 2) return [];
    const { where, params } = buildFilters(new URLSearchParams({ q: search.get('q') }));
    return query(`SELECT p.id, p.name_ar, p.name_en ${FROM} WHERE ${where} ORDER BY p.rating DESC NULLS LAST LIMIT 6`, params);
  });

  r.post('/api/visits', async () => {
    await query(`INSERT INTO daily_visits (day,views) VALUES (current_date,1) ON CONFLICT (day) DO UPDATE SET views = daily_visits.views + 1`);
    return { ok: true };
  });

  // Affiliate redirect. The destination comes from the database and is re-checked against the allow-list.
  r.get('/api/out/:id', async ({ params, res }) => {
    const p = await one(
      `SELECT p.id, p.affiliate_url, s.allowed_hosts, s.kind FROM products p JOIN stores s ON s.id=p.store_id AND s.is_active
       WHERE p.id=$1 AND p.is_active AND ${FRESH}`, [int(params.id, 'id', { min: 1 })]);
    if (!p?.affiliate_url) throw new HttpError(404, 'not found');
    const url = new URL(httpsUrl(p.affiliate_url, 'affiliate_url', p.allowed_hosts));
    const { id } = await one('INSERT INTO affiliate_clicks (product_id) VALUES ($1) RETURNING id', [p.id]);
    // Sub-id parameter names differ per network; adjust to match your conversion reports.
    if (p.kind !== 'amazon') url.searchParams.set('subid', id);
    res.writeHead(302, { Location: url.href, 'Cache-Control': 'no-store' }).end();
  });

  r.post('/api/orders', async (ctx) => {
    if (!orderLimit(ctx.ip)) throw new HttpError(429, 'too many orders');
    const order = await tx((q) => createOrder(q, ctx.body));
    try {
      const pay = await providers[order.provider].createCheckout(order, config.appUrl);
      await query('UPDATE orders SET provider_ref=$2 WHERE id=$1', [order.id, pay.providerRef]);
      return { orderId: order.id, redirectUrl: pay.redirectUrl };
    } catch (e) {
      await tx((q) => releaseOrder(q, order.id));
      throw e;
    }
  });
}
