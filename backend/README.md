# Mugdog checkout backend (Razorpay Magic Checkout)

`server.js` is a dependency-free Node 20 service on `127.0.0.1:3100`. Nginx publishes it as `https://api.mugdog.in`, and systemd runs it as `mugdog-razorpay.service`.

Integration reference: <https://razorpay.com/docs/payments/magic-checkout/web/>

## How a checkout works

1. The cart sends `POST /api/razorpay/orders` with `{ items: [{ productHandle, variantId, quantity }] }`.
2. The backend re-reads each variant from the Shopify Storefront API: availability, price, MRP, SKU, image and weight.
3. It creates a Razorpay order with `amount`, `line_items_total` and `line_items` (sku, variant_id, price, offer_price, quantity, name, description, image_url, product_url, weight).
   - Without `line_items_total`, Razorpay serves Standard Checkout instead.
   - If Razorpay's reply does not echo `line_items_total`, the account does not have Magic Checkout active. The backend then refuses with a 503 and does **not** fall back to Standard Checkout.
4. The storefront loads `https://checkout.razorpay.com/v1/magic-checkout.js` and opens `new Razorpay({ key, one_click_checkout: true, order_id, name, show_coupons: true, ... })`.
5. Inside Magic Checkout, Razorpay calls these merchant APIs from its own servers:

   | Purpose | Endpoint | Returns |
   |---|---|---|
   | Shipping info | `/api/magic/shipping-info` | Serviceability, shipping fee and COD eligibility per pincode |
   | Get promotions | `/api/magic/promotions` | Coupons from `coupons.json` |
   | Apply promotion | `/api/magic/promotions/apply` | The server-computed discount in paise |

6. After payment, the browser posts the handler data to `POST /api/razorpay/verify`. The backend then:
   - checks the HMAC signature over **its own** order id;
   - re-reads the payment and the order from Razorpay (`customer_details`, `promotions`, `shipping_fee`, `cod_fee`);
   - recomputes the expected total, `subtotal - coupon + shipping + COD fee`, from its own rules;
   - creates the Shopify order with Admin GraphQL `orderCreate`, exactly once.
7. The order then either succeeds or is held:
   - **Success:** the browser polls `GET /api/razorpay/orders/:id/status`, and clears the cart only when the status is `confirmed`, meaning the Shopify order exists.
   - **Mismatch:** any mismatch, such as an unknown coupon, a wrong fee or a wrong amount, puts the order in `review_required`. The payment is kept, no Shopify order is created, and the failure is logged.
8. `POST /api/razorpay/webhook` and a reconciler that runs every 5 minutes finish orders where the tab was closed, the callback was lost or Shopify was down.

Duplicate protection works at three levels:
- a per-order lock;
- the ledger state;
- a Shopify tag lookup (`rzp-order_…`) before every `orderCreate`.

A second successful payment on the same order is recorded under `duplicatePayments` for refund. It never creates a second Shopify order.

COD:
- The payment arrives with `method: "cod"` and `status: "pending"`, along with the `order.placed` and `payment.pending` webhooks.
- The backend creates the Shopify order with `financialStatus: PENDING`, the tag `cod`, and a "Cash on Delivery fee" line.

### Order ledger

The ledger defaults to `backend/orders/`, which is `/opt/install/mugdog/backend/orders` on the server. It is git-ignored and its files are written with mode 0600.

| Path | Contents |
|---|---|
| `orders/order_<id>.json` | Items, unit prices, status, payment id and method, totals, customer details, Shopify order id and name, review reasons, attempts |
| `orders/receipts/` | Maps receipt to order id (Razorpay's merchant APIs send the receipt) |
| `orders/events/` | Processed webhook event ids |

Statuses:

| Status | Meaning |
|---|---|
| `created` | Order created, no payment yet |
| `failed` | Last payment attempt failed |
| `paid` | Prepaid payment verified |
| `cod_placed` | COD order accepted |
| `review_required` | Amounts did not match; held for manual review |

`shopify.id` is set once the Shopify order exists.

Older records in `/opt/install/mugdog-api/orders` were written by the previous Standard Checkout backend. Leave them where they are as an archive and do **not** copy them into the new ledger.

## Required actions before going live (blockers)

1. **Razorpay: activate Magic Checkout** on the Mugdog account. Ask your Razorpay SPOC or Support. The docs describe it as on-demand, and no API reports whether it is active. Activation is confirmed when the backend logs no `has no line_items_total` error and the popup shows the phone/OTP and address steps.
   - COD needs a separate request to Razorpay Support. Leave `COD_ENABLED=false` until Support confirms it.
2. **Razorpay Dashboard → Magic Checkout → Platform Setup → Custom E-Commerce Platform → Setup & Settings:**
   - Shipping Setup: set Shipping Service type to `API` and the URL to `https://api.mugdog.in/api/magic/shipping-info`.
   - Coupon Settings: set the get-promotions URL to `https://api.mugdog.in/api/magic/promotions` and the apply-promotions URL to `https://api.mugdog.in/api/magic/promotions/apply`.
   - Razorpay's FAQ says the URLs set in **live** mode are also used for test mode.
   - Allowlist `mugdog.in` if the Dashboard asks for it.
3. **Razorpay Dashboard → Webhooks:** add `https://api.mugdog.in/api/razorpay/webhook` with a secret, and put the same secret in `RAZORPAY_WEBHOOK_SECRET`. Subscribe to these events:
   - `payment.captured`
   - `payment.authorized`
   - `payment.failed`
   - `payment.pending`
   - `order.paid`
   - `order.placed`
4. **Shopify Admin API access** with the `write_orders` and `read_orders` scopes:
   - A Dev Dashboard app installed on `2cca47.myshopify.com`: set `SHOPIFY_ADMIN_CLIENT_ID` and `SHOPIFY_ADMIN_CLIENT_SECRET`.
   - Or an existing custom-app Admin token: set `SHOPIFY_ADMIN_ACCESS_TOKEN`.
   - The server refuses to start without one of them.
5. Set the **shipping fee, free-shipping threshold and coupons** to Mugdog's real policy. The defaults are free shipping and no coupons. For coupons, copy `coupons.example.json` to `coupons.json` and edit it.

## Environment

Copy `.env.example` to `/opt/install/mugdog/backend/.env` (`chmod 600`). New or changed variables compared with the old backend:

| Variable | Purpose |
|---|---|
| `RAZORPAY_WEBHOOK_SECRET` | Required. Webhook signature check |
| `RAZORPAY_MAGIC_ENABLED=true` | Required. Hard switch; when off, checkout is refused (no Standard fallback) |
| `RAZORPAY_MODE` | Must match the key prefix (`rzp_test_` → `test`); the server refuses to start on a mismatch |
| `SHOPIFY_ADMIN_ACCESS_TOKEN` or `SHOPIFY_ADMIN_CLIENT_ID` + `SHOPIFY_ADMIN_CLIENT_SECRET` | Required. Shopify order creation |
| `SHIPPING_*`, `FREE_SHIPPING_MIN_PAISE`, `COD_*`, `BLOCKED_PINCODES_FILE`, `COUPONS_FILE` | Pricing rules |
| `ORDER_LEDGER_DIR` | Now defaults to `backend/orders` (was `/opt/install/mugdog-api/orders`) |

`RAZORPAY_MAGIC_AUTHORIZED`, `VITE_CHECKOUT_PROVIDER` and `VITE_RAZORPAY_MAGIC_ENABLED` are not read by anything and can be removed.

The frontend (`/opt/install/mugdog/.env.production`) needs only `VITE_RAZORPAY_BACKEND_URL=https://api.mugdog.in` and `VITE_RAZORPAY_KEY_ID`. The key ID must be the **same key** as the backend's `RAZORPAY_KEY_ID`: the storefront refuses to open checkout if the two differ.

## Testing

```sh
cd backend && npm test        # 13 end-to-end tests, Razorpay + Shopify mocked
```

Manual test-mode run:
1. Use `rzp_test_` keys in both env files and set `RAZORPAY_MODE=test`.
2. Run `localStorage.setItem('mugdog-debug-checkout','1')` in the browser console, then click Checkout.
3. The console logs `[Razorpay Magic Checkout] {…}` analytics events (`initiate`, `otp_initiated`, …), which only Magic Checkout emits.
4. The network tab shows `magic-checkout.js` loading, never `checkout.js`.

Then go through this checklist:

- [ ] The popup asks for the phone number, OTP and address, not just payment methods.
- [ ] A valid pincode shows the configured fee. An invalid pincode, or one in the blocklist, cannot be delivered to.
- [ ] A listed coupon appears and applies the server-computed amount.
- [ ] A test payment ends with "Payment confirmed and order placed. Order #…", and the Shopify order has the Razorpay payment id, coupon, shipping line and address.
- [ ] Closing the popup or a failed payment leaves the cart as it was. The ledger shows `failed` and no Shopify order exists.
- [ ] A double click, two tabs or a webhook replay still produce one Shopify order.
- [ ] Checkout works on mobile Safari and Chrome, in the installed PWA, and on desktop.
- [ ] The browser console shows no CORS or mixed-content errors.

## Deployment (after approval)

The backend and frontend must go out together. Merging to `main` auto-deploys the frontend through `.github/workflows/deploy-server.yml` when `DEPLOY_HOST` is set.

```sh
# 1. Backend
cd /opt/install/mugdog
git fetch origin && git checkout feature/razorpay-magic-checkout   # or main once merged
sudoedit backend/.env                    # add the new variables above; chmod 600 backend/.env
(cd backend && npm test)
systemctl cat mugdog-razorpay.service    # check WorkingDirectory=/opt/install/mugdog/backend,
                                         # EnvironmentFile=/opt/install/mugdog/backend/.env,
                                         # ExecStart=/usr/bin/node server.js
sudo systemctl daemon-reload && sudo systemctl restart mugdog-razorpay.service
journalctl -u mugdog-razorpay.service -n 20 --no-pager   # "Magic Checkout on", ledger path
curl -s https://api.mugdog.in/health      # {"ok":true,"mode":"test|live","magicCheckout":true,...}

# 2. Frontend (either one)
npm ci && npm run build                  # on the server, using /opt/install/mugdog/.env.production
npm run deploy                           # or from a workstation with .env.local + .env.deploy
```

Note on the window between deploying the backend and the frontend: until the new frontend is live, the old frontend still opens Standard Checkout. Payments made that way have no shipping address, so the new backend holds them in `review_required` rather than creating Shopify orders. Keep the gap short.

## Rollback

```sh
cd /opt/install/mugdog
git checkout 84829be                     # last commit before Magic Checkout
sudo systemctl restart mugdog-razorpay.service
npm ci && npm run build                  # or: npm run deploy from that commit
```

- The old backend ignores the new env variables. It reads its ledger from `ORDER_LEDGER_DIR`, or `/opt/install/mugdog-api/orders` by default.
- Before rolling back, check for paid but unsynced orders:

  ```sh
  grep -l '"status":"paid"\|"status":"cod_placed"\|review_required' backend/orders/*.json
  ```

  Create any you find in Shopify by hand.
- In the Razorpay Dashboard, switch the webhook off or delete it.
