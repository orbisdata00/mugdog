import { createServer } from 'node:http';
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { mkdir, open, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const env = process.env;
const PORT = Number(env.PORT || 3100);
const HOST = env.HOST || '127.0.0.1';
const ORIGIN = (env.STOREFRONT_ORIGIN || 'https://mugdog.in').replace(/\/$/, '');
const SHOP = env.SHOPIFY_STORE_DOMAIN;
const TOKEN = env.SHOPIFY_STOREFRONT_PUBLIC_TOKEN;
const VERSION = env.SHOPIFY_API_VERSION || '2026-10';
const KEY = env.RAZORPAY_KEY_ID;
const SECRET = env.RAZORPAY_KEY_SECRET;
const LEDGER = env.ORDER_LEDGER_DIR || '/opt/install/mugdog-api/orders';
const MAX_ITEMS = 40;
const REQUIRED = {SHOPIFY_STORE_DOMAIN:SHOP, SHOPIFY_STOREFRONT_PUBLIC_TOKEN:TOKEN, RAZORPAY_KEY_ID:KEY, RAZORPAY_KEY_SECRET:SECRET};
for (const [name,value] of Object.entries(REQUIRED)) if (!value) throw Error(`Missing ${name}`);
if (!/^[\w-]+\.myshopify\.com$/.test(SHOP)) throw Error('Invalid Shopify domain');
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw Error('Invalid PORT');
await mkdir(LEDGER, {recursive: true, mode: 0o700});

function json(res, status, data, extra={}) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...extra});
  res.end(JSON.stringify(data));
}
function cors(origin) {
  return origin === ORIGIN || (ORIGIN === 'https://mugdog.in' && origin === 'https://www.mugdog.in');
}
async function body(req) {
  const chunks=[];let bytes=0;
  for await (const ch of req) { bytes+=ch.length; if (bytes>16000) throw Object.assign(Error('Request too large'),{status:413}); chunks.push(ch); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch {throw Object.assign(Error('Invalid JSON'),{status:400});}
}
async function shopify(query, variables) {
  const response=await fetch(`https://${SHOP}/api/${VERSION}/graphql.json`,{
    method:'POST',headers:{'Content-Type':'application/json','X-Shopify-Storefront-Access-Token':TOKEN},
    body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(10000)
  });
  if(!response.ok) throw Error('Shopify catalog unavailable');
  const result=await response.json();
  if(result.errors?.length) throw Error('Shopify catalog query failed');
  return result.data;
}
const VARIANTS=`query CheckVariants($ids:[ID!]!) { nodes(ids:$ids) { ... on ProductVariant { id availableForSale price {amount currencyCode} product {handle} } } }`;
function pricePaise(amount) {
  if(typeof amount !== 'string' || !/^\d+(\.\d{1,2})?$/.test(amount)) throw Error('Invalid Shopify price');
  const [rupees,paise='']=amount.split('.');
  const n=BigInt(rupees)*100n + BigInt(paise.padEnd(2,'0'));
  if(n<=0n || n>100000000n) throw Error('Invalid order amount');
  return Number(n);
}
async function razorpay(path, {method='GET',data}={}) {
  const response=await fetch(`https://api.razorpay.com/v1/${path}`,{
    method,headers:{Authorization:`Basic ${Buffer.from(`${KEY}:${SECRET}`).toString('base64')}`,'Content-Type':'application/json'},
    body:data?JSON.stringify(data):undefined, signal:AbortSignal.timeout(12000)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok) throw Error(`Razorpay API returned ${response.status}`);
  return result;
}
function pathFor(id) {
  if(!/^order_[A-Za-z0-9]+$/.test(id)) throw Object.assign(Error('Invalid order ID'),{status:400});
  return join(LEDGER,`${id}.json`);
}
async function record(order) {
  const fd=await open(pathFor(order.id),'wx',0o600);
  try {await fd.writeFile(JSON.stringify(order));} finally {await fd.close();}
}
async function makeOrder(input) {
  if(!Array.isArray(input?.items)||input.items.length<1||input.items.length>MAX_ITEMS) throw Object.assign(Error('Invalid cart'),{status:400});
  const items=input.items.map(it=>{
    if(typeof it.productHandle!=='string'||!/^[a-z0-9][a-z0-9-]{0,254}$/.test(it.productHandle) ||
       typeof it.variantId!=='string'|| !/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(it.variantId) ||
       !Number.isInteger(it.quantity)||it.quantity<1||it.quantity>20) throw Object.assign(Error('Invalid cart item'),{status:400});
    return it;
  });
  if(new Set(items.map(x=>x.variantId)).size !== items.length) throw Object.assign(Error('Duplicate variants'),{status:400});
  const catalog=await shopify(VARIANTS,{ids:items.map(x=>x.variantId)});
  const byId=new Map((catalog?.nodes||[]).filter(Boolean).map(x=>[x.id,x]));
  let total=0;
  for(const it of items){
    const variant=byId.get(it.variantId);
    if(!variant||!variant.availableForSale||variant.product?.handle!==it.productHandle||variant.price?.currencyCode!=='INR')
      throw Object.assign(Error('Cart items are unavailable or not priced in INR'),{status:400});
    total+=pricePaise(variant.price.amount)*it.quantity;
  }
  if(!Number.isSafeInteger(total)||total<100||total>100000000) throw Object.assign(Error('Invalid order total'),{status:400});
  // Does not include shipping, tax adjustments, coupons, or fulfillment.
  const receipt=`mugdog_${randomUUID().replace(/-/g,'').slice(0,24)}`;
  const order=await razorpay('orders',{method:'POST',data:{amount:total,currency:'INR',receipt,notes:{store:'mugdog'}}});
  if(!/^order_[A-Za-z0-9]+$/.test(order.id||'')||order.amount!==total||order.currency!=='INR') throw Error('Unexpected payment provider order');
  await record({id:order.id,amount:total,currency:'INR',items,createdAt:new Date().toISOString()});
  return {id:order.id,amount:total,currency:'INR'};
}
async function verifyPayment(input) {
  const orderId=input?.razorpay_order_id,paymentId=input?.razorpay_payment_id,signature=input?.razorpay_signature;
  if(typeof orderId!=='string'||!/^order_[A-Za-z0-9]+$/.test(orderId)||typeof paymentId!=='string'||!/^pay_[A-Za-z0-9]+$/.test(paymentId)||typeof signature!=='string'|| !/^[a-f0-9]{64}$/i.test(signature))
    throw Object.assign(Error('Invalid payment data'),{status:400});
  let local;
  try {local=JSON.parse(await readFile(pathFor(orderId),'utf8'));}
  catch {throw Object.assign(Error('Unknown order'),{status:404});}
  const expected=createHmac('sha256',SECRET).update(`${orderId}|${paymentId}`).digest();
  const actual=Buffer.from(signature,'hex');
  if(actual.length!==expected.length || !timingSafeEqual(expected,actual)) throw Object.assign(Error('Payment signature mismatch'),{status:400});
  const payment=await razorpay(`payments/${encodeURIComponent(paymentId)}`);
  if(payment.order_id!==orderId || payment.currency!=='INR' || payment.amount!==local.amount || payment.status!=='captured')
    throw Object.assign(Error('Payment not captured or amount mismatch'),{status:409});
  return {verified:true};
}
const server=createServer(async(req,res)=>{
  const origin=req.headers.origin;
  if(origin && !cors(origin)) return json(res,403,{message:'Origin not allowed'});
  const corsHeaders=origin?{'Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}:{};
  // Ensure the CORS headers accompany every response, including errors.
  const originalWriteHead=res.writeHead.bind(res);
  res.writeHead=(status,headers={})=>originalWriteHead(status,{...corsHeaders,...headers});
  if(req.method==='OPTIONS') {res.writeHead(204);res.end();return;}
  try {
    if(req.url==='/health'&&req.method==='GET') return json(res,200,{ok:true});
    if(req.url==='/api/razorpay/orders'&&req.method==='POST') return json(res,200,await makeOrder(await body(req)));
    if(req.url==='/api/razorpay/verify'&&req.method==='POST') return json(res,200,await verifyPayment(await body(req)));
    return json(res,404,{message:'Not found'});
  }catch(e){
    console.error('API request failed:',e.message);
    return json(res,e.status||502,{message:e.status?e.message:'Payment service temporarily unavailable'});
  }
});
server.listen(PORT,HOST,()=>console.log(`Mugdog Razorpay backend listening on ${HOST}:${PORT}`));
