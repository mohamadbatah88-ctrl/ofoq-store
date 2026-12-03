// Aggregator: every adapter returns the same shape, so adding a store means adding one file.
import * as amazon from './amazon.js';
import * as aliexpress from './aliexpress.js';
import * as feed from './feed.js';
import { query, one } from '../../db.js';
import { decrypt } from '../../lib/security.js';
import { httpsUrl, HttpError } from '../../lib/errors.js';
import { config } from '../../config.js';

export const adapters = { amazon, aliexpress, feed };

export async function upsert(store, categoryId, items, rates) {
  let saved = 0, skipped = 0;
  for (const it of items) {
    try {
      const currency = String(it.currency || '').toUpperCase();
      const rate = currency === 'EGP' ? 1 : rates[currency];
      const source = Math.round(Number(it.price) * 100);
      if (!it.externalId || !it.title || !rate || !(source > 0)) throw new Error('incomplete');
      const url = httpsUrl(it.url, 'url', store.allowed_hosts);
      const image = it.image ? httpsUrl(it.image, 'image') : null;
      const rating = it.rating >= 0 && it.rating <= 5 ? it.rating : null;
      const stock = Number.isInteger(it.stock) && it.stock >= 0 ? it.stock : null;
      await query(
        `INSERT INTO products (store_id,category_id,external_id,name_ar,name_en,image_url,price_minor,source_price_minor,source_currency,stock,rating,affiliate_url,synced_at)
         VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8,$9,$10,$11,now())
         ON CONFLICT (store_id,external_id) DO UPDATE SET name_ar=EXCLUDED.name_ar, name_en=EXCLUDED.name_en,
           image_url=EXCLUDED.image_url, price_minor=EXCLUDED.price_minor, source_price_minor=EXCLUDED.source_price_minor,
           source_currency=EXCLUDED.source_currency, stock=EXCLUDED.stock, rating=EXCLUDED.rating,
           affiliate_url=EXCLUDED.affiliate_url, synced_at=now()`,
        [store.id, categoryId, it.externalId, String(it.title).slice(0, 300), image, Math.round(source * rate), source, currency, stock, rating, url]);
      saved++;
    } catch { skipped++; }
  }
  return { saved, skipped };
}

export async function syncStore(storeId) {
  const store = await one(`SELECT s.*, a.secrets_enc FROM stores s JOIN api_settings a ON a.store_id=s.id
                           WHERE s.id=$1 AND s.is_active`, [storeId]);
  if (!store || !adapters[store.kind]) throw new HttpError(409, 'store is inactive or has no API keys');
  const secrets = decrypt(store.secrets_enc, config.encryptionKey);
  const rates = Object.fromEntries((await query('SELECT * FROM exchange_rates')).map((r) => [r.currency, Number(r.rate_to_egp)]));
  const total = { saved: 0, skipped: 0 };
  try {
    for (const job of await query('SELECT * FROM sync_jobs WHERE store_id=$1 AND is_active', [storeId])) {
      const r = await upsert(store, job.category_id, await adapters[store.kind].search(secrets, job.keyword), rates);
      total.saved += r.saved; total.skipped += r.skipped;
    }
    await query('UPDATE api_settings SET last_sync_at=now(), last_error=NULL WHERE store_id=$1', [storeId]);
  } catch (e) {
    await query('UPDATE api_settings SET last_error=$2 WHERE store_id=$1', [storeId, String(e.message).slice(0, 300)]);
    throw new HttpError(502, 'sync failed; see last_error in store settings');
  }
  return total;
}
