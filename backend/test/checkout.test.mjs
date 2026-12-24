// End-to-end tests of the checkout backend with Razorpay and Shopify mocked at the fetch layer.
// Run: npm test (from backend/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import { request } from 'node:http';

const dir = await mkdtemp(join(tmpdir(), 'mugdog-checkout-test-'));
await writeFile(join(dir, 'coupons.json'), JSON.stringify([
  { code: 'WELCOME10', type: 'percentage', value: 10, max_discount_paise: 15000, summary: '10% off', listed: true },
  { code: 'OLD', type: 'fixed_amount', value: 5000, summary: 'expired', ends_at: '2020-01-01T00:00:00Z' },
]));
Object.assign(process.env, {
  SHOPIFY_STORE_DOMAIN: 'test-shop.myshopify.com', SHOPIFY_STOREFRONT_PUBLIC_TOKEN: 'sf', SHOPIFY_ADMIN_ACCESS_TOKEN: 'shpat_test',
  RAZORPAY_KEY_ID: 'rzp_test_KEY', RAZORPAY_KEY_SECRET: 'secret', RAZORPAY_WEBHOOK_SECRET: 'whsecret', RAZORPAY_MODE: 'test',
  RAZORPAY_MAGIC_ENABLED: 'true', ORDER_LEDGER_DIR: join(dir, 'orders'), COUPONS_FILE: join(dir, 'coupons.json'),
  SHIPPING_FEE_PAISE: '4900', FREE_SHIPPING_MIN_PAISE: '99900', COD_ENABLED: 'true', COD_FEE_PAISE: '3000', RECONCILE_INTERVAL_MS: '0',
});

// ---- fake Razorpay + Shopify --------------------------------------------------
const state = { orders: new Map(), payments: new Map(), orderCreates: [], magicActive: true, shopifyDown: false, seq: 0 };
const realFetch = globalThis.fetch;
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const body = init.body ? JSON.parse(init.body) : null;
  if (u.hostname === 'api.razorpay.com') {
    const path = u.pathname.replace('/v1/', '');
    if (path === 'orders' && init.method === 'POST') {
      const id = `order_T${++state.seq}`;
      const order = { id, amount: body.amount, currency: body.currency, receipt: body.receipt, status: 'created', ...(state.magicActive ? { line_items_total: body.line_items_total } : {}), _sent: body };
      state.orders.set(id, order);
      return reply(200, order);
    }
    let m;
    if ((m = path.match(/^orders\/(order_\w+)\/payments$/))) return reply(200, { items: [...state.payments.values()].filter(p => p.order_id === m[1]) });
    if ((m = path.match(/^orders\/(order_\w+)$/))) return state.orders.has(m[1]) ? reply(200, state.orders.get(m[1])) : reply(404, {});
    if ((m = path.match(/^payments\/(pay_\w+)\/capture$/))) { const p = state.payments.get(m[1]); p.status = 'captured'; return reply(200, p); }
    if ((m = path.match(/^payments\/(pay_\w+)$/))) return state.payments.has(m[1]) ? reply(200, state.payments.get(m[1])) : reply(404, {});
    return reply(404, {});
  }
  if (u.hostname === 'test-shop.myshopify.com' && u.pathname.startsWith('/api/')) {
    return reply(200, { data: { nodes: body.variables.ids.map(id => ({
      id, title: 'Default Title', sku: 'SKU-' + id.split('/').pop(), availableForSale: !id.endsWith('/999'), weight: 350, weightUnit: 'GRAMS',
      price: { amount: '449.00', currencyCode: 'INR' }, compareAtPrice: { amount: '599.00', currencyCode: 'INR' },
      image: { url: 'https://cdn.shopify.com/mug.jpg' }, product: { handle: 'dog-mug', title: 'Dog Mug', description: 'A mug', featuredImage: null },
    })) } });
  }
  if (u.hostname === 'test-shop.myshopify.com' && u.pathname.startsWith('/admin/')) {
    if (state.shopifyDown) return reply(503, {});
    if (body.query.includes('FindOrder')) {
      const tag = body.variables.q.match(/tag:'(.+)'/)[1];
      const found = state.orderCreates.find(o => o.order.tags.includes(tag));
      return reply(200, { data: { orders: { nodes: found ? [{ id: found.id, name: found.name }] : [] } } });
    }
    const n = state.orderCreates.length + 1001;
    state.orderCreates.push({ ...body.variables, id: `gid://shopify/Order/${n}`, name: `#${n}` });
    return reply(200, { data: { orderCreate: { userErrors: [], order: { id: `gid://shopify/Order/${n}`, name: `#${n}` } } } });
  }
  return realFetch(url, init);
};

const { server, _internal } = await import('../server.js');
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

const call = async (path, { method = 'POST', body, headers = {}, raw } = {}) => {
  const res = await realFetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  return { status: res.status, body: await res.json() };
};
const sign = (orderId, paymentId) => createHmac('sha256', 'secret').update(`${orderId}|${paymentId}`).digest('hex');
const ITEM = { productHandle: 'dog-mug', variantId: 'gid://shopify/ProductVariant/111', quantity: 2 };
const ADDRESS = { name: 'Asha Rao', line1: '12 MG Road', line2: '', city: 'Bengaluru', state: 'Karnataka', zipcode: '560001', country: 'in', contact: '+919999999999' };

async function newOrder() {
  const r = await call('/api/razorpay/orders', { body: { items: [ITEM] }, headers: { origin: 'https://mugdog.in' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
function pay(orderId, { amount, method = 'upi', status = 'captured', promotions = [], shipping_fee = 0, cod_fee = 0, zipcode = '560001' }) {
  const id = `pay_P${++state.seq}`;
  state.payments.set(id, { id, order_id: orderId, amount, currency: 'INR', method, status, created_at: 1766550000 });
  Object.assign(state.orders.get(orderId), { promotions, shipping_fee, cod_fee, customer_details: { contact: '+919999999999', email: 'a@example.com', shipping_address: { ...ADDRESS, zipcode }, billing_address: { ...ADDRESS, zipcode } } });
  return id;
}

// ---- tests ---------------------------------------------------------------------
test('creates a Magic Checkout order with line_items_total and line_items from Shopify prices', async () => {
  const order = await newOrder();
  assert.equal(order.amount, 89800);
  assert.equal(order.lineItemsTotal, 89800);
  assert.equal(order.keyId, 'rzp_test_KEY');
  const sent = state.orders.get(order.id)._sent;
  assert.equal(sent.line_items_total, 89800);
  assert.deepEqual(sent.line_items[0], {
    sku: 'SKU-111', variant_id: '111', price: 59900, offer_price: 44900, quantity: 2, name: 'Dog Mug', description: 'A mug',
    image_url: 'https://cdn.shopify.com/mug.jpg', product_url: 'https://mugdog.in/products/dog-mug', weight: 350,
  });
});

test('refuses (no Standard Checkout fallback) when Razorpay does not echo line_items_total', async () => {
  state.magicActive = false;
  const r = await call('/api/razorpay/orders', { body: { items: [ITEM] } });
  state.magicActive = true;
  assert.equal(r.status, 503);
  assert.match(r.body.message, /Magic Checkout is not activated/);
});

test('rejects unavailable variants and disallowed origins', async () => {
  const r = await call('/api/razorpay/orders', { body: { items: [{ ...ITEM, variantId: 'gid://shopify/ProductVariant/999' }] } });
  assert.equal(r.status, 409);
  const o = await call('/api/razorpay/orders', { body: { items: [ITEM] }, headers: { origin: 'https://evil.example' } });
  assert.equal(o.status, 403);
});

test('shipping info API: serviceable pincode, COD, invalid pincode', async () => {
  const order = await newOrder();
  const r = await call('/api/magic/shipping-info', { method: 'POST', body: {
    order_id: 'ignored', razorpay_order_id: order.id.replace('order_', ''), contact: '+919999999999',
    addresses: [{ id: '0', zipcode: '560001', country: 'IN' }, { id: '1', zipcode: '12345', country: 'IN' }],
  } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.addresses[0].shipping_methods[0], { id: 'standard', name: 'Standard delivery', description: '', serviceable: true, shipping_fee: 4900, cod: true, cod_fee: 3000 });
  assert.equal(r.body.addresses[1].shipping_methods[0].serviceable, false);
});

test('promotions: list, apply valid, reject expired and unknown', async () => {
  const order = await newOrder();
  const receipt = (await _internal.loadOrder(order.id)).receipt;
  // Razorpay documents these calls as GET with a JSON body, which fetch() cannot send.
  const list = await new Promise((resolve, reject) => {
    const payload = JSON.stringify({ order_id: receipt });
    const req = request(base + '/api/magic/promotions', { method: 'GET', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } }, res => {
      let data = ''; res.on('data', d => { data += d; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    });
    req.on('error', reject); req.end(payload);
  });
  assert.deepEqual(list.body, { promotions: [{ code: 'WELCOME10', summary: '10% off' }] });
  const ok = await call('/api/magic/promotions/apply', { body: { order_id: receipt, code: 'welcome10' } });
  assert.deepEqual(ok.body.promotion, { reference_id: 'WELCOME10', code: 'WELCOME10', type: 'coupon', value: 8980, value_type: 'fixed_amount', description: '10% off' });
  const old = await call('/api/magic/promotions/apply', { body: { order_id: receipt, code: 'OLD' } });
  assert.equal(old.status, 400);
  assert.equal(old.body.failure_code, 'INVALID_PROMOTION');
});

test('bad signature is rejected and creates nothing', async () => {
  const order = await newOrder();
  const payId = pay(order.id, { amount: 89800 + 4900 });
  const r = await call('/api/razorpay/verify', { body: { razorpay_order_id: order.id, razorpay_payment_id: payId, razorpay_signature: 'a'.repeat(64) } });
  assert.equal(r.status, 400);
  assert.equal((await _internal.loadOrder(order.id)).status, 'created');
});

test('prepaid with coupon + shipping: verified, Shopify order created once despite duplicate verify + webhook', async () => {
  const order = await newOrder();
  const amount = 89800 - 8980 + 4900;
  const payId = pay(order.id, { amount, shipping_fee: 4900, promotions: [{ code: 'WELCOME10', value: 8980, type: 'coupon' }] });
  const before = state.orderCreates.length;
  const body = { razorpay_order_id: order.id, razorpay_payment_id: payId, razorpay_signature: sign(order.id, payId) };
  const hook = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: payId, order_id: order.id } } } });
  const [a, b, c] = await Promise.all([
    call('/api/razorpay/verify', { body }),
    call('/api/razorpay/verify', { body }),
    call('/api/razorpay/webhook', { raw: hook, headers: { 'x-razorpay-signature': createHmac('sha256', 'whsecret').update(hook).digest('hex'), 'x-razorpay-event-id': 'evt_1' } }),
  ]);
  assert.equal(a.body.status, 'confirmed');
  assert.equal(b.body.status, 'confirmed');
  assert.equal(c.status, 200);
  assert.equal(state.orderCreates.length, before + 1, 'exactly one Shopify order');
  const created = state.orderCreates.at(-1).order;
  assert.equal(created.transactions[0].amountSet.shopMoney.amount, '857.20');
  assert.equal(created.transactions[0].authorizationCode, payId);
  assert.equal(created.discountCode.itemFixedDiscountCode.amountSet.shopMoney.amount, '89.80');
  assert.equal(created.shippingLines[0].priceSet.shopMoney.amount, '49.00');
  assert.equal(created.shippingAddress.provinceCode, 'KA');
  assert.ok(created.tags.includes(`rzp-${order.id}`));
  const rec = await _internal.loadOrder(order.id);
  assert.equal(rec.payment.id, payId);
  assert.equal(rec.shopify.name, state.orderCreates.at(-1).name);
});

test('amount tampering (unknown coupon) goes to manual review, no Shopify order', async () => {
  const order = await newOrder();
  const payId = pay(order.id, { amount: 100, shipping_fee: 4900, promotions: [{ code: 'FAKE99', value: 94600 }] });
  const before = state.orderCreates.length;
  const r = await call('/api/razorpay/verify', { body: { razorpay_order_id: order.id, razorpay_payment_id: payId, razorpay_signature: sign(order.id, payId) } });
  assert.equal(r.body.status, 'review');
  assert.equal(state.orderCreates.length, before);
  assert.ok((await _internal.loadOrder(order.id)).reviewReasons.length >= 1);
});

test('failed payment is recorded and creates no Shopify order; retry then succeeds', async () => {
  const order = await newOrder();
  const failedId = pay(order.id, { amount: 89800 + 4900, status: 'failed', shipping_fee: 4900 });
  const before = state.orderCreates.length;
  const hook = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { id: failedId, order_id: order.id } } } });
  await call('/api/razorpay/webhook', { raw: hook, headers: { 'x-razorpay-signature': createHmac('sha256', 'whsecret').update(hook).digest('hex') } });
  assert.equal((await _internal.loadOrder(order.id)).status, 'failed');
  assert.equal(state.orderCreates.length, before);
  const okId = pay(order.id, { amount: 89800 + 4900, shipping_fee: 4900 });
  const r = await call('/api/razorpay/verify', { body: { razorpay_order_id: order.id, razorpay_payment_id: okId, razorpay_signature: sign(order.id, okId) } });
  assert.equal(r.body.status, 'confirmed');
  assert.equal(state.orderCreates.length, before + 1);
});

test('webhook signature is enforced and duplicate event ids are ignored', async () => {
  const hook = JSON.stringify({ event: 'payment.captured', payload: {} });
  const bad = await call('/api/razorpay/webhook', { raw: hook, headers: { 'x-razorpay-signature': 'b'.repeat(64) } });
  assert.equal(bad.status, 400);
  const sig = createHmac('sha256', 'whsecret').update(hook).digest('hex');
  const dup = await call('/api/razorpay/webhook', { raw: hook, headers: { 'x-razorpay-signature': sig, 'x-razorpay-event-id': 'evt_1' } });
  assert.equal(dup.body.duplicate, true);
});

test('COD: pending COD payment creates a PENDING Shopify order with COD fee', async () => {
  const order = await newOrder();
  const payId = pay(order.id, { amount: 89800 + 4900 + 3000, method: 'cod', status: 'pending', shipping_fee: 4900, cod_fee: 3000 });
  const hook = JSON.stringify({ event: 'order.placed', payload: { order: { entity: { id: order.id } } } });
  const r = await call('/api/razorpay/webhook', { raw: hook, headers: { 'x-razorpay-signature': createHmac('sha256', 'whsecret').update(hook).digest('hex') } });
  assert.equal(r.status, 200);
  const created = state.orderCreates.at(-1).order;
  assert.equal(created.financialStatus, 'PENDING');
  assert.equal(created.transactions, undefined);
  assert.ok(created.tags.includes('cod'));
  assert.equal(created.lineItems.at(-1).title, 'Cash on Delivery fee');
  const status = await call(`/api/razorpay/orders/${order.id}/status`, { method: 'GET' });
  assert.equal(status.body.status, 'confirmed');
  assert.equal(status.body.cod, true);
  assert.ok(payId);
});

test('Shopify outage: payment kept as processing, reconciler finishes it later without duplicates', async () => {
  const order = await newOrder();
  const payId = pay(order.id, { amount: 89800 + 4900, shipping_fee: 4900 });
  state.shopifyDown = true;
  const r = await call('/api/razorpay/verify', { body: { razorpay_order_id: order.id, razorpay_payment_id: payId, razorpay_signature: sign(order.id, payId) } });
  assert.equal(r.body.status, 'processing');
  assert.equal(r.body.verified, true);
  state.shopifyDown = false;
  const before = state.orderCreates.length;
  await _internal.reconcile();
  await _internal.reconcile();
  assert.equal(state.orderCreates.length, before + 1);
  assert.equal((await _internal.loadOrder(order.id)).shopify.name, state.orderCreates.at(-1).name);
});

test('authorized (not auto-captured) payment is captured by the server after amount check', async () => {
  const order = await newOrder();
  const payId = pay(order.id, { amount: 89800 + 4900, status: 'authorized', shipping_fee: 4900 });
  const r = await call('/api/razorpay/verify', { body: { razorpay_order_id: order.id, razorpay_payment_id: payId, razorpay_signature: sign(order.id, payId) } });
  assert.equal(r.body.status, 'confirmed');
  assert.equal(state.payments.get(payId).status, 'captured');
});
