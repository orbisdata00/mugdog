// Mugdog checkout backend: Razorpay Magic Checkout + Shopify order sync.
//
// Spec followed: https://razorpay.com/docs/payments/magic-checkout/web/
//  - Orders are created with line_items_total and line_items (without them Razorpay
//    silently serves Standard Checkout).
//  - Shipping Info, Get Promotions and Apply Promotion are merchant-hosted URLs that
//    Razorpay calls server-to-server; they are configured in the Razorpay Dashboard.
//  - After payment the backend verifies the signature, re-reads the payment and the
//    order (customer_details, promotions, shipping_fee, cod_fee) from Razorpay,
//    re-checks every amount against its own rules, and only then creates the Shopify
//    order through the Admin GraphQL API, exactly once per Razorpay order.
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
const HERE = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
function intEnv(name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0) throw Error(`Invalid ${name}`);
  return n;
}
const isTrue = value => String(value || '').trim().toLowerCase() === 'true';

const PORT = intEnv('PORT', 3100);
const HOST = env.HOST || '127.0.0.1';
const ORIGIN = (env.STOREFRONT_ORIGIN || 'https://mugdog.in').replace(/\/$/, '');
const SHOP = env.SHOPIFY_STORE_DOMAIN;
const STOREFRONT_TOKEN = env.SHOPIFY_STOREFRONT_PUBLIC_TOKEN;
const STOREFRONT_VERSION = env.SHOPIFY_API_VERSION || '2026-10';
const ADMIN_VERSION = env.SHOPIFY_ADMIN_API_VERSION || STOREFRONT_VERSION;
const ADMIN_TOKEN = env.SHOPIFY_ADMIN_ACCESS_TOKEN || '';
const ADMIN_CLIENT_ID = env.SHOPIFY_ADMIN_CLIENT_ID || '';
const ADMIN_CLIENT_SECRET = env.SHOPIFY_ADMIN_CLIENT_SECRET || '';
const KEY = env.RAZORPAY_KEY_ID;
const SECRET = env.RAZORPAY_KEY_SECRET;
const WEBHOOK_SECRET = env.RAZORPAY_WEBHOOK_SECRET;
const MODE = (env.RAZORPAY_MODE || '').trim().toLowerCase();
const MAGIC_ENABLED = isTrue(env.RAZORPAY_MAGIC_ENABLED);
const LEDGER = env.ORDER_LEDGER_DIR || join(HERE, 'orders');
const COUPONS_FILE = env.COUPONS_FILE || join(HERE, 'coupons.json');
const BLOCKED_PINCODES_FILE = env.BLOCKED_PINCODES_FILE || '';
const SHIPPING = {
  name: env.SHIPPING_METHOD_NAME || 'Standard delivery',
  description: env.SHIPPING_METHOD_DESCRIPTION || '',
  feePaise: intEnv('SHIPPING_FEE_PAISE', 0),
  freeAbovePaise: intEnv('FREE_SHIPPING_MIN_PAISE', 0),
  codEnabled: isTrue(env.COD_ENABLED),
  codFeePaise: intEnv('COD_FEE_PAISE', 0),
  codMaxPaise: intEnv('COD_MAX_ORDER_PAISE', 0),
};
const TAXES_INCLUDED = env.SHOPIFY_TAXES_INCLUDED === undefined ? true : isTrue(env.SHOPIFY_TAXES_INCLUDED);
const SEND_SHOPIFY_RECEIPT = isTrue(env.SHOPIFY_SEND_RECEIPT);
const RECONCILE_INTERVAL_MS = intEnv('RECONCILE_INTERVAL_MS', 5 * 60 * 1000);
const MAX_ITEMS = 40;

const REQUIRED = {
  SHOPIFY_STORE_DOMAIN: SHOP,
  SHOPIFY_STOREFRONT_PUBLIC_TOKEN: STOREFRONT_TOKEN,
  RAZORPAY_KEY_ID: KEY,
  RAZORPAY_KEY_SECRET: SECRET,
  RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
};
for (const [name, value] of Object.entries(REQUIRED)) if (!value) throw Error(`Missing ${name}`);
if (!/^[\w-]+\.myshopify\.com$/.test(SHOP)) throw Error('Invalid Shopify domain');
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw Error('Invalid PORT');
if (!ADMIN_TOKEN && !(ADMIN_CLIENT_ID && ADMIN_CLIENT_SECRET)) {
  throw Error('Missing Shopify Admin credentials: set SHOPIFY_ADMIN_ACCESS_TOKEN, or SHOPIFY_ADMIN_CLIENT_ID and SHOPIFY_ADMIN_CLIENT_SECRET');
}
const KEY_MODE = KEY.startsWith('rzp_live_') ? 'live' : KEY.startsWith('rzp_test_') ? 'test' : '';
if (!KEY_MODE) throw Error('RAZORPAY_KEY_ID must start with rzp_live_ or rzp_test_');
if (MODE && MODE !== KEY_MODE) throw Error(`RAZORPAY_MODE=${MODE} does not match the ${KEY_MODE} key in RAZORPAY_KEY_ID`);

for (const dir of ['', 'receipts', 'events']) await mkdir(join(LEDGER, dir), { recursive: true, mode: 0o700 });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const fail = (status, message, extra = {}) => Object.assign(Error(message), { status, ...extra });
const ORDER_ID = /^order_[A-Za-z0-9]+$/;
const PAYMENT_ID = /^pay_[A-Za-z0-9]+$/;
const RECEIPT = /^mugdog_[a-f0-9]{24}$/;

function json(res, status, data, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(data));
}
function allowedOrigin(origin) {
  return origin === ORIGIN || (ORIGIN === 'https://mugdog.in' && origin === 'https://www.mugdog.in');
}
async function readRaw(req, limit) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > limit) throw fail(413, 'Request too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
function parseJson(raw, { allowEmpty = false } = {}) {
  if (allowEmpty && raw.trim() === '') return {};
  try { return JSON.parse(raw); } catch { throw fail(400, 'Invalid JSON'); }
}
function rupees(paise) {
  const p = BigInt(paise);
  return `${p / 100n}.${String(p % 100n).padStart(2, '0')}`;
}
function pricePaise(amount) {
  if (typeof amount !== 'string' || !/^\d+(\.\d{1,2})?$/.test(amount)) throw Error('Invalid Shopify price');
  const [whole, fraction = ''] = amount.split('.');
  const n = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (n < 0n || n > 100000000n) throw Error('Invalid Shopify price');
  return Number(n);
}
function safeEqualHex(expectedHex, actualHex) {
  if (typeof actualHex !== 'string' || !/^[a-f0-9]{64}$/i.test(actualHex)) return false;
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(actualHex, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
const hmac = (secret, text) => createHmac('sha256', secret).update(text).digest('hex');

// Per-key async lock: every state change of one Razorpay order is serialised.
const locks = new Map();
async function withLock(key, fn) {
  const previous = locks.get(key) || Promise.resolve();
  let release;
  const current = new Promise(resolve => { release = resolve; });
  const tail = previous.then(() => current);
  locks.set(key, tail);
  await previous;
  try { return await fn(); } finally {
    release();
    if (locks.get(key) === tail) locks.delete(key);
  }
}

// ---------------------------------------------------------------------------
// Ledger (JSON files outside Git, mode 0600, atomic replace)
// ---------------------------------------------------------------------------
function orderPath(id) {
  if (typeof id !== 'string' || !ORDER_ID.test(id)) throw fail(400, 'Invalid order ID');
  return join(LEDGER, `${id}.json`);
}
async function writeAtomic(path, data) {
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(data, null, 1), { mode: 0o600, flag: 'wx' });
  await rename(temp, path);
}
async function createExclusive(path, data) {
  const fd = await open(path, 'wx', 0o600);
  try { await fd.writeFile(JSON.stringify(data)); } finally { await fd.close(); }
}
async function loadOrder(id) {
  try { return JSON.parse(await readFile(orderPath(id), 'utf8')); } catch (e) {
    if (e.status) throw e;
    return null;
  }
}
async function saveOrder(record) {
  record.updatedAt = new Date().toISOString();
  await writeAtomic(orderPath(record.id), record);
}
async function orderIdForReceipt(receipt) {
  if (typeof receipt !== 'string' || !RECEIPT.test(receipt)) return null;
  try { return JSON.parse(await readFile(join(LEDGER, 'receipts', `${receipt}.json`), 'utf8')).id; } catch { return null; }
}
// Razorpay sends order_id = our receipt, and razorpay_order_id without the "order_" prefix.
async function orderFromMagicRequest(input) {
  let id = null;
  if (typeof input?.razorpay_order_id === 'string' && /^[A-Za-z0-9]+$/.test(input.razorpay_order_id.replace(/^order_/, ''))) {
    id = `order_${input.razorpay_order_id.replace(/^order_/, '')}`;
  }
  if (!id) id = await orderIdForReceipt(input?.order_id);
  return id ? loadOrder(id) : null;
}

// ---------------------------------------------------------------------------
// Shopify Storefront (trusted catalog) and Admin (order creation)
// ---------------------------------------------------------------------------
async function storefront(query, variables) {
  const response = await fetch(`https://${SHOP}/api/${STOREFRONT_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': STOREFRONT_TOKEN },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Shopify catalog unavailable');
  const result = await response.json();
  if (result.errors?.length) throw Error('Shopify catalog query failed');
  return result.data;
}
const VARIANTS = `query CheckVariants($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on ProductVariant {
      id title sku availableForSale weight weightUnit
      price { amount currencyCode }
      compareAtPrice { amount currencyCode }
      image { url }
      product { handle title description featuredImage { url } }
    }
  }
}`;

let adminToken = ADMIN_TOKEN ? { value: ADMIN_TOKEN, expiresAt: Infinity } : null;
async function getAdminToken() {
  if (adminToken && adminToken.expiresAt > Date.now() + 5 * 60 * 1000) return adminToken.value;
  // Dev Dashboard apps: client credentials grant, token valid for expires_in seconds.
  const response = await fetch(`https://${SHOP}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: ADMIN_CLIENT_ID, client_secret: ADMIN_CLIENT_SECRET }),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || typeof result.access_token !== 'string') throw Error(`Shopify Admin token request failed (${response.status})`);
  adminToken = { value: result.access_token, expiresAt: Date.now() + (Number(result.expires_in) || 3600) * 1000 };
  return adminToken.value;
}
async function shopifyAdmin(query, variables) {
  const response = await fetch(`https://${SHOP}/admin/api/${ADMIN_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await getAdminToken() },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401 && !ADMIN_TOKEN) adminToken = null;
  if (!response.ok) throw Error(`Shopify Admin API returned ${response.status}`);
  const result = await response.json();
  if (result.errors?.length) throw Error(`Shopify Admin API error: ${result.errors.map(e => e.message).join('; ')}`);
  return result.data;
}

// ---------------------------------------------------------------------------
// Razorpay REST
// ---------------------------------------------------------------------------
async function razorpay(path, { method = 'GET', data } = {}) {
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${KEY}:${SECRET}`).toString('base64')}`, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(Error(`Razorpay API ${method} ${path.split('/')[0]} returned ${response.status}`), {
      razorpayDescription: typeof result?.error?.description === 'string' ? result.error.description : '',
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Pricing rules: coupons, shipping, COD (all server-side, all in paise)
// ---------------------------------------------------------------------------
async function loadCoupons() {
  let raw;
  try { raw = await readFile(COUPONS_FILE, 'utf8'); } catch { return []; }
  let list;
  try { list = JSON.parse(raw); } catch { console.error('coupons file is not valid JSON; no coupons offered'); return []; }
  if (!Array.isArray(list)) return [];
  const now = Date.now();
  return list.filter(c => c && typeof c.code === 'string' && c.active !== false
    && ['percentage', 'fixed_amount'].includes(c.type) && Number.isSafeInteger(c.value) && c.value > 0
    && (c.type !== 'percentage' || c.value <= 100)
    && (!c.starts_at || Date.parse(c.starts_at) <= now)
    && (!c.ends_at || Date.parse(c.ends_at) > now))
    .map(c => ({ ...c, code: c.code.trim().toUpperCase() }));
}
function couponDiscount(coupon, subtotal) {
  if (Number.isSafeInteger(coupon.min_subtotal_paise) && subtotal < coupon.min_subtotal_paise) return 0;
  let discount = coupon.type === 'percentage' ? Math.floor(subtotal * coupon.value / 100) : coupon.value;
  if (Number.isSafeInteger(coupon.max_discount_paise) && coupon.max_discount_paise > 0) discount = Math.min(discount, coupon.max_discount_paise);
  // Never discount below ₹1 payable.
  return Math.max(0, Math.min(discount, subtotal - 100));
}
async function blockedPincodes() {
  if (!BLOCKED_PINCODES_FILE) return new Set();
  try { return new Set((await readFile(BLOCKED_PINCODES_FILE, 'utf8')).split(/\s+/).filter(Boolean)); } catch { return new Set(); }
}
async function shippingQuote(subtotal, zipcode, country) {
  const blocked = await blockedPincodes();
  const serviceable = String(country || '').toUpperCase() === 'IN' && /^[1-9]\d{5}$/.test(String(zipcode || '')) && !blocked.has(String(zipcode));
  const fee = SHIPPING.freeAbovePaise > 0 && subtotal >= SHIPPING.freeAbovePaise ? 0 : SHIPPING.feePaise;
  const cod = serviceable && SHIPPING.codEnabled && (SHIPPING.codMaxPaise === 0 || subtotal <= SHIPPING.codMaxPaise);
  return { serviceable, shipping_fee: serviceable ? fee : 0, cod, cod_fee: cod ? SHIPPING.codFeePaise : 0 };
}

// ---------------------------------------------------------------------------
// Order creation (Magic Checkout order with line items)
// ---------------------------------------------------------------------------
function variantNumericId(gid) { return gid.split('/').pop(); }
function weightGrams(variant) {
  const w = Number(variant.weight);
  if (!Number.isFinite(w) || w <= 0) return undefined;
  const factor = { GRAMS: 1, KILOGRAMS: 1000, OUNCES: 28.3495, POUNDS: 453.592 }[variant.weightUnit] || 0;
  return factor ? Math.round(w * factor) : undefined;
}

async function makeOrder(input) {
  if (!MAGIC_ENABLED) {
    throw fail(503, 'Razorpay Magic Checkout is not enabled on the checkout server (RAZORPAY_MAGIC_ENABLED). Checkout is unavailable.');
  }
  if (!Array.isArray(input?.items) || input.items.length < 1 || input.items.length > MAX_ITEMS) throw fail(400, 'Invalid cart');
  const items = input.items.map(it => {
    if (typeof it?.productHandle !== 'string' || !/^[a-z0-9][a-z0-9-]{0,254}$/.test(it.productHandle)
      || typeof it.variantId !== 'string' || !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(it.variantId)
      || !Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 20) throw fail(400, 'Invalid cart item');
    return { productHandle: it.productHandle, variantId: it.variantId, quantity: it.quantity };
  });
  if (new Set(items.map(x => x.variantId)).size !== items.length) throw fail(400, 'Duplicate variants');

  const catalog = await storefront(VARIANTS, { ids: items.map(x => x.variantId) });
  const byId = new Map((catalog?.nodes || []).filter(Boolean).map(x => [x.id, x]));
  let subtotal = 0;
  const lineItems = [];
  const ledgerItems = [];
  for (const it of items) {
    const v = byId.get(it.variantId);
    if (!v || !v.availableForSale || v.product?.handle !== it.productHandle || v.price?.currencyCode !== 'INR') {
      throw fail(409, 'Some cart items are no longer available. Please review your cart.');
    }
    const offer = pricePaise(v.price.amount);
    if (offer <= 0) throw fail(409, 'A cart item has no valid price.');
    const compare = v.compareAtPrice?.currencyCode === 'INR' ? pricePaise(v.compareAtPrice.amount) : 0;
    const price = compare > offer ? compare : offer;
    const name = v.title && v.title !== 'Default Title' ? `${v.product.title} - ${v.title}` : v.product.title;
    const description = (v.product.description || name).replace(/\s+/g, ' ').trim().slice(0, 250) || name;
    const image = v.image?.url || v.product.featuredImage?.url || `${ORIGIN}/mugdog-logo.png`;
    const grams = weightGrams(v);
    lineItems.push({
      sku: v.sku || variantNumericId(v.id),
      variant_id: variantNumericId(v.id),
      price,
      offer_price: offer,
      quantity: it.quantity,
      name: name.slice(0, 250),
      description,
      image_url: image,
      product_url: `${ORIGIN}/products/${it.productHandle}`,
      ...(grams ? { weight: grams } : {}),
    });
    ledgerItems.push({ ...it, unitPaise: offer, name, sku: v.sku || '' });
    subtotal += offer * it.quantity;
  }
  if (!Number.isSafeInteger(subtotal) || subtotal < 100 || subtotal > 100000000) throw fail(400, 'Invalid order total');

  const receipt = `mugdog_${randomUUID().replace(/-/g, '').slice(0, 24)}`;
  let order;
  try {
    order = await razorpay('orders', {
      method: 'POST',
      data: { amount: subtotal, currency: 'INR', receipt, line_items_total: subtotal, line_items: lineItems, notes: { store: 'mugdog' } },
    });
  } catch (e) {
    console.error('Razorpay order creation failed:', e.message, e.razorpayDescription || '');
    throw fail(502, e.razorpayDescription
      ? `Razorpay could not create a Magic Checkout order: ${e.razorpayDescription}`
      : 'Razorpay could not create the checkout order. Please try again.');
  }
  if (!ORDER_ID.test(order.id || '') || order.amount !== subtotal || order.currency !== 'INR') throw Error('Unexpected payment provider order');
  // Razorpay echoes line_items_total only on Magic Checkout orders. If it is missing, the
  // order would open as Standard Checkout: refuse instead of silently degrading.
  if (order.line_items_total !== subtotal) {
    console.error(`Razorpay order ${order.id} has no line_items_total: Magic Checkout is not active on this account/key`);
    throw fail(503, 'Razorpay Magic Checkout is not activated for this Razorpay account. Checkout is unavailable until Razorpay enables it.');
  }

  const now = new Date().toISOString();
  const record = {
    id: order.id, receipt, amount: subtotal, currency: 'INR', lineItemsTotal: subtotal, items: ledgerItems,
    keyMode: KEY_MODE, status: 'created', createdAt: now, updatedAt: now, attempts: [], payment: null, shopify: null,
  };
  await createExclusive(orderPath(order.id), record);
  await createExclusive(join(LEDGER, 'receipts', `${receipt}.json`), { id: order.id });
  return { id: order.id, amount: subtotal, currency: 'INR', lineItemsTotal: subtotal, keyId: KEY };
}

// ---------------------------------------------------------------------------
// Magic Checkout merchant APIs (called by Razorpay servers, no browser Origin)
// ---------------------------------------------------------------------------
async function shippingInfo(input) {
  const record = await orderFromMagicRequest(input);
  if (!record) throw fail(404, 'Unknown order');
  if (!Array.isArray(input.addresses) || input.addresses.length > 50) throw fail(400, 'Invalid addresses');
  const addresses = [];
  for (const address of input.addresses) {
    const quote = await shippingQuote(record.lineItemsTotal, address?.zipcode, address?.country);
    addresses.push({
      id: String(address?.id ?? ''),
      zipcode: String(address?.zipcode ?? ''),
      country: String(address?.country ?? ''),
      shipping_methods: [{
        id: 'standard',
        name: SHIPPING.name,
        description: SHIPPING.description,
        serviceable: quote.serviceable,
        shipping_fee: quote.shipping_fee,
        cod: quote.cod,
        cod_fee: quote.cod_fee,
      }],
    });
  }
  return { addresses };
}
async function getPromotions(input) {
  const record = await orderFromMagicRequest(input);
  if (!record) throw fail(404, 'Unknown order');
  const coupons = await loadCoupons();
  return {
    promotions: coupons
      .filter(c => c.listed !== false && couponDiscount(c, record.lineItemsTotal) > 0)
      .map(c => ({ code: c.code, summary: String(c.summary || c.code).slice(0, 100), ...(c.description ? { description: String(c.description) } : {}) })),
  };
}
async function applyPromotion(input) {
  const record = await orderFromMagicRequest(input);
  if (!record) throw fail(404, 'Unknown order');
  const code = typeof input.code === 'string' ? input.code.trim().toUpperCase() : '';
  const coupon = (await loadCoupons()).find(c => c.code === code);
  if (!coupon) return { status: 400, body: { failure_code: 'INVALID_PROMOTION', failure_reason: 'This coupon code is not valid.' } };
  const discount = couponDiscount(coupon, record.lineItemsTotal);
  if (discount <= 0) {
    return { status: 400, body: { failure_code: 'REQUIREMENT_NOT_MET', failure_reason: coupon.min_subtotal_paise ? `Add items worth ₹${rupees(coupon.min_subtotal_paise)} to use this coupon.` : 'This coupon does not apply to your cart.' } };
  }
  return {
    status: 200,
    body: { promotion: { reference_id: coupon.code, code: coupon.code, type: 'coupon', value: discount, value_type: 'fixed_amount', description: String(coupon.summary || coupon.code) } },
  };
}

// ---------------------------------------------------------------------------
// Finalisation: verify a payment against our own rules, then sync to Shopify once
// ---------------------------------------------------------------------------
function publicView(record) {
  const status = record.shopify?.id ? 'confirmed'
    : record.status === 'review_required' ? 'review'
      : ['paid', 'cod_placed'].includes(record.status) ? 'processing'
        : record.status === 'failed' ? 'failed' : 'pending';
  return {
    orderId: record.id,
    status,
    paymentMethod: record.payment?.method || null,
    cod: record.payment?.method === 'cod',
    shopifyOrderName: record.shopify?.name || null,
  };
}
function isAccepted(payment) {
  return (payment.method === 'cod' && payment.status === 'pending') || (payment.method !== 'cod' && payment.status === 'captured');
}
async function pickPayment(orderId) {
  const list = await razorpay(`orders/${encodeURIComponent(orderId)}/payments`);
  const items = Array.isArray(list?.items) ? list.items : [];
  return items.find(p => p.method !== 'cod' && p.status === 'captured')
    || items.find(p => p.method === 'cod' && p.status === 'pending')
    || items.find(p => p.status === 'authorized')
    || items.find(p => p.status === 'failed')
    || null;
}

async function checkAmounts(record, rzpOrder, payment) {
  const reasons = [];
  const subtotal = record.lineItemsTotal;
  const promotions = Array.isArray(rzpOrder.promotions) ? rzpOrder.promotions : [];
  let discount = 0;
  let couponCode = null;
  if (promotions.length > 1) reasons.push('more than one promotion applied');
  if (promotions.length) {
    couponCode = String(promotions[0].code || '').trim().toUpperCase();
    const coupon = (await loadCoupons()).find(c => c.code === couponCode);
    if (!coupon) reasons.push(`unknown or inactive coupon ${couponCode}`);
    else discount = couponDiscount(coupon, subtotal);
    if (Number.isSafeInteger(promotions[0].value) && promotions[0].value !== discount) reasons.push(`coupon value ${promotions[0].value} != expected ${discount}`);
  }
  const shippingAddress = rzpOrder.customer_details?.shipping_address || {};
  const quote = await shippingQuote(subtotal, shippingAddress.zipcode, String(shippingAddress.country || 'IN').slice(0, 2));
  if (!quote.serviceable) reasons.push(`pincode ${shippingAddress.zipcode || '(missing)'} not serviceable`);
  const shippingFee = Number.isSafeInteger(rzpOrder.shipping_fee) ? rzpOrder.shipping_fee : 0;
  if (shippingFee !== quote.shipping_fee) reasons.push(`shipping fee ${shippingFee} != expected ${quote.shipping_fee}`);
  const isCod = payment.method === 'cod';
  const codFee = Number.isSafeInteger(rzpOrder.cod_fee) ? rzpOrder.cod_fee : 0;
  if (isCod && !quote.cod) reasons.push('COD not allowed for this order');
  const expectedCodFee = isCod ? quote.cod_fee : 0;
  if (codFee !== expectedCodFee) reasons.push(`COD fee ${codFee} != expected ${expectedCodFee}`);
  const expectedTotal = subtotal - discount + quote.shipping_fee + expectedCodFee;
  if (payment.amount !== expectedTotal) reasons.push(`payment amount ${payment.amount} != expected ${expectedTotal}`);
  if (payment.currency !== 'INR') reasons.push('currency is not INR');
  return { reasons, totals: { subtotal, discount, couponCode, shippingFee: quote.shipping_fee, codFee: expectedCodFee, total: expectedTotal } };
}

const STATE_CODES = {
  'andaman and nicobar islands': 'AN', 'andhra pradesh': 'AP', 'arunachal pradesh': 'AR', assam: 'AS', bihar: 'BR', chandigarh: 'CH',
  chhattisgarh: 'CG', 'dadra and nagar haveli': 'DN', 'dadra and nagar haveli and daman and diu': 'DN', 'daman and diu': 'DD', delhi: 'DL',
  'new delhi': 'DL', goa: 'GA', gujarat: 'GJ', haryana: 'HR', 'himachal pradesh': 'HP', 'jammu and kashmir': 'JK', jharkhand: 'JH',
  karnataka: 'KA', kerala: 'KL', ladakh: 'LA', lakshadweep: 'LD', 'madhya pradesh': 'MP', maharashtra: 'MH', manipur: 'MN', meghalaya: 'ML',
  mizoram: 'MZ', nagaland: 'NL', odisha: 'OR', orissa: 'OR', puducherry: 'PY', pondicherry: 'PY', punjab: 'PB', rajasthan: 'RJ', sikkim: 'SK',
  'tamil nadu': 'TN', telangana: 'TS', tripura: 'TR', 'uttar pradesh': 'UP', uttarakhand: 'UK', uttaranchal: 'UK', 'west bengal': 'WB',
};
const VALID_STATE_CODES = new Set(Object.values(STATE_CODES));
function toShopifyAddress(address, fallbackContact) {
  if (!address || typeof address !== 'object') return undefined;
  const [firstName, ...rest] = String(address.name || '').trim().split(/\s+/);
  const state = String(address.state || '').trim();
  const provinceCode = VALID_STATE_CODES.has(state.toUpperCase()) ? state.toUpperCase() : STATE_CODES[state.toLowerCase().replace(/&/g, 'and')];
  return {
    firstName: firstName || undefined,
    lastName: rest.join(' ') || firstName || 'Customer',
    address1: String(address.line1 || '').slice(0, 255),
    address2: address.line2 ? String(address.line2).slice(0, 255) : undefined,
    city: String(address.city || ''),
    zip: String(address.zipcode || ''),
    countryCode: String(address.country || 'IN').slice(0, 2).toUpperCase(),
    ...(provinceCode ? { provinceCode } : {}),
    phone: String(address.contact || fallbackContact || '') || undefined,
  };
}

const ORDER_CREATE = `mutation OrderCreate($order: OrderCreateOrderInput!, $options: OrderCreateOptionsInput) {
  orderCreate(order: $order, options: $options) { userErrors { field message } order { id name } }
}`;
const FIND_ORDER = `query FindOrder($q: String!) { orders(first: 1, query: $q) { nodes { id name } } }`;

async function createShopifyOrder(record, rzpOrder) {
  const tag = `rzp-${record.id}`;
  // Reconcile first: if a previous attempt created the order but crashed before saving, adopt it.
  const existing = (await shopifyAdmin(FIND_ORDER, { q: `tag:'${tag}'` }))?.orders?.nodes?.[0];
  if (existing) return existing;

  const { totals } = record;
  const isCod = record.payment.method === 'cod';
  const money = paise => ({ shopMoney: { amount: rupees(paise), currencyCode: 'INR' } });
  const customer = rzpOrder.customer_details || {};
  const shippingAddress = toShopifyAddress(customer.shipping_address, customer.contact);
  const billingAddress = toShopifyAddress(customer.billing_address, customer.contact) || shippingAddress;
  const order = {
    currency: 'INR',
    email: customer.email || undefined,
    phone: customer.contact || undefined,
    lineItems: record.items.map(i => ({ variantId: i.variantId, quantity: i.quantity, priceSet: money(i.unitPaise) })),
    shippingAddress,
    billingAddress,
    shippingLines: [{ title: SHIPPING.name, code: 'standard', priceSet: money(totals.shippingFee) }],
    taxesIncluded: TAXES_INCLUDED,
    note: `Razorpay Magic Checkout. Order ${record.id}, payment ${record.payment.id}${isCod ? ' (Cash on Delivery)' : ''}.`,
    tags: ['mugdog-web', 'razorpay-magic', isCod ? 'cod' : 'prepaid', tag],
    customAttributes: [
      { key: 'razorpay_order_id', value: record.id },
      { key: 'razorpay_payment_id', value: record.payment.id },
      { key: 'payment_method', value: record.payment.method || '' },
    ],
  };
  if (totals.discount > 0 && totals.couponCode) {
    order.discountCode = { itemFixedDiscountCode: { code: totals.couponCode, amountSet: money(totals.discount) } };
  }
  if (isCod) {
    if (totals.codFee > 0) order.lineItems.push({ title: 'Cash on Delivery fee', quantity: 1, priceSet: money(totals.codFee), requiresShipping: false, taxable: false });
    order.financialStatus = 'PENDING';
  } else {
    order.transactions = [{
      kind: 'SALE', status: 'SUCCESS', gateway: 'Razorpay', authorizationCode: record.payment.id,
      amountSet: money(record.payment.amount), processedAt: record.payment.capturedAt || new Date().toISOString(),
    }];
  }
  const result = await shopifyAdmin(ORDER_CREATE, {
    order,
    options: { inventoryBehaviour: 'DECREMENT_OBEYING_POLICY', sendReceipt: SEND_SHOPIFY_RECEIPT, sendFulfillmentReceipt: SEND_SHOPIFY_RECEIPT },
  });
  const errors = result?.orderCreate?.userErrors || [];
  if (errors.length) throw Error(`Shopify orderCreate rejected the order: ${errors.map(e => `${(e.field || []).join('.')} ${e.message}`).join('; ')}`);
  const created = result?.orderCreate?.order;
  if (!created?.id) throw Error('Shopify orderCreate returned no order');
  return created;
}

async function finalize(orderId, paymentIdHint, source) {
  return withLock(orderId, async () => {
    const record = await loadOrder(orderId);
    if (!record) throw fail(404, 'Unknown order');
    if (record.shopify?.id || record.status === 'review_required') return publicView(record);

    // 1. Payment already accepted earlier: only the Shopify sync is outstanding.
    if (!['paid', 'cod_placed'].includes(record.status)) {
      let payment = paymentIdHint
        ? await razorpay(`payments/${encodeURIComponent(paymentIdHint)}`)
        : await pickPayment(orderId);
      if (!payment) return publicView(record);
      if (payment.order_id !== orderId) throw fail(409, 'Payment does not belong to this order');

      record.attempts ||= [];
      if (payment.status === 'failed') {
        if (!record.attempts.some(a => a.id === payment.id)) {
          record.attempts.push({ id: payment.id, status: 'failed', method: payment.method || null, error: payment.error_description || payment.error_reason || null, at: new Date().toISOString(), source });
        }
        record.status = 'failed';
        await saveOrder(record);
        return publicView(record);
      }

      const rzpOrder = await razorpay(`orders/${encodeURIComponent(orderId)}`);
      const check = await checkAmounts(record, rzpOrder, payment);

      // Authorized but not auto-captured: capture only if the amount matches our rules.
      if (payment.method !== 'cod' && payment.status === 'authorized' && check.reasons.length === 0) {
        payment = await razorpay(`payments/${encodeURIComponent(payment.id)}/capture`, { method: 'POST', data: { amount: payment.amount, currency: 'INR' } });
      }
      if (!isAccepted(payment)) return publicView(record); // still pending/authorized: wait for webhook or reconciler

      record.payment = {
        id: payment.id, method: payment.method || null, status: payment.status, amount: payment.amount,
        capturedAt: payment.created_at ? new Date(payment.created_at * 1000).toISOString() : null, source,
      };
      record.totals = check.totals;
      record.customer = rzpOrder.customer_details || null;
      record.razorpayOrderStatus = rzpOrder.status || null;
      if (check.reasons.length) {
        record.status = 'review_required';
        record.reviewReasons = check.reasons;
        await saveOrder(record);
        console.error(`Order ${orderId} needs manual review: ${check.reasons.join('; ')}`);
        return publicView(record);
      }
      record.status = payment.method === 'cod' ? 'cod_placed' : 'paid';
      await saveOrder(record);
    } else if (paymentIdHint && paymentIdHint !== record.payment?.id) {
      // A second successful payment for the same order: flag it for refund, never a second Shopify order.
      const extra = await razorpay(`payments/${encodeURIComponent(paymentIdHint)}`);
      if (extra.order_id === orderId && isAccepted(extra) && !(record.duplicatePayments || []).includes(extra.id)) {
        record.duplicatePayments = [...(record.duplicatePayments || []), extra.id];
        await saveOrder(record);
        console.error(`Order ${orderId}: duplicate payment ${extra.id} needs a refund`);
      }
    }

    // 2. Shopify sync (exactly once; retried by webhook / reconciler on failure).
    try {
      const rzpOrder = record.customer ? { customer_details: record.customer } : await razorpay(`orders/${encodeURIComponent(orderId)}`);
      const created = await createShopifyOrder(record, rzpOrder);
      record.shopify = { id: created.id, name: created.name, createdAt: new Date().toISOString() };
      record.shopifyError = null;
    } catch (e) {
      record.shopifyError = String(e.message).slice(0, 500);
      record.shopifyAttempts = (record.shopifyAttempts || 0) + 1;
      console.error(`Shopify sync failed for ${orderId}:`, e.message);
    }
    await saveOrder(record);
    return publicView(record);
  });
}

// ---------------------------------------------------------------------------
// Endpoints: checkout verify, status, webhook
// ---------------------------------------------------------------------------
async function verifyPayment(input) {
  const orderId = input?.razorpay_order_id, paymentId = input?.razorpay_payment_id, signature = input?.razorpay_signature;
  if (typeof orderId !== 'string' || !ORDER_ID.test(orderId) || typeof paymentId !== 'string' || !PAYMENT_ID.test(paymentId)) {
    throw fail(400, 'Invalid payment data');
  }
  const record = await loadOrder(orderId);
  if (!record) throw fail(404, 'Unknown order');
  // Signature over OUR stored order id, per Razorpay's verification guide.
  if (!safeEqualHex(hmac(SECRET, `${record.id}|${paymentId}`), signature)) throw fail(400, 'Payment signature mismatch');
  const view = await finalize(record.id, paymentId, 'checkout');
  return { verified: ['confirmed', 'processing', 'review'].includes(view.status), ...view };
}
async function orderStatus(orderId) {
  const record = await loadOrder(orderId);
  if (!record) throw fail(404, 'Unknown order');
  return publicView(record);
}

const WEBHOOK_EVENTS = new Set(['payment.captured', 'payment.authorized', 'payment.pending', 'payment.failed', 'order.paid', 'order.placed']);
async function webhook(raw, headers) {
  if (!safeEqualHex(hmac(WEBHOOK_SECRET, raw), headers['x-razorpay-signature'])) throw fail(400, 'Invalid webhook signature');
  const event = parseJson(raw);
  const eventId = typeof headers['x-razorpay-event-id'] === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(headers['x-razorpay-event-id']) ? headers['x-razorpay-event-id'] : null;
  if (eventId) {
    try { await readFile(join(LEDGER, 'events', eventId)); return { ok: true, duplicate: true }; } catch { /* new event */ }
  }
  if (!WEBHOOK_EVENTS.has(event?.event)) return { ok: true, ignored: true };
  const payment = event.payload?.payment?.entity;
  const orderId = payment?.order_id || event.payload?.order?.entity?.id;
  if (typeof orderId !== 'string' || !ORDER_ID.test(orderId) || !(await loadOrder(orderId))) {
    return { ok: true, ignored: true }; // not a Mugdog order (e.g. another integration on the same account)
  }
  const paymentId = typeof payment?.id === 'string' && PAYMENT_ID.test(payment.id) ? payment.id : null;
  await finalize(orderId, paymentId, `webhook:${event.event}`); // throws -> 5xx -> Razorpay retries
  if (eventId) await writeFile(join(LEDGER, 'events', eventId), new Date().toISOString(), { mode: 0o600 }).catch(() => {});
  return { ok: true };
}

// Safety net for closed tabs and missed webhooks.
async function reconcile() {
  let files;
  try { files = await readdir(LEDGER); } catch { return; }
  const now = Date.now();
  for (const file of files) {
    if (!/^order_[A-Za-z0-9]+\.json$/.test(file)) continue;
    const record = await loadOrder(file.slice(0, -5)).catch(() => null);
    if (!record || record.shopify?.id || record.status === 'review_required') continue;
    const age = now - Date.parse(record.createdAt);
    const pendingPayment = ['created', 'failed'].includes(record.status) && age > 2 * 60 * 1000 && age < 72 * 3600 * 1000;
    const pendingSync = ['paid', 'cod_placed'].includes(record.status) && (record.shopifyAttempts || 0) < 50;
    if (!pendingPayment && !pendingSync) continue;
    try { await finalize(record.id, null, 'reconcile'); } catch (e) { console.error(`Reconcile ${record.id} failed:`, e.message); }
  }
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------
async function handle(req, res) {
  const origin = req.headers.origin;
  if (origin && !allowedOrigin(origin)) return json(res, 403, { message: 'Origin not allowed' });
  const corsHeaders = origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' } : {};
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (status, headers = {}) => writeHead(status, { ...corsHeaders, ...headers });
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const path = new URL(req.url, 'http://localhost').pathname;
  try {
    if (path === '/health' && req.method === 'GET') {
      return json(res, 200, { ok: true, mode: KEY_MODE, magicCheckout: MAGIC_ENABLED, cod: SHIPPING.codEnabled });
    }
    if (path === '/api/razorpay/orders' && req.method === 'POST') return json(res, 200, await makeOrder(parseJson(await readRaw(req, 16000))));
    if (path === '/api/razorpay/verify' && req.method === 'POST') return json(res, 200, await verifyPayment(parseJson(await readRaw(req, 16000))));
    const statusMatch = path.match(/^\/api\/razorpay\/orders\/(order_[A-Za-z0-9]+)\/status$/);
    if (statusMatch && req.method === 'GET') return json(res, 200, await orderStatus(statusMatch[1]));
    if (path === '/api/razorpay/webhook' && req.method === 'POST') return json(res, 200, await webhook(await readRaw(req, 512000), req.headers));
    // Razorpay's docs show these as GET with a JSON body; accept GET and POST.
    if (['GET', 'POST'].includes(req.method)) {
      if (path === '/api/magic/shipping-info') return json(res, 200, await shippingInfo(parseJson(await readRaw(req, 64000), { allowEmpty: true })));
      if (path === '/api/magic/promotions') return json(res, 200, await getPromotions(parseJson(await readRaw(req, 16000), { allowEmpty: true })));
      if (path === '/api/magic/promotions/apply') {
        const { status, body } = await applyPromotion(parseJson(await readRaw(req, 16000), { allowEmpty: true }));
        return json(res, status, body);
      }
    }
    return json(res, 404, { message: 'Not found' });
  } catch (e) {
    console.error(`${req.method} ${path} failed:`, e.message);
    return json(res, e.status || 502, { message: e.status ? e.message : 'Payment service temporarily unavailable' });
  }
}

export const server = createServer(handle);
export const _internal = { finalize, reconcile, loadOrder, saveOrder, shippingQuote, couponDiscount, hmac, LEDGER };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  server.listen(PORT, HOST, () => console.log(`Mugdog checkout backend (${KEY_MODE}, Magic Checkout ${MAGIC_ENABLED ? 'on' : 'OFF'}) on ${HOST}:${PORT}, ledger ${LEDGER}`));
  if (RECONCILE_INTERVAL_MS > 0) setInterval(() => { reconcile().catch(e => console.error('Reconcile failed:', e.message)); }, RECONCILE_INTERVAL_MS).unref();
}
