# Mugdog – React storefront

React + Vite client-preview storefront modelled on the Shopify "Local" theme layout. The GitHub Pages preview is a separate static site: it does not publish to Shopify or modify the Shopify store.

    npm install
    npm run dev        # local dev
    npm run build      # production build in dist/

- GitHub Pages deploys automatically from `main` using `.github/workflows/deploy.yml`. Before the first deployment, set the repository Pages source to **GitHub Actions** in Settings → Pages.
- The Pages preview uses the bundled catalog in `src/data/products.json`, so it needs no Shopify credentials or API access. It shows the exported product data and is intended for client review.
- GitHub Pages is configured to publish at `https://mugdog.in/` using `public/CNAME`. Configure the domain's DNS to point to GitHub Pages in your DNS provider, and set the repository Pages source to **GitHub Actions**.
- To load live product data, set `VITE_SHOPIFY_STORE_DOMAIN` to the Shopify `.myshopify.com` domain and `VITE_SHOPIFY_STOREFRONT_ACCESS_TOKEN` in `.env.local` (see `.env.example`). For GitHub Pages and server deploys, add the GitHub Actions variable `SHOPIFY_STORE_DOMAIN` and secret `SHOPIFY_STOREFRONT_ACCESS_TOKEN`, then redeploy. The public website domain `mugdog.in` is configured with the hosting provider, not as the Shopify API domain. Use only a public Storefront API token, never an Admin API token or app secret.
- Checkout uses Razorpay Magic Checkout instead of Shopify checkout. Set `VITE_RAZORPAY_BACKEND_URL` to the backend API origin and `VITE_RAZORPAY_KEY_ID` to the public Razorpay key ID. For GitHub Actions builds, configure repository variables `RAZORPAY_BACKEND_URL` and `RAZORPAY_KEY_ID`. The backend must implement `POST /api/razorpay/orders` and `POST /api/razorpay/verify` as described below; keep the Razorpay key secret on that backend only. Magic Checkout must be enabled for the Razorpay account.
- Products, descriptions, tags, images, availability, prices, and variant IDs load from Shopify when those settings are present. Without them, the app uses the bundled catalog for preview; Shopify checkout requires live Shopify product variants.
- Colours / fonts / radius: `src/theme.css` (`:root` tokens at the top).
- Menus, homepage, announcement, contact details, chips, product texts and custom CSS come from Shopify admin (menus `mugdog-main-menu` and `mugdog-footer`, metaobject `mugdog_site` / `main`). The built-in fallbacks are in `src/site.js` and `src/store.js`.
- Info pages come from Shopify pages: `mugdog-about`, `mugdog-contact`, `mugdog-shipping`, `mugdog-refund`, `mugdog-privacy`, `mugdog-terms`; any other `/page/x` shows the Shopify page `x`.
- The hero files in `public/assets` are referenced by exact name from Shopify. Do not rename them.
- Always build with `.env.local` in place. Without it the build silently uses the bundled preview catalog.
- The CSV export and `npm run data` script remain available for updating the bundled preview catalog.
- Collection filters are derived from product types, tags, and prices (Mugs, Beer Mugs, Tote Bags, Couple, Rakhi, Father's Day, Under ₹299…).
- Cart is saved in localStorage. Checkout creates a Razorpay order through the backend, opens Razorpay Magic Checkout, verifies the payment through the backend, then empties the cart only after verification succeeds.

### Razorpay backend contract

The frontend sends product handles, Shopify variant IDs and quantities to `POST /api/razorpay/orders`:

```json
{
  "items": [
    { "productHandle": "example-mug", "variantId": "gid://shopify/ProductVariant/123", "quantity": 1 }
  ]
}
```

The backend must validate the items and calculate prices from trusted catalog data (never trust browser-supplied prices). It creates a Razorpay order in INR, including the Magic Checkout `line_items_total` in paise, and returns the Razorpay order object, for example `{ "id": "order_...", "amount": 25000, "currency": "INR" }`. The frontend passes that order to Razorpay Checkout.js.

After payment, the frontend posts `{ "razorpay_order_id": "...", "razorpay_payment_id": "...", "razorpay_signature": "..." }` to `POST /api/razorpay/verify`. The backend must verify the Razorpay signature using its private key secret and respond with `{ "verified": true }` only after successful verification. Keep the Razorpay key secret and all signature verification server-side; never expose them as `VITE_` variables. Configure CORS on the API for the storefront origin.

## Deploying mugdog.in

`npm run deploy` builds the committed code and uploads it to the nginx server. `npm run deploy -- --dry-run` only shows that it would work. It refuses to run with uncommitted changes, without the Shopify settings, or if the server folder has no `index.html`.

One-time setup:

1. `.env.local`: Shopify catalog values and Razorpay public checkout settings. `.env.deploy`: copy `.env.deploy.example` and fill in the SSH user and the folder nginx serves.
2. nginx: copy `deploy/nginx-mugdog.conf` to `/etc/nginx/snippets/mugdog.conf`, add `include /etc/nginx/snippets/mugdog.conf;` to the HTTPS server block and remove its old `location /`, `/products/` and `/assets/` rules. Then `sudo nginx -t && sudo systemctl reload nginx`.
3. Optional, automatic deploys (`.github/workflows/deploy-server.yml`): every push to `main` and once a day. Repository variables `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PATH`, `DEPLOY_KNOWN_HOSTS` (output of `ssh-keyscan <server>`), `SHOPIFY_STORE_DOMAIN`, `RAZORPAY_BACKEND_URL` and `RAZORPAY_KEY_ID`; secrets `DEPLOY_SSH_KEY` and `SHOPIFY_STOREFRONT_ACCESS_TOKEN`.

`sitemap.xml` and the per-page HTML used for link previews are created from Shopify at build time (`scripts/generate-seo.mjs`), so new products appear there after the next deploy. The site itself always shows them straight away.

To go back: check out an older commit and run `npm run deploy`.
