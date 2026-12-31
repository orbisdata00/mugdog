#!/usr/bin/env bash
# One command: build the committed code and upload it.   npm run deploy
# See what would be uploaded, without changing anything:  npm run deploy -- --dry-run
set -euo pipefail
cd "$(dirname "$0")/.."

fail() { echo "Deploy stopped: $*" >&2; exit 1; }
dry_run=()
[ "${1:-}" = "--dry-run" ] && dry_run=(--dry-run)

if [ -f .env.deploy ]; then set -a; . ./.env.deploy; set +a; fi
: "${DEPLOY_HOST:?Set it in .env.deploy (see .env.deploy.example)}"
: "${DEPLOY_USER:?Set it in .env.deploy (see .env.deploy.example)}"
: "${DEPLOY_PATH:?Set it in .env.deploy (see .env.deploy.example)}"
[[ "$DEPLOY_PATH" =~ ^/[A-Za-z0-9._/-]+$ ]] || fail "DEPLOY_PATH must be a full path with no spaces."
DEPLOY_PATH="${DEPLOY_PATH%/}"
site="${SITE_URL:-https://mugdog.in}"
target="$DEPLOY_USER@$DEPLOY_HOST"
ssh_command="ssh -p ${DEPLOY_PORT:-22}"

[ -z "$(git status --porcelain)" ] || fail "there are uncommitted changes. Commit them first, so the live site always matches git."
echo "Deploying $(git log -1 --format='%h %s')"

# A wrong folder must never be written to.
$ssh_command "$target" "test -f '$DEPLOY_PATH/index.html' && test -w '$DEPLOY_PATH'" \
  || fail "$DEPLOY_PATH on the server has no index.html, or $DEPLOY_USER cannot write to it."

npm ci --no-audit --no-fund
npx vite build --outDir release --emptyOutDir
node scripts/generate-seo.mjs release
[ -f release/sitemap.xml ] || fail "Shopify settings are missing (.env.local), so this build would show the demo catalog."

# New files first and index.html last, so visitors never get a page whose files are not there yet.
# Old files stay on the server for people who still have the previous version open.
upload() { rsync -rltz --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r ${dry_run[@]+"${dry_run[@]}"} -e "$ssh_command" "$@"; }
upload --exclude=/index.html --exclude=/_pages --exclude=/sitemap.xml release/ "$target:$DEPLOY_PATH/"
# The first recursive upload includes collections/, page/ and search/ route folders.
upload --delete release/_pages/ "$target:$DEPLOY_PATH/_pages/"
upload release/sitemap.xml release/index.html "$target:$DEPLOY_PATH/"
if [ ${#dry_run[@]} -gt 0 ]; then echo "Dry run finished: nothing was uploaded."; exit 0; fi

echo "Checking $site"
# Read each reply fully before searching it: closing a pipe early would count as an error.
has() { local body; body=$(curl -fsSL "$1") && [[ "$body" == *"$2"* ]]; }
script=$(sed -n 's#.*\(assets/index-[^"]*\.js\).*#\1#p' release/index.html)
collection=$(awk -F'<loc>|</loc>' '/<loc>https:\/\/mugdog\.in\/collections\// { print $2; exit }' release/sitemap.xml)
product=$(awk -F'<loc>|</loc>' '/<loc>https:\/\/mugdog\.in\/products\// { print $2; exit }' release/sitemap.xml)
[ -n "$script" ] && [ -n "$collection" ] && [ -n "$product" ] || fail "uploaded, but could not work out what to check."
collection=${collection#https://mugdog.in}
product=${product#https://mugdog.in}
has "$site/?check=$RANDOM" "$script" || fail "uploaded, but $site is not serving the new version."
curl -fsS "$site/$script" -o /dev/null || fail "uploaded, but $site/$script does not load."
has "$site/sitemap.xml" '<urlset' || fail "uploaded, but $site/sitemap.xml does not load."
has "$site$collection" "$script" || fail "uploaded, but $site$collection is not serving the new version. Is deploy/nginx-mugdog.conf installed?"
product_html=$(curl -fsSL "$site$product") || fail "uploaded, but $site$product does not load."
[[ "$product_html" == *"$script"* ]] || fail "uploaded, but $site$product is not serving the new version. Is deploy/nginx-mugdog.conf installed?"
[[ "$product_html" == *'page-jsonld'* ]] || echo "Note: $site$product is missing page-jsonld."
echo "Live: $site"
