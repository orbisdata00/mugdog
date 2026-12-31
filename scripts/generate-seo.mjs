// Runs after "vite build". Reads the live Shopify catalog and writes into the build folder:
//   sitemap.xml            every product, collection with products and info page
//   _pages/<route>.html    index.html with that page's own title, description and structured data,
//                          for WhatsApp, Facebook and other readers that do not run JavaScript
//   <route>/index.html     direct static files for collection, info and search routes
import fs from 'node:fs/promises'
import path from 'node:path'
import { createServer } from 'vite'

const outDir = path.resolve(process.argv[2] || 'dist')
const vite = await createServer({ mode: 'production', server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })

try {
  const { fetchShopifyCatalog, fetchShopifyPage, isShopifyConfigured } = await vite.ssrLoadModule('/src/shopify.js')
  const { SITE_URL, collectionSeo, homeSeo, missingSeo, pageSeo, productSeo, renderSeo } = await vite.ssrLoadModule('/src/seo.js')
  const { collections: builtIn, inCollection } = await vite.ssrLoadModule('/src/store.js')
  const { builtInPages } = await vite.ssrLoadModule('/src/info-pages.js')
  const { STORE } = await vite.ssrLoadModule('/src/store.js')

  if (!isShopifyConfigured()) {
    console.warn('Shopify is not configured: skipping sitemap.xml and per-page HTML.')
  } else {
    const { products, collections } = await fetchShopifyCatalog()
    if (!products.length) throw new Error('Shopify returned no products; refusing to write an empty sitemap.')

    const pages = [{ seo: homeSeo }]
    const shopifyHandles = new Set(collections.map(item => item.handle))
    const addCollection = (handle, title, item) => {
      const items = inCollection(products, handle, collections)
      const seo = items.length
        ? collectionSeo(handle, title, item, items[0].img[0])
        : { ...missingSeo(title), path: `/collections/${encodeURIComponent(handle)}` }
      pages.push({ seo, updatedAt: item?.updatedAt })
    }
    collections.forEach(item => addCollection(item.handle, item.title, item))
    Object.entries(builtIn).forEach(([handle, { title }]) => { if (!shopifyHandles.has(handle)) addCollection(handle, title) })
    products.forEach(product => pages.push({ seo: productSeo(product), updatedAt: product.updatedAt }))
    for (const [slug, [title, text]] of Object.entries(builtInPages(STORE))) {
      const page = await fetchShopifyPage('mugdog-' + slug)
      pages.push({ seo: page?.body?.trim() ? pageSeo(slug, page.title, page.body, page.seo) : pageSeo(slug, title, text) })
    }
    pages.push(
      { seo: { ...missingSeo('Collections'), path: '/collections' } },
      { seo: { ...missingSeo('Search'), path: '/search' } },
    )

    const template = await fs.readFile(path.join(outDir, 'index.html'), 'utf8')
    const block = /<!--seo-->[\s\S]*<!--\/seo-->/
    if (!block.test(template)) throw new Error('index.html has no <!--seo--> block.')

    for (const folder of ['_pages', 'collections', 'page', 'search']) {
      await fs.rm(path.join(outDir, folder), { recursive: true, force: true })
    }
    const resolveOutput = (root, relative) => {
      const file = path.resolve(root, relative)
      const fromRoot = path.relative(root, file)
      if (!fromRoot || fromRoot === '..' || fromRoot.startsWith('..' + path.sep) || path.isAbsolute(fromRoot)) {
        throw new Error('Unexpected page address: ' + relative)
      }
      return file
    }
    for (const { seo } of pages) {
      // nginx looks files up by the decoded URL.
      const route = seo.path === '/' ? 'index' : decodeURIComponent(seo.path).slice(1)
      const html = template.replace(block, () => renderSeo(seo))
      const pageFile = resolveOutput(outDir, path.join('_pages', route + '.html'))
      await fs.mkdir(path.dirname(pageFile), { recursive: true })
      await fs.writeFile(pageFile, html)

      if (/^(collections(?:\/[^/]+)?|page\/[^/]+|search)$/.test(route)) {
        const routeFile = resolveOutput(outDir, path.join(route, 'index.html'))
        await fs.mkdir(path.dirname(routeFile), { recursive: true })
        await fs.writeFile(routeFile, html)
      }
    }

    const entries = pages.filter(({ seo }) => !seo.noindex).map(({ seo, updatedAt }) =>
      `  <url><loc>${SITE_URL}${seo.path}</loc>${updatedAt ? `<lastmod>${updatedAt}</lastmod>` : ''}</url>`)
    await fs.writeFile(path.join(outDir, 'sitemap.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`)
    console.log(`Wrote sitemap.xml and per-page HTML for ${pages.length} pages.`)
  }
} finally {
  await vite.close()
}
