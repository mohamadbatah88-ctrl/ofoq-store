// Webhooks skip CSRF and cookies: authenticity comes from the provider's signature.
import { tx } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { parseJson } from '../lib/router.js';
import { applyPayment } from '../services/orders.js';
import * as stripe from '../services/payments/stripe.js';
import * as paymob from '../services/payments/paymob.js';

const apply = async (event) =>
  ({ result: event && event.outcome !== 'ignored' ? await tx((q) => applyPayment(q, event)) : 'ignored' });

export default function webhooks(r) {
  r.post('/api/webhooks/stripe', async ({ raw, req }) => {
    if (!stripe.verifyWebhook(raw, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET))
      throw new HttpError(401, 'bad signature');
    return apply(stripe.toPaymentEvent(parseJson(raw)));
  });
  r.post('/api/webhooks/paymob', async ({ raw, search }) => {
    const { obj } = parseJson(raw);
    if (!paymob.verifyWebhook(obj, search.get('hmac'), process.env.PAYMOB_HMAC_SECRET))
      throw new HttpError(401, 'bad signature');
    return apply(paymob.toPaymentEvent(obj));
  });
}
