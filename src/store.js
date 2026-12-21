// ---- Store config: edit freely ------------------------------------------
export const STORE = {
  name: 'Mugdog', phone: '+91 86191 35204', whatsapp: '918619135204', email: 'mugdogstore@gmail.com',
  address: 'Jaipur, Rajasthan, India', currency: '₹',
  announcement: 'Are you in Jaipur? Same-day delivery available · Customised orders on WhatsApp +91 86191 35204',
}
const has = (p, ...words) => { const s = (p.tags.join(' ') + ' ' + p.t).toLowerCase(); return words.some(w => s.includes(w)) }
// Collections are derived from the CSV's Type / Tags / price
export const collections = {
  'all':          { title: 'Shop All', test: () => true },
  'best-sellers': { title: 'Best Sellers', test: p => p.compare && p.price <= 350 && !p.sold },
  'mugs':         { title: 'Coffee Mugs', test: p => p.type === 'Mugs' },
  'beer-mugs':    { title: 'Beer Mugs', test: p => p.type === 'Beer Mugs' },
  'tote-bags':    { title: 'Tote Bags', test: p => p.type === 'Tote Bags' },
  'combos':       { title: 'Combo Sets', test: p => p.type === 'combo' },
  'bar-set':      { title: 'Bar Set', test: p => p.type === 'Bar Set' },
  'couple':       { title: 'Couple', test: p => has(p, 'couple') },
  'rakhi':        { title: 'Rakhi Special', test: p => has(p, 'rakhi') },
  'fathers-day':  { title: "Father's Day", test: p => has(p, "father's day") },
  'mothers-day':  { title: "Mother's Day", test: p => has(p, "mother's day", 'mother’s day') },
  'eid':          { title: 'Eid', test: p => has(p, 'eid') },
  'diwali':       { title: 'Diwali', test: p => has(p, 'diwali') },
  'religious':    { title: 'Religious', test: p => has(p, 'religious') },
  'personalized': { title: 'Personalized', test: p => has(p, 'custom', 'personali') },
  'birthday':     { title: 'Birthday', test: p => has(p, 'birthday') },
  'friendship':   { title: 'Friendship', test: p => has(p, 'friend', 'bestie') },
  'corporate':    { title: 'Corporate', test: p => has(p, 'corporate') },
  'under-299':    { title: 'Gifts Under ₹299', test: p => p.price <= 299 },
  'under-499':    { title: 'Gifts Under ₹499', test: p => p.price <= 499 },
  'christmas':    { title: 'Christmas', test: p => has(p, 'christmas') },
}
const isPinned = product => product.tags.some(tag => tag.trim().toLowerCase() === 'pin-top')
export const builtInCollection = slug => (Object.hasOwn(collections, slug) ? collections[slug] : undefined)
export const inCollection = (products, slug, shopifyCollections = []) => {
  if (shopifyCollections.some(item => item.handle === slug)) {
    return products.filter(product => product.collections?.includes(slug))
  }
  const collection = builtInCollection(slug)
  if (collection) return products.filter(collection.test)
  return products
}
// Products of a collection in the order set in Shopify, with "pin-top" products first.
export const orderedCollection = (products, slug, shopifyCollections, collectionOrder) => {
  const positions = collectionOrder.get(slug)
  const position = product => positions?.get(product.h) ?? Number.MAX_SAFE_INTEGER
  const items = [...inCollection(products, slug, shopifyCollections)].sort((a, b) => position(a) - position(b))
  return [...items.filter(isPinned), ...items.filter(product => !isPinned(product))]
}
export const money = n => STORE.currency + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })
export const discount = p => p.compare ? Math.round((1 - p.price / p.compare) * 100) : 0
export const thumb = (u, w = 600) => u ? u + (u.includes('?') ? '&' : '?') + 'width=' + w : u
export const search = (products, q) => {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return []

  return products
    .map(product => {
      const title = product.t.toLowerCase()
      const tags = product.tags.join(' ').toLowerCase()
      const description = `${product.d || ''} ${product.dh || ''}`.replace(/<[^>]*>/g, ' ').toLowerCase()
      const matches = terms.every(term =>
        title.includes(term) || tags.includes(term) || description.includes(term),
      )
      const score = terms.reduce((total, term) => {
        if (title === term) return total + 100
        if (title.includes(term)) return total + 20
        if (tags.includes(term)) return total + 10
        if (description.includes(term)) return total + 2
        return total
      }, 0)
      return { product, matches, score }
    })
    .filter(result => result.matches)
    .sort((a, b) => b.score - a.score || a.product.t.localeCompare(b.product.t))
    .map(result => result.product)
}
