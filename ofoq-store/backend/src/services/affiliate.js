import { HttpError, bad, int, str } from '../lib/errors.js';
import { commissionFor, pickRule } from './commission.js';
import { post } from './wallet.js';

/**
 * External sales are paid out by the store, not collected by us. A reported conversion is
 * "pending" until the store approves it; only then does it become available balance.
 */
export async function recordConversion(q, body) {
  const [store] = await q(`SELECT * FROM stores WHERE code=$1 AND kind<>'internal'`, [str(body.storeCode, 'storeCode')]);
  if (!store) throw bad('unknown external store');
  const ref = str(body.externalRef, 'externalRef', { max: 100 });
  const sale = int(body.saleMinor, 'saleMinor');
  const status = body.status;
  if (!['pending', 'approved', 'rejected'].includes(status)) throw bad('invalid status');

  let click = null;
  if (body.clickId) {
    if (!/^[0-9a-f-]{36}$/i.test(body.clickId)) throw bad('invalid clickId');
    [click] = await q(`SELECT c.id, p.category_id FROM affiliate_clicks c JOIN products p ON p.id=c.product_id
                       WHERE c.id=$1 AND p.store_id=$2`, [body.clickId, store.id]);
  }
  // Serialises concurrent imports of the same report.
  await q(`SELECT id FROM wallets WHERE owner='platform' FOR UPDATE`);
  const [prev] = await q('SELECT * FROM affiliate_conversions WHERE store_id=$1 AND external_ref=$2', [store.id, ref]);
  if (prev && prev.status !== 'pending') {
    if (prev.status === status) return prev;
    throw new HttpError(409, `conversion already ${prev.status}`);
  }
  let commission;
  if (prev) commission = Number(prev.commission_minor);
  else if (body.commissionMinor !== undefined) commission = int(body.commissionMinor, 'commissionMinor', { max: sale });
  else commission = commissionFor(pickRule(await q('SELECT * FROM commission_rules'), store.id, click?.category_id ?? null), sale);

  const [row] = await q(
    `INSERT INTO affiliate_conversions (store_id,external_ref,click_id,sale_minor,commission_minor,status)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (store_id,external_ref) DO UPDATE SET status=EXCLUDED.status RETURNING *`,
    [store.id, ref, click?.id ?? null, sale, commission, status]);

  const reference = `conv:${row.id}`;
  if (!prev && status === 'pending') await post(q, { bucket: 'pending', amount: commission, kind: 'affiliate_pending', reference });
  if (prev && status !== 'pending') await post(q, { bucket: 'pending', amount: -commission, kind: 'affiliate_release', reference });
  if (status === 'approved') await post(q, { bucket: 'available', amount: commission, kind: 'affiliate_commission', reference });
  return row;
}
