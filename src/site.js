// Content the owner edits in Shopify admin (menus + the "mugdog_site" metaobject).
// Every value falls back to the built-in content below when Shopify has nothing usable.
import { STORE } from './store.js'

const STORAGE_KEY = 'mugdog-site'

export const DEFAULT_CHIPS = ['all', 'christmas', 'mugs', 'beer-mugs', 'tote-bags', 'couple', 'personalized', 'under-299', 'under-499', '*']

export const DEFAULT_HOMEPAGE = [
  { type: 'hero', slides: [
    { video_desktop: '/assets/Video_1440x550-CZZmoZCk.mp4', video_mobile: '/assets/picasso-asset-1796986751699-CyU5w4rR.mp4', link: '/collections/christmas', alt: 'Shop the Christmas collection' },
    { image_desktop: '/assets/hero-desktop-DSJIJM4s.jpg', image_mobile: '/assets/hero-mobile-ZBkWkySd.jpg', link: '/collections/under-499', alt: 'Shop gifts under ₹499' },
  ] },
  { type: 'categories', title: 'Shop by Category', items: [['christmas', 'Christmas'], ['mugs', 'Coffee Mugs'], ['beer-mugs', 'Beer Mugs'], ['couple-gifts', 'Couple Mugs'], ['corporate-gifts', 'Office & Secret Santa'], ['personalized-gifts', 'Personalized Gifts'], ['tote-bags', 'Tote Bags'], ['meme-mugs', 'Funny Mugs'], ['anime-mugs', 'Anime Mugs'], ['gift-for-her', 'Gifts for Her'], ['gift-for-him', 'Gifts for Him']] },
  { type: 'new_arrivals', title: 'New Arrivals' },
  { type: 'products', title: 'Beer Mugs', collection: 'beer-mugs', limit: 8 },
  { type: 'tiles', items: [
    { small: 'New Year parties', title: 'Beer Mugs', collection: 'beer-mugs', bg: 'var(--sand)' },
    { small: 'Collection', title: 'Christmas Gifts', collection: 'christmas', bg: 'var(--sky)' },
  ] },
  { type: 'occasions', title: 'Shop by Occasion', items: [['birthday-gifts', 'Cake, candles & a perfect mug', 'Birthday'], ['couple-gifts', 'Matching sets for two', 'Couple'], ['friendship-gifts', 'For the one who gets you', 'Friendship'], ['corporate-gifts', 'For colleagues & Secret Santa', 'Office & Secret Santa'], ['personalized-gifts', 'Your name, your design', 'Personalized'], ['under-299', 'Thoughtful, pocket-friendly', 'Gifts Under ₹299']] },
  { type: 'products', title: 'Tote Bags', collection: 'tote-bags', limit: 8 },
  { type: 'band', title: 'Gifts *delivered* to your|doorstep', text: 'Same-day delivery in Jaipur · Pan-India shipping · Customised on WhatsApp', buttons: [{ label: 'ABOUT US', link: '/page/about' }, { label: 'CUSTOM ORDER', link: 'https://wa.me/918619135204', outline: true }] },
  { type: 'photo_band', collection: 'mugs', skip: 40, limit: 12, big: '100%', title: 'Customised Mugs', button: 'View products', link: '/collections/personalized' },
  { type: 'promise', title: 'We promise!', items: [['Every day', 'Fresh designs'], ['Hand-checked', 'Quality prints'], ['Same day', 'Jaipur delivery']] },
]

export const SECTION_TYPES = ['hero', 'categories', 'new_arrivals', 'products', 'tiles', 'occasions', 'band', 'photo_band', 'promise', 'image_banner', 'text']

// Owner-typed JSON can hold anything; only strings and numbers are safe to render.
export const text = value => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '')
export const list = value => (Array.isArray(value) ? value : [])
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const parseArray = value => {
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// ---- Raw content: { menus: { main, foot }, fields } ----------------------
const cleanItem = item => ({ title: text(item.title), url: text(item.url), items: cleanMenu(item.items) })
function cleanMenu(items) {
  return list(items).filter(isObject).map(cleanItem).filter(item => item.title)
}
export const cleanMenus = data => ({ main: cleanMenu(data?.main?.items), foot: cleanMenu(data?.foot?.items) })
export const cleanFields = fields => Object.fromEntries(
  list(fields).filter(field => isObject(field) && typeof field.value === 'string').map(field => [field.key, field.value]),
)

export const EMPTY_CONTENT = { menus: { main: [], foot: [] }, fields: {} }

export function readSavedContent() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (!isObject(saved)) return EMPTY_CONTENT
    return {
      menus: { main: cleanMenu(saved.menus?.main), foot: cleanMenu(saved.menus?.foot) },
      fields: isObject(saved.fields)
        ? Object.fromEntries(Object.entries(saved.fields).filter(([, value]) => typeof value === 'string'))
        : {},
    }
  } catch {
    return EMPTY_CONTENT
  }
}
export function saveContent(content) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(content)) } catch { /* private mode or full storage */ }
}

// ---- Content with fallbacks applied --------------------------------------
export function buildSite({ menus, fields }) {
  const field = (key, fallback = '') => text(fields[key]) || fallback
  const contact = {
    phone: field('phone', STORE.phone),
    whatsapp: field('whatsapp').replace(/\D/g, '') || STORE.whatsapp,
    email: field('email', STORE.email),
    address: field('address', STORE.address),
  }
  const sections = parseArray(fields.homepage).filter(section => isObject(section) && SECTION_TYPES.includes(section.type))
  const chips = parseArray(fields.collection_chips).map(text).filter(Boolean)

  return {
    contact,
    announcement: field('announcement', STORE.announcement.replace(STORE.phone, contact.phone)),
    announcementLink: field('announcement_link'),
    headerNote: field('header_note', 'Jaipur delivery?'),
    headerNoteBold: field('header_note_bold', 'Same Day Delivery'),
    footerText: field('footer_text', 'Custom mugs, beer mugs, tote bags & gifts — made to be remembered.'),
    deliveryText: field('product_delivery_text', 'Same-day delivery available in Jaipur. Pan-India shipping in 4–7 business days.'),
    careText: field('product_care_text', 'Hand wash recommended for the longest-lasting print. Not recommended for harsh scrubbing.'),
    heroHeading: field('hero_heading', 'Shop custom mugs, beer mugs and tote bags from Mugdog'),
    customCss: field('custom_css'),
    mainMenu: menus.main,
    footMenu: menus.foot,
    homepage: (sections.length ? sections : DEFAULT_HOMEPAGE).filter(section => section.hidden !== true),
    chips: chips.length ? chips : DEFAULT_CHIPS,
  }
}

// ---- Shopify URL -> route on this site -----------------------------------
const POLICY_ROUTES = {
  'refund-policy': '/page/refund', 'privacy-policy': '/page/privacy',
  'terms-of-service': '/page/terms', 'shipping-policy': '/page/shipping',
}
const isOwnHost = host => host === 'mugdog.in' || host === 'www.mugdog.in' || host.endsWith('.myshopify.com')

// Returns { to } for a route on this site, or { href, newTab } for anything else.
export function resolveLink(value, whatsapp = STORE.whatsapp) {
  let url
  try { url = new URL(text(value) || '/', 'https://mugdog.in/') } catch { return { to: '/' } }

  if (url.protocol === 'mailto:' || url.protocol === 'tel:') return { href: url.href, newTab: false }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { to: '/' }
  if (!isOwnHost(url.hostname)) {
    // The built-in WhatsApp number follows the number set in Shopify.
    if (url.hostname === 'wa.me' && url.pathname === '/' + STORE.whatsapp) url.pathname = '/' + whatsapp
    return { href: url.href, newTab: true }
  }
  if (url.hash.startsWith('#/')) return { to: url.hash.slice(1) }

  const path = url.pathname.replace(/\/+$/, '') || '/'
  const policy = path.match(/^\/policies\/([^/]+)$/)?.[1]
  if (policy && Object.hasOwn(POLICY_ROUTES, policy)) return { to: POLICY_ROUTES[policy] }
  return { to: path.replace(/^\/pages\/([^/]+)$/, '/page/$1') + url.search }
}
