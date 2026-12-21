import { cleanFields, cleanMenus } from './site.js'

const API_VERSION = '2026-10'
const PAGE_SIZE = 250
const COLLECTION_PAGE_SIZE = 250
const PRODUCT_COLLECTION_PAGE_SIZE = 20
const PAGE_TIMEOUT = 8000
const PRODUCT_REFRESH_INTERVAL = 5 * 60 * 1000
const EXCLUDED_PRODUCT_TERMS = /stranger\s*things|hawkins|upside\s*down|be an eleven|steve harrington/i
const CART_CREATE_MUTATION = `mutation CreateCart($input: CartInput!) {
  cartCreate(input: $input) {
    cart {
      checkoutUrl
    }
    userErrors {
      message
    }
  }
}`

export const isShopifyConfigured = () => Boolean(import.meta.env.VITE_SHOPIFY_STORE_DOMAIN?.trim())

function getStorefrontConfig() {
  const domain = import.meta.env.VITE_SHOPIFY_STORE_DOMAIN?.trim()
  const token = import.meta.env.VITE_SHOPIFY_STOREFRONT_ACCESS_TOKEN?.trim()

  if (!domain) {
    throw new Error('Shopify checkout is not configured. Set the store domain.')
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/.test(domain)) {
    throw new Error('The Shopify store domain must use the format your-store.myshopify.com.')
  }

  return {
    endpoint: `https://${domain}/api/${API_VERSION}/graphql.json`,
    token,
  }
}

const productFields = includeTags => `
  handle
  title
  description
  descriptionHtml
  updatedAt
  seo { title description }
  productType
  ${includeTags ? 'tags' : ''}
  collections(first: ${PRODUCT_COLLECTION_PAGE_SIZE}) {
    nodes {
      handle
    }
  }
  availableForSale
  images(first: 10) {
    nodes {
      url
      altText
    }
  }
  variants(first: 20) {
    nodes {
      id
      sku
      title
      availableForSale
      price {
        amount
      }
      compareAtPrice {
        amount
      }
    }
  }
`

const productsQuery = includeTags => `query Products($first: Int!, $after: String) {
  products(first: $first, after: $after) {
    nodes {
      ${productFields(includeTags)}
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`

const newArrivalsQuery = includeTags => `query NewArrivals($handle: String!) {
  collection(handle: $handle) {
    handle
    title
    products(first: 8) {
      nodes {
        ${productFields(includeTags)}
      }
    }
  }
}`

const collectionsQuery = includeOrder => `query Collections($first: Int!, $after: String) {
  collections(first: $first, after: $after) {
    nodes {
      handle
      title
      description
      updatedAt
      seo { title description }
      ${includeOrder ? 'products(first: 250, sortKey: COLLECTION_DEFAULT) { nodes { handle } }' : ''}
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
}`

const MENUS_QUERY = `query MugdogMenus {
  main: menu(handle: "mugdog-main-menu") { items { title url items { title url } } }
  foot: menu(handle: "mugdog-footer") { items { title url items { title url } } }
}`

const SITE_QUERY = `query MugdogSite {
  site: metaobject(handle: { type: "mugdog_site", handle: "main" }) { fields { key value } }
}`

const PAGE_QUERY = `query MugdogPage($handle: String!) {
  page(handle: $handle) { title body seo { title description } }
}`

async function storefrontRequest(endpoint, query, variables, token) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers['X-Shopify-Storefront-Access-Token'] = token
  return fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query, variables }),
  })
}

function mapProduct(product) {
  const variants = product.variants.nodes.map(variant => ({
    id: variant.id,
    sku: variant.sku || '',
    name: variant.title,
    price: Number(variant.price.amount),
    compare: variant.compareAtPrice ? Number(variant.compareAtPrice.amount) : null,
    available: variant.availableForSale,
  }))
  const pricedVariants = variants.length ? variants : [{ price: 0, compare: null }]
  const prices = pricedVariants.map(variant => variant.price)
  const comparePrices = pricedVariants.map(variant => variant.compare).filter(price => price != null)
  const type = product.productType || ''

  return {
    h: product.handle,
    t: product.title,
    d: product.description || '',
    dh: product.descriptionHtml || '',
    seo: product.seo,
    updatedAt: product.updatedAt,
    type,
    cat: type,
    tags: product.tags || [],
    collections: product.collections.nodes.map(collection => collection.handle),
    img: product.images.nodes.map(image => image.url),
    price: Math.min(...prices),
    compare: comparePrices.length ? Math.min(...comparePrices) : null,
    v: variants,
    sold: !product.availableForSale,
    mat: '',
  }
}

async function storefrontQuery(query, variables, authenticatedQuery = query) {
  const { endpoint, token } = getStorefrontConfig()
  let response = await storefrontRequest(endpoint, authenticatedQuery, variables, token)
  if (response.status === 401 && token) {
    response = await storefrontRequest(endpoint, query, variables, null)
  }
  if (!response.ok) {
    throw new Error(`Shopify request failed (${response.status}). Check the store domain and Storefront API access.`)
  }

  const result = await response.json()
  if (result.errors?.length) {
    throw new Error(`Shopify could not load catalog data: ${result.errors.map(error => error.message).join('; ')}`)
  }
  return result
}

async function fetchCollections(includeOrder) {
  const collections = []
  let after = null
  do {
    const result = await storefrontQuery(collectionsQuery(includeOrder), { first: COLLECTION_PAGE_SIZE, after })
    if (!result.data?.collections) {
      throw new Error('Shopify returned an unexpected response while loading collections.')
    }

    const { nodes, pageInfo } = result.data.collections
    collections.push(...nodes)
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (after)
  return collections
}

// Menus and settings load separately, so a problem with one never affects the other.
// `null` means "could not load": the caller keeps what it already has.
export async function fetchSiteContent() {
  const loadMenus = async () => {
    try {
      return cleanMenus((await storefrontQuery(MENUS_QUERY, {})).data)
    } catch (reason) {
      console.warn('Shopify menus unavailable, keeping the current ones:', reason.message)
      return null
    }
  }
  const loadFields = async () => {
    try {
      return cleanFields((await storefrontQuery(SITE_QUERY, {})).data?.site?.fields)
    } catch (reason) {
      console.warn('Shopify site settings unavailable, keeping the current ones:', reason.message)
      return null
    }
  }
  const [menus, fields] = await Promise.all([loadMenus(), loadFields()])
  return { menus, fields }
}

// Resolves to null when the page does not exist; rejects when Shopify can't be reached.
export async function fetchShopifyPage(handle) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Shopify took too long to respond.')), PAGE_TIMEOUT)
  })
  try {
    const result = await Promise.race([storefrontQuery(PAGE_QUERY, { handle }), timeout])
    return result.data?.page || null
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchShopifyCatalog({ onCollectionsLoaded } = {}) {
  const { token } = getStorefrontConfig()
  let collectionNodes
  try {
    collectionNodes = await fetchCollections(true)
  } catch {
    // The manual order is optional: without it collections keep the catalog order.
    collectionNodes = await fetchCollections(false)
  }
  const collections = collectionNodes.map(({ products: _ordered, ...collection }) => collection)
  // collection handle -> product handle -> position
  const collectionOrder = new Map(collectionNodes.map(({ handle, products: ordered }) =>
    [handle, new Map((ordered?.nodes || []).map((product, position) => [product.handle, position]))],
  ))
  onCollectionsLoaded?.()

  const products = []
  let after = null
  do {
    const result = await storefrontQuery(
      productsQuery(false),
      { first: PAGE_SIZE, after },
      productsQuery(Boolean(token)),
    )
    if (!result.data?.products) {
      throw new Error('Shopify returned an unexpected response while loading products.')
    }

    const { nodes, pageInfo } = result.data.products
    products.push(...nodes
      .filter(product => !EXCLUDED_PRODUCT_TERMS.test([
        product.handle,
        product.title,
        product.description,
        ...(product.tags || []),
      ].join(' ')))
      .map(mapProduct))
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (after)

  const normalizeCollectionName = value => value.replace(/[^a-z]/gi, '').toLowerCase()
  const newArrivalsCollection = collections.find(collection =>
    normalizeCollectionName(`${collection.handle} ${collection.title}`).includes('newarrival'),
  )
  const newArrivalsHandle = newArrivalsCollection?.handle || 'new-arrivals'
  const arrivalsResult = await storefrontQuery(
    newArrivalsQuery(false),
    { handle: newArrivalsHandle },
    newArrivalsQuery(Boolean(token)),
  )
  const arrivalCollection = arrivalsResult.data?.collection
  const newArrivals = arrivalCollection
    ? {
        handle: arrivalCollection.handle,
        title: arrivalCollection.title,
        products: arrivalCollection.products.nodes
          .filter(product => !EXCLUDED_PRODUCT_TERMS.test([
            product.handle,
            product.title,
            product.description,
            ...(product.tags || []),
          ].join(' ')))
          .map(mapProduct),
      }
    : null

  return { products, collections, collectionOrder, newArrivals }
}

export { PRODUCT_REFRESH_INTERVAL }

export async function createShopifyCheckout(lines) {
  if (!lines.length) {
    throw new Error('Your cart is empty.')
  }
  if (lines.some(line => !line.variantId)) {
    throw new Error('Shopify product variants are unavailable. Configure the Shopify Storefront API and reload the store.')
  }

  const { endpoint, token } = getStorefrontConfig()
  const variables = {
    input: {
      lines: lines.map(line => ({
        merchandiseId: line.variantId,
        quantity: line.qty,
      })),
    },
  }
  let response = await storefrontRequest(endpoint, CART_CREATE_MUTATION, variables, token)
  if (response.status === 401 && token) {
    response = await storefrontRequest(endpoint, CART_CREATE_MUTATION, variables, null)
  }

  if (!response.ok) {
    throw new Error(`Shopify checkout request failed (${response.status}). Please try again.`)
  }

  const result = await response.json()
  if (result.errors?.length) {
    throw new Error(`Shopify could not start checkout: ${result.errors.map(error => error.message).join('; ')}`)
  }

  const { cart, userErrors } = result.data?.cartCreate || {}
  if (userErrors?.length) {
    throw new Error(`Shopify could not start checkout: ${userErrors.map(error => error.message).join('; ')}`)
  }
  if (!cart?.checkoutUrl) {
    throw new Error('Shopify did not return a checkout link. Please try again.')
  }

  const checkoutUrl = new URL(cart.checkoutUrl)
  if (checkoutUrl.protocol !== 'https:') {
    throw new Error('Shopify returned an invalid checkout link.')
  }

  return checkoutUrl.href
}
