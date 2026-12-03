// Owner-only endpoints. Every route is registered through the requireOwner guard.
import { query, one, tx } from '../db.js';
import { config } from '../config.js';
import { HttpError, bad, int, str, httpsUrl } from '../lib/errors.js';
import { encrypt } from '../lib/security.js';
import { requireOwner } from './auth.js';
import { balances, settleWithdrawal, withdraw } from '../services/wallet.js';
import { recordConversion } from '../services/affiliate.js';
import { applyPayment, releaseOrder } from '../services/orders.js';
import { syncStore } from '../services/integrations/index.js';

const id = (v) => int(v, 'id', { min: 1 });

async function productValues(b) {
  const store = await one('SELECT * FROM stores WHERE id=$1', [id(b.storeId)]);
  if (!store) throw bad('unknown store');
  const internal = store.kind === 'internal';
  return [
    store.id, id(b.categoryId), str(b.nameAr, 'nameAr'), str(b.nameEn, 'nameEn'),
    b.description ? str(b.description, 'description', { max: 3000 }) : '',
    b.imageUrl ? httpsUrl(b.imageUrl, 'imageUrl') : null,
    int(b.priceMinor, 'priceMinor', { min: 1, max: 1e11 }),
    internal ? int(b.stock, 'stock', { max: 1e7 }) : null,
    internal ? null : httpsUrl(b.affiliateUrl, 'affiliateUrl', store.allowed_hosts),
    b.isActive !== false,
  ];
}
const COLS = 'store_id,category_id,name_ar,name_en,description,image_url,price_minor,stock,affiliate_url,is_active';

export default function admin(router) {
  const r = Object.fromEntries(['get', 'post', 'put', 'delete'].map((m) => [m, (path, h) => router[m](`/api/admin${path}`, requireOwner, h)]));

  r.get('/products', () => query('SELECT * FROM products ORDER BY id DESC LIMIT 200'));
  r.post('/products', async ({ body }) =>
    one(`INSERT INTO products (${COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, await productValues(body)));
  r.put('/products/:id', async ({ body, params }) => {
    const row = await one(`UPDATE products SET (${COLS}) = ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) WHERE id=$11 RETURNING *`,
      [...(await productValues(body)), id(params.id)]);
    if (!row) throw new HttpError(404, 'not found');
    return row;
  });
  // Soft delete keeps order history intact.
  r.delete('/products/:id', async ({ params }) => {
    if (!(await one('UPDATE products SET is_active=FALSE WHERE id=$1 RETURNING id', [id(params.id)]))) throw new HttpError(404, 'not found');
    return { ok: true };
  });

  // API keys are write-only: they are never sent back to the browser.
  r.get('/stores', () => query(`SELECT s.*, (a.store_id IS NOT NULL) AS has_keys, a.last_sync_at, a.last_error
                                FROM stores s LEFT JOIN api_settings a ON a.store_id=s.id ORDER BY s.id`));
  r.put('/stores/:id/keys', async ({ body, params }) => {
    const entries = Object.entries(body);
    if (!entries.length || entries.some(([, v]) => typeof v !== 'string' || v.length > 2000)) throw bad('keys must be strings');
    await query(`INSERT INTO api_settings (store_id,secrets_enc) VALUES ($1,$2)
                 ON CONFLICT (store_id) DO UPDATE SET secrets_enc=$2, updated_at=now()`,
      [id(params.id), encrypt(body, config.encryptionKey)]);
    return { ok: true };
  });
  r.post('/stores/:id/jobs', async ({ body, params }) => {
    await query('INSERT INTO sync_jobs (store_id,category_id,keyword) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [id(params.id), id(body.categoryId), str(body.keyword, 'keyword', { max: 100 })]);
    return { ok: true };
  });
  r.post('/stores/:id/sync', ({ params }) => syncStore(id(params.id)));
  r.put('/exchange-rates/:currency', async ({ body, params }) => {
    const rate = Number(body.rateToEgp);
    if (!/^[A-Z]{3}$/.test(params.currency) || !(rate > 0 && rate < 1e6)) throw bad('invalid rate');
    await query(`INSERT INTO exchange_rates (currency,rate_to_egp) VALUES ($1,$2)
                 ON CONFLICT (currency) DO UPDATE SET rate_to_egp=$2, updated_at=now()`, [params.currency, rate]);
    return { ok: true };
  });

  r.get('/commission-rules', () => query('SELECT * FROM commission_rules ORDER BY id'));
  r.put('/commission-rules', async ({ body }) => {
    if (!['percent', 'fixed'].includes(body.type)) throw bad('invalid type');
    return one(`INSERT INTO commission_rules (store_id,category_id,type,value) VALUES ($1,$2,$3,$4)
                ON CONFLICT (coalesce(store_id,0), coalesce(category_id,0)) DO UPDATE SET type=$3, value=$4 RETURNING *`,
      [body.storeId == null ? null : id(body.storeId), body.categoryId == null ? null : id(body.categoryId),
        body.type, int(body.value, 'value', { max: body.type === 'percent' ? 10000 : 1e11 })]);
  });

  r.post('/conversions', ({ body }) => tx((q) => recordConversion(q, body)));

  r.get('/orders', () => query('SELECT * FROM orders ORDER BY id DESC LIMIT 200'));
  // Use after refunding in the provider dashboard: reverses the commission.
  r.post('/orders/:id/refund', async ({ params }) => tx(async (q) => {
    const [o] = await q('SELECT * FROM orders WHERE id=$1', [id(params.id)]);
    if (o?.status !== 'paid') throw new HttpError(409, 'only paid orders can be refunded');
    return { result: await applyPayment(q, { provider: o.provider, providerRef: o.provider_ref, amount: Number(o.total_minor), currency: o.currency, outcome: 'refunded' }) };
  }));
  r.post('/orders/expire', async () => tx(async (q) => {
    const stale = await q(`SELECT id FROM orders WHERE status='pending' AND created_at < now() - interval '1 hour' FOR UPDATE`);
    for (const o of stale) await releaseOrder(q, o.id);
    return { expired: stale.length };
  }));

  r.get('/wallet', async () => ({
    ...(await balances(query)),
    transactions: await query('SELECT * FROM wallet_transactions ORDER BY id DESC LIMIT 100'),
    withdrawals: await query('SELECT * FROM withdrawals ORDER BY id DESC LIMIT 50'),
  }));
  r.post('/wallet/withdrawals', ({ body }) =>
    tx((q) => withdraw(q, int(body.amountMinor, 'amountMinor', { min: 1 }), str(body.destination, 'destination'))));
  r.post('/wallet/withdrawals/:id/settle', ({ body, params }) => {
    if (!['completed', 'failed'].includes(body.status)) throw bad('invalid status');
    return tx((q) => settleWithdrawal(q, id(params.id), body.status));
  });

  r.get('/stats', async () => ({
    sales: await one(`SELECT count(*) AS orders, coalesce(sum(total_minor),0) AS revenue_minor FROM orders WHERE status='paid'`),
    affiliate: await one(`SELECT (SELECT count(*) FROM affiliate_clicks) AS clicks,
                            count(*) FILTER (WHERE status='approved') AS approved_conversions FROM affiliate_conversions`),
    visits: await query('SELECT day, views FROM daily_visits ORDER BY day DESC LIMIT 30'),
    wallet: await balances(query),
  }));
}
