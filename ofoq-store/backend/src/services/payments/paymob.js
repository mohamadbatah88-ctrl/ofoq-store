import { hmac, safeEqual } from '../../lib/security.js';
import { HttpError } from '../../lib/errors.js';

export async function createCheckout(order, appUrl) {
  const { PAYMOB_SECRET_KEY: key, PAYMOB_PUBLIC_KEY: pub, PAYMOB_INTEGRATION_IDS: ids } = process.env;
  if (!key || !pub || !ids) throw new HttpError(503, 'Paymob is not configured');
  const res = await fetch('https://accept.paymob.com/v1/intention/', {
    method: 'POST',
    headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      amount: Number(order.total_minor),
      currency: order.currency,
      payment_methods: ids.split(',').map(Number),
      billing_data: { first_name: 'Customer', last_name: String(order.id), email: order.email, phone_number: order.phone },
      special_reference: `ofoq-${order.id}`,
      notification_url: `${appUrl}/api/webhooks/paymob`,
      redirection_url: `${appUrl}/?order=${order.id}`,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.intention_order_id) throw new HttpError(502, 'payment provider rejected the request');
  return {
    providerRef: String(data.intention_order_id),
    redirectUrl: `https://accept.paymob.com/unifiedcheckout/?publicKey=${encodeURIComponent(pub)}&clientSecret=${encodeURIComponent(data.client_secret)}`,
  };
}

const FIELDS = ['amount_cents', 'created_at', 'currency', 'error_occured', 'has_parent_transaction', 'id',
  'integration_id', 'is_3d_secure', 'is_auth', 'is_capture', 'is_refunded', 'is_standalone_payment', 'is_voided',
  'order.id', 'owner', 'pending', 'source_data.pan', 'source_data.sub_type', 'source_data.type', 'success'];

export const signingString = (obj) => FIELDS.map((f) => String(f.split('.').reduce((o, k) => o?.[k], obj))).join('');

export function verifyWebhook(obj, signature, secret) {
  return Boolean(secret && signature && obj) && safeEqual(hmac('sha512', secret, signingString(obj)), signature);
}

export function toPaymentEvent(obj) {
  if (obj.pending === true) return null;
  // Refund/void callbacks need manual confirmation through the admin refund endpoint.
  if (obj.is_refunded || obj.is_voided || obj.has_parent_transaction || obj.is_auth) return null;
  // Match on order.id: it is covered by the HMAC (special_reference is not).
  return { provider: 'paymob', providerRef: String(obj.order.id), amount: Number(obj.amount_cents),
    currency: obj.currency, outcome: obj.success === true ? 'paid' : 'ignored' };
}
