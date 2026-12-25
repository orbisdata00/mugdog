# Mugdog – React storefront

React + Vite client-preview storefront modelled on the Shopify "Local" theme layout. The GitHub Pages preview is a separate static site: it does not publish to Shopify or modify the Shopify store.

    npm install
    npm run dev        # local dev
    npm run build      # production build in dist/

- GitHub Pages deploys automatically from `main` using `.github/workflows/deploy.yml`. Before the first deployment, set the repository Pages source to **GitHub Actions** in Settings → Pages.
- The Pages preview uses the bundled catalog in `src/data/products.json`, so it needs no Shopify credentials or API access. It shows the exported product data and is intended for client review.
- GitHub Pages is configured to publish at `https://mugdog.in/` using `public/CNAME`. Configure the domain's DNS to point to GitHub Pages in your DNS provider, and set the repository Pages source to **GitHub Actions**.
- To load live product data, set `VITE_SHOPIFY_STORE_DOMAIN` to the Shopify `.myshopify.com` domain and `VITE_SHOPIFY_STOREFRONT_ACCESS_TOKEN` in `.env.local` (see `.env.example`). For GitHub Pages and server deploys, add the GitHub Actions variable `SHOPIFY_STORE_DOMAIN` and secret `SHOPIFY_STOREFRONT_ACCESS_TOKEN`, then redeploy. The public website domain `mugdog.in` is configured with the hosting provider, not as the Shopify API domain. Use only a public Storefront API token, never an Admin API token or app secret.
- Checkout uses Razorpay Magic Checkout instead of Shopify checkout. Set `VITE_RAZORPAY_BACKEND_URL` to the backend API origin and `VITE_RAZORPAY_KEY_ID` to the public Razorpay key ID (it must be the same key the backend uses). For GitHub Actions builds, configure repository variables `RAZORPAY_BACKEND_URL` and `RAZORPAY_KEY_ID`. Keep the Razorpay key secret on the backend only.
- Products, descriptions, tags, images, availability, prices, and variant IDs load from Shopify when those settings are present. Without them, the app uses the bundled catalog for preview; Shopify checkout requires live Shopify product variants.
- Colours / fonts / radius: `src/theme.css` (`:root` tokens at the top).
- Menus, homepage, announcement, contact details, chips, product texts and custom CSS come from Shopify admin (menus `mugdog-main-menu` and `mugdog-footer`, metaobject `mugdog_site` / `main`). The built-in fallbacks are in `src/site.js` and `src/store.js`.
- Info pages come from Shopify pages: `mugdog-about`, `mugdog-contact`, `mugdog-shipping`, `mugdog-refund`, `mugdog-privacy`, `mugdog-terms`; any other `/page/x` shows the Shopify page `x`.
- The hero files in `public/assets` are referenced by exact name from Shopify. Do not rename them.
- Always build with `.env.local` in place. Without it the build silently uses the bundled preview catalog.
- The CSV export and `npm run data` script remain available for updating the bundled preview catalog.
- Collection filters are derived from product types, tags, and prices (Mugs, Beer Mugs, Tote Bags, Couple, Rakhi, Father's Day, Under ₹299…).
- Cart is saved in localStorage. Checkout creates a Razorpay order through the backend, opens Razorpay Magic Checkout, and empties the cart only after the backend has verified the payment and created the Shopify order.

### Razorpay Magic Checkout

Checkout opens **Razorpay Magic Checkout** (`magic-checkout.js`, `one_click_checkout: true`). There is no Standard Checkout fallback: if Magic Checkout is not active, the customer sees an error. The backend in `backend/` prices the cart from Shopify, creates the Magic Checkout order (`line_items_total` + `line_items`), serves the shipping and coupon APIs that Razorpay calls, verifies payments and creates the Shopify order exactly once. Setup, Razorpay Dashboard configuration, deployment and rollback: see [backend/README.md](backend/README.md).

## Deploying mugdog.in

`npm run deploy` builds the committed code and uploads it to the nginx server. `npm run deploy -- --dry-run` only shows that it would work. It refuses to run with uncommitted changes, without the Shopify settings, or if the server folder has no `index.html`.

One-time setup:

1. `.env.local`: Shopify catalog values and Razorpay public checkout settings. `.env.deploy`: copy `.env.deploy.example` and fill in the SSH user and the folder nginx serves.
2. nginx: copy `deploy/nginx-mugdog.conf` to `/etc/nginx/snippets/mugdog.conf`, add `include /etc/nginx/snippets/mugdog.conf;` to the HTTPS server block and remove its old `location /`, `/products/` and `/assets/` rules. Then `sudo nginx -t && sudo systemctl reload nginx`.
3. Optional, automatic deploys (`.github/workflows/deploy-server.yml`): every push to `main` and once a day. Repository variables `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PATH`, `DEPLOY_KNOWN_HOSTS` (output of `ssh-keyscan <server>`), `SHOPIFY_STORE_DOMAIN`, `RAZORPAY_BACKEND_URL` and `RAZORPAY_KEY_ID`; secrets `DEPLOY_SSH_KEY` and `SHOPIFY_STOREFRONT_ACCESS_TOKEN`.

`sitemap.xml` and the per-page HTML used for link previews are created from Shopify at build time (`scripts/generate-seo.mjs`), so new products appear there after the next deploy. The site itself always shows them straight away.

To go back: check out an older commit and run `npm run deploy`.
