import test from 'node:test';
import assert from 'node:assert/strict';
import { commissionFor, pickRule } from '../src/services/commission.js';
import { decrypt, encrypt, hashPassword, hmac, signJwt, verifyJwt, verifyPassword } from '../src/lib/security.js';
import * as stripe from '../src/services/payments/stripe.js';
import * as paymob from '../src/services/payments/paymob.js';

test('commission: most specific rule wins and never exceeds the sale', () => {
  const rules = [
    { store_id: null, category_id: null, type: 'percent', value: 500 },
    { store_id: null, category_id: 3, type: 'percent', value: 800 },
    { store_id: 2, category_id: null, type: 'fixed', value: 1500 },
    { store_id: 2, category_id: 3, type: 'percent', value: 1000 },
  ];
  assert.equal(commissionFor(pickRule(rules, 1, 1), 10000), 500);
  assert.equal(commissionFor(pickRule(rules, 1, 3), 10000), 800);
  assert.equal(commissionFor(pickRule(rules, 2, 1), 10000, 2), 3000);
  assert.equal(commissionFor(pickRule(rules, 2, 3), 10000), 1000);
  assert.equal(commissionFor(rules[2], 1000), 1000);
});

test('passwords, JWT and key vault', async () => {
  const h = await hashPassword('correct horse battery');
  assert.ok(await verifyPassword('correct horse battery', h));
  assert.ok(!(await verifyPassword('wrong', h)));
  const t = signJwt({ sub: '1' }, 's'.repeat(32), 60);
  assert.equal(verifyJwt(t, 's'.repeat(32)).sub, '1');
  assert.equal(verifyJwt(t, 'x'.repeat(32)), null);
  assert.equal(verifyJwt(signJwt({}, 's'.repeat(32), -1), 's'.repeat(32)), null);
  const enc = encrypt({ k: 'v' }, 'e'.repeat(32));
  assert.deepEqual(decrypt(enc, 'e'.repeat(32)), { k: 'v' });
  assert.throws(() => decrypt(enc, 'f'.repeat(32)));
});

test('webhook signatures reject tampering and replay', () => {
  const now = 1_800_000_000, body = '{"a":1}';
  const header = `t=${now},v1=${hmac('sha256', 'whsec', `${now}.${body}`)}`;
  assert.ok(stripe.verifyWebhook(body, header, 'whsec', now));
  assert.ok(!stripe.verifyWebhook('{"a":2}', header, 'whsec', now));
  assert.ok(!stripe.verifyWebhook(body, header, 'whsec', now + 1000));
  const obj = { amount_cents: 100, order: { id: 7 }, success: true, source_data: {} };
  const sig = hmac('sha512', 'k', paymob.signingString(obj));
  assert.ok(paymob.verifyWebhook(obj, sig, 'k'));
  assert.ok(!paymob.verifyWebhook({ ...obj, amount_cents: 1 }, sig, 'k'));
});
