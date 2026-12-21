// Title, description, canonical and structured data for every page.
// Used in the browser (useSeo) and at build time (scripts/generate-seo.mjs), so both always agree.
import { STORE } from './store.js'

export const SITE_URL = 'https://mugdog.in'
const DEFAULT_IMAGE = SITE_URL + '/mugdog-logo.png'

const plain = value => String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
const shorten = (value, max = 155) => {
  const words = plain(value)
  if (words.length <= max) return words
  return words.slice(0, max).replace(/\s+\S*$/, '') + '…'
}
const withBrand = title => `${title} | ${STORE.name}`
const pathFor = (section, handle) => `/${section}/${encodeURIComponent(handle)}`

export const homeSeo = {
  path: '/',
  title: 'Mugdog | Custom Mugs, Beer Mugs & Tote Bags in Jaipur',
  description: 'Shop personalised mugs, beer mugs, tote bags and thoughtful gifts from Mugdog in Jaipur, Rajasthan. Customised orders and local delivery available.',
}
export const missingSeo = title => ({ title: withBrand(title), description: homeSeo.description, noindex: true })

export function productSeo(product) {
  const path = pathFor('products', product.h)
  const offers = product.v.filter(variant => variant.price > 0).map(variant => ({
    '@type': 'Offer',
    ...(product.v.length > 1 ? { name: variant.name } : {}),
    ...(variant.sku ? { sku: variant.sku } : {}),
    url: SITE_URL + path,
    priceCurrency: 'INR',
    price: variant.price.toFixed(2),
    availability: 'https://schema.org/' + (variant.available ? 'InStock' : 'OutOfStock'),
    itemCondition: 'https://schema.org/NewCondition',
  }))
  return {
    path,
    type: 'product',
    title: product.seo?.title || withBrand(product.t),
    description: shorten(product.seo?.description || product.d) || homeSeo.description,
    image: product.img[0],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: product.t,
      description: plain(product.d) || product.t,
      image: product.img,
      ...(product.v[0]?.sku ? { sku: product.v[0].sku } : {}),
      brand: { '@type': 'Brand', name: STORE.name },
      ...(offers.length ? { offers: offers.length === 1 ? offers[0] : offers } : {}),
    },
  }
}

export const collectionSeo = (handle, title, collection, image) => ({
  path: pathFor('collections', handle),
  title: collection?.seo?.title || withBrand(title),
  description: shorten(collection?.seo?.description || collection?.description)
    || `Shop ${title} from ${STORE.name}, Jaipur. Same-day delivery in Jaipur and pan-India shipping.`,
  image,
})

export const pageSeo = (slug, title, body, seo) => ({
  path: pathFor('page', slug),
  title: seo?.title || withBrand(title),
  description: shorten(seo?.description || body) || homeSeo.description,
})

// Each entry: [selector, tag name, attributes]. Attributes of null mean "remove this tag".
function headTags({ path, title, description, image, type = 'website', noindex = false }) {
  const url = path && SITE_URL + path
  const meta = (kind, name, content) => [`meta[${kind}="${name}"]`, 'meta', content ? { [kind]: name, content } : null]
  return [
    meta('name', 'description', description),
    meta('name', 'robots', noindex ? 'noindex,follow' : 'index,follow'),
    ['link[rel="canonical"]', 'link', url ? { rel: 'canonical', href: url } : null],
    meta('property', 'og:type', type),
    meta('property', 'og:url', url),
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:image', image || DEFAULT_IMAGE),
    meta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'),
    meta('name', 'twitter:title', title),
    meta('name', 'twitter:description', description),
    meta('name', 'twitter:image', image || DEFAULT_IMAGE),
  ]
}
const JSON_LD_ID = 'page-jsonld'

export function applySeo(seo) {
  document.title = seo.title
  for (const [selector, tag, attributes] of headTags(seo)) {
    let element = document.head.querySelector(selector)
    if (!attributes) { element?.remove(); continue }
    if (!element) element = document.head.appendChild(document.createElement(tag))
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  }
  let script = document.getElementById(JSON_LD_ID)
  if (!seo.jsonLd) { script?.remove(); return }
  if (!script) {
    script = document.createElement('script')
    script.id = JSON_LD_ID
    script.type = 'application/ld+json'
    document.head.appendChild(script)
  }
  script.textContent = JSON.stringify(seo.jsonLd)
}

const escapeHtml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// The same tags as HTML, for the block between <!--seo--> and <!--/seo--> in index.html.
export function renderSeo(seo) {
  const tags = headTags(seo).filter(([, , attributes]) => attributes).map(([, tag, attributes]) =>
    `<${tag} ${Object.entries(attributes).map(([name, value]) => `${name}="${escapeHtml(value)}"`).join(' ')}/>`)
  const jsonLd = seo.jsonLd
    ? [`<script type="application/ld+json" id="${JSON_LD_ID}">${JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c')}</script>`]
    : []
  return [`<title>${escapeHtml(seo.title)}</title>`, ...tags, ...jsonLd].join('\n')
}
