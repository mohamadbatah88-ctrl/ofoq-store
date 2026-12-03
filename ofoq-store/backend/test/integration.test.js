// End-to-end against a real database. Needs a FRESH database with schema.sql + seed.sql:
//   TEST_DATABASE_URL=postgres://... npm test
import test from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;

test('API flows against PostgreSQL', { skip: !url && 'set TEST_DATABASE_URL' }, async (t) => {
  Object.assign(process.env, { DATABASE_URL: url, JWT_SECRET: 'j'.repeat(40), ENCRYPTION_KEY: 'e'.repeat(40),
    APP_URL: 'http://localhost:4999', STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: 'whsec_test' });
  const { createApp } = await import('../src/app.js');
  const { pool, one } = await import('../src/db.js');
  const { hashPassword, hmac } = await import('../src/lib/security.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const realFetch = globalThis.fetch;
  // Payment and store APIs are faked; everything else is real.
  globalThis.fetch = async (u, o) => {
    if (String(u).startsWith('https://api.stripe.com')) return Response.json({ id: `cs_${o.headers['Idempotency-Key']}`, url: 'https://checkout.stripe.com/x' });
    if (String(u) === 'https://feed.example.com/p.json') return Response.json([
      { id: 'N1', title: 'Blender pro', url: 'https://www.noon.com/p/1', price: 900, currency: 'EGP', rating: 4.1 },
      { id: 'N2', title: 'Blender evil', url: 'https://attacker.example/p', price: 5, currency: 'EGP' }]);
    return realFetch(u, o);
  };
  t.after(async () => { server.close(); globalThis.fetch = realFetch; await pool.end(); });

  let cookie = '', csrf = '';
  const call = async (method, path, body, headers = {}) => {
    const res = await realFetch(base + path, { method, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrf, ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, headers: res.headers, data: res.status === 302 ? null : await res.json() };
  };

  await t.test('catalogue, Arabic search and filters', async () => {
    assert.equal((await call('GET', '/api/categories')).data.length, 5);
    assert.equal((await call('GET', `/api/products?q=${encodeURIComponent('سماعه')}`)).data.total, 1);
    assert.equal((await call('GET', '/api/products?category=cars&max=30000')).data.total, 1);
    assert.equal((await call('GET', '/api/products?q=%25')).data.total, 0);
    assert.equal((await call('GET', '/api/products?min=abc')).status, 400);
    assert.equal((await call('GET', '/api/search/suggest?q=bag')).data.length, 1);
    assert.equal((await call('POST', '/api/visits', {})).status, 200);
  });

  await t.test('admin is closed to guests and customers', async () => {
    assert.equal((await call('GET', '/api/admin/stats')).status, 401);
    const reg = await call('POST', '/api/auth/register', { email: 'c@x.com', password: 'long-password-1', fullName: 'C', role: 'super_admin' });
    assert.equal(reg.data.user.role, 'customer');
    csrf = reg.data.csrfToken;
    assert.equal((await call('GET', '/api/admin/stats')).status, 403);
  });

  await t.test('owner login, CSRF, product CRUD', async () => {
    await one(`INSERT INTO users (email,password_hash,full_name,role) VALUES ('o@x.com',$1,'O','super_admin') RETURNING id`, [await hashPassword('owner-password-123')]);
    const login = await call('POST', '/api/auth/login', { email: 'o@x.com', password: 'owner-password-123' });
    csrf = login.data.csrfToken;
    const product = { storeId: 1, categoryId: 1, nameAr: 'خلاط', nameEn: 'Mixer', priceMinor: 50000, stock: 3 };
    assert.equal((await call('POST', '/api/admin/products', product, { 'X-CSRF-Token': 'nope' })).status, 403);
    assert.equal((await call('POST', '/api/admin/products', product, { Origin: 'https://evil.example' })).status, 403);
    const made = await call('POST', '/api/admin/products', product);
    assert.equal(made.status, 200);
    assert.equal((await call('PUT', `/api/admin/products/${made.data.id}`, { ...product, priceMinor: 60000 })).data.price_minor, '60000');
    assert.equal((await call('DELETE', `/api/admin/products/${made.data.id}`)).status, 200);
  });

  await t.test('order, payment webhook (idempotent), refund', async () => {
    const order = await call('POST', '/api/orders', { email: 'b@x.com', phone: '01000000000', address: 'Mansoura, Egypt', provider: 'stripe', items: [{ productId: 1, quantity: 2, price: 1 }] });
    assert.equal(order.status, 200);
    const event = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: `cs_order-${order.data.orderId}`, payment_status: 'paid', amount_total: 490000, currency: 'egp' } } });
    const ts = Math.floor(Date.now() / 1000);
    const sig = { 'Stripe-Signature': `t=${ts},v1=${hmac('sha256', 'whsec_test', `${ts}.${event}`)}` };
    assert.equal((await call('POST', '/api/webhooks/stripe', event, { 'Stripe-Signature': `t=${ts},v1=bad` })).status, 401);
    assert.equal((await call('POST', '/api/webhooks/stripe', event, sig)).data.result, 'paid');
    assert.equal((await call('POST', '/api/webhooks/stripe', event, sig)).data.result, 'duplicate');
    assert.equal((await call('GET', '/api/admin/wallet')).data.available, 24500);
    assert.equal((await one('SELECT stock FROM products WHERE id=1')).stock, 10);
    assert.equal((await call('POST', `/api/admin/orders/${order.data.orderId}/refund`, {})).data.result, 'refunded');
    assert.equal((await call('GET', '/api/admin/wallet')).data.available, 0);
    const over = await call('POST', '/api/orders', { email: 'b@x.com', phone: '01000000000', address: 'Mansoura, Egypt', provider: 'stripe', items: [{ productId: 4, quantity: 99 }] });
    assert.equal(over.status, 409);
  });

  await t.test('store keys, feed sync, affiliate redirect', async () => {
    const noon = (await call('GET', '/api/admin/stores')).data.find((s) => s.code === 'noon');
    await call('PUT', `/api/admin/stores/${noon.id}/keys`, { feedUrl: 'https://feed.example.com/p.json' });
    assert.ok(!(await one('SELECT secrets_enc FROM api_settings')).secrets_enc.includes('feed.example'));
    await call('POST', `/api/admin/stores/${noon.id}/jobs`, { categoryId: 1, keyword: 'blender' });
    assert.deepEqual((await call('POST', `/api/admin/stores/${noon.id}/sync`, {})).data, { saved: 1, skipped: 1 });
    const p = (await call('GET', '/api/products?store=noon')).data.items[0];
    const out = await call('GET', `/api/out/${p.id}`);
    assert.equal(out.status, 302);
    assert.match(out.headers.get('location'), /^https:\/\/www\.noon\.com\/p\/1\?subid=/);
  });

  await t.test('conversions: pending -> approved, withdrawals cannot overdraw', async () => {
    const conv = { storeCode: 'noon', externalRef: 'R1', saleMinor: 90000, commissionMinor: 4000, status: 'pending' };
    await call('POST', '/api/admin/conversions', conv);
    await call('POST', '/api/admin/conversions', conv);
    let w = (await call('GET', '/api/admin/wallet')).data;
    assert.deepEqual([w.pending, w.available], [4000, 0]);
    await call('POST', '/api/admin/conversions', { ...conv, status: 'approved' });
    await call('POST', '/api/admin/conversions', { ...conv, status: 'approved' });
    w = (await call('GET', '/api/admin/wallet')).data;
    assert.deepEqual([w.pending, w.available], [0, 4000]);
    const results = await Promise.all([1, 2].map(() => call('POST', '/api/admin/wallet/withdrawals', { amountMinor: 3000, destination: 'bank' })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const wd = results.find((r) => r.status === 200).data;
    await call('POST', `/api/admin/wallet/withdrawals/${wd.id}/settle`, { status: 'failed' });
    assert.equal((await call('GET', '/api/admin/wallet')).data.available, 4000);
    await assert.rejects(pool.query('DELETE FROM wallet_transactions'), /append-only/);
    assert.equal((await call('PUT', '/api/admin/commission-rules', { storeId: 4, type: 'percent', value: 700 })).status, 200);
    assert.equal((await call('GET', '/api/admin/stats')).status, 200);
  });

  await t.test('logout revokes the token', async () => {
    const old = cookie;
    await call('POST', '/api/auth/logout', {});
    cookie = old;
    assert.equal((await call('GET', '/api/admin/stats')).status, 401);
  });
});
