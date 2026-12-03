import { hmac, safeEqual } from '../../lib/security.js';
import { HttpError } from '../../lib/errors.js';

export async function createCheckout(order, appUrl) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new HttpError(503, 'Stripe is not configured');
  const form = new URLSearchParams({
    mode: 'payment',
    customer_email: order.email,
    client_reference_id: String(order.id),
    success_url: `${appUrl}/?paid=${order.id}`,
    cancel_url: `${appUrl}/?cancelled=${order.id}`,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': order.currency.toLowerCase(),
    'line_items[0][price_data][unit_amount]': String(order.total_minor),
    'line_items[0][price_data][product_data][name]': `Order #${order.id}`,
  });
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Idempotency-Key': `order-${order.id}` },
    body: form, signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  if (!res.ok) throw new HttpError(502, 'payment provider rejected the request');
  return { providerRef: data.id, redirectUrl: data.url };
}

export function verifyWebhook(raw, header, secret, nowSec = Date.now() / 1000) {
  if (!secret || !header) return false;
  const parts = header.split(',').map((p) => p.split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  if (!t || !(Math.abs(nowSec - Number(t)) <= 300)) return false;
  const expected = hmac('sha256', secret, `${t}.${raw}`);
  return parts.some(([k, v]) => k === 'v1' && safeEqual(v, expected));
}

export function toPaymentEvent(event) {
  const s = event.data?.object;
  const outcome = {
    'checkout.session.completed': s?.payment_status === 'paid' ? 'paid' : null,
    'checkout.session.async_payment_succeeded': 'paid',
    'checkout.session.async_payment_failed': 'failed',
    'checkout.session.expired': 'failed',
  }[event.type];
  // Refunds arrive on charge objects; handle them via the admin refund endpoint.
  return outcome ? { provider: 'stripe', providerRef: s.id, amount: s.amount_total, currency: s.currency, outcome } : null;
}
