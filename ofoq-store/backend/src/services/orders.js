import { HttpError, bad, int, str } from '../lib/errors.js';
import { commissionFor, pickRule } from './commission.js';
import { post } from './wallet.js';

/** Prices come from the database, never from the client. Stock is reserved immediately. */
export async function createOrder(q, body, userId = null) {
  const email = str(body.email, 'email', { max: 200 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('invalid email');
  const phone = str(body.phone, 'phone', { max: 20, min: 8 });
  const address = str(body.address, 'address', { max: 500, min: 5 });
  if (!['stripe', 'paymob'].includes(body.provider)) throw bad('invalid provider');
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 50) throw bad('invalid items');

  const wanted = new Map();
  for (const it of body.items) {
    const id = int(it?.productId, 'productId', { min: 1 });
    wanted.set(id, (wanted.get(id) ?? 0) + int(it.quantity, 'quantity', { min: 1, max: 100 }));
  }
  const rules = await q('SELECT * FROM commission_rules');
  const lines = [];
  // Sorted ids give a stable lock order and avoid deadlocks.
  for (const [id, quantity] of [...wanted].sort((a, b) => a[0] - b[0])) {
    const [p] = await q(
      `SELECT p.*, s.kind FROM products p JOIN stores s ON s.id=p.store_id
       WHERE p.id=$1 AND p.is_active FOR UPDATE OF p`, [id]);
    if (!p || p.kind !== 'internal') throw bad(`product ${id} cannot be bought here`);
    if (p.stock === null || p.stock < quantity) throw new HttpError(409, `insufficient stock for product ${id}`);
    await q('UPDATE products SET stock = stock - $2 WHERE id=$1', [id, quantity]);
    const price = Number(p.price_minor);
    lines.push({ id, quantity, price, commission: commissionFor(pickRule(rules, p.store_id, p.category_id), price, quantity) });
  }
  const total = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  const [order] = await q(
    `INSERT INTO orders (user_id,email,phone,address,total_minor,provider) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [userId, email, phone, address, total, body.provider]);
  for (const l of lines)
    await q(`INSERT INTO order_items (order_id,product_id,quantity,unit_price_minor,commission_minor) VALUES ($1,$2,$3,$4,$5)`,
      [order.id, l.id, l.quantity, l.price, l.commission]);
  return order;
}

export async function releaseOrder(q, orderId) {
  const [o] = await q(`UPDATE orders SET status='cancelled' WHERE id=$1 AND status='pending' RETURNING id`, [orderId]);
  if (o) await q(`UPDATE products p SET stock = p.stock + i.quantity FROM order_items i WHERE i.order_id=$1 AND i.product_id=p.id`, [orderId]);
}

/** Applies a verified payment event. Safe to call repeatedly with the same event. */
export async function applyPayment(q, { provider, providerRef, amount, currency, outcome }) {
  const [o] = await q('SELECT * FROM orders WHERE provider=$1 AND provider_ref=$2 FOR UPDATE', [provider, providerRef]);
  if (!o) return 'unknown_order';
  const commission = async () => Number((await q('SELECT coalesce(sum(commission_minor),0) AS c FROM order_items WHERE order_id=$1', [o.id]))[0].c);
  const matches = Number(o.total_minor) === amount && o.currency === currency.toUpperCase();

  if (outcome === 'paid') {
    if (['paid', 'refunded', 'needs_review'].includes(o.status)) return 'duplicate';
    // Wrong amount, or money arriving after the reservation was released: a human must look.
    if (!matches || o.status !== 'pending') {
      await q(`UPDATE orders SET status='needs_review' WHERE id=$1`, [o.id]);
      return 'needs_review';
    }
    await q(`UPDATE orders SET status='paid', paid_at=now() WHERE id=$1`, [o.id]);
    await post(q, { bucket: 'available', amount: await commission(), kind: 'sale_commission', reference: `order:${o.id}` });
    return 'paid';
  }
  if (outcome === 'refunded') {
    if (o.status !== 'paid') return 'ignored';
    await q(`UPDATE orders SET status='refunded' WHERE id=$1`, [o.id]);
    await post(q, { bucket: 'available', amount: -(await commission()), kind: 'refund', reference: `order:${o.id}` });
    return 'refunded';
  }
  await releaseOrder(q, o.id);
  return 'failed';
}
