const API_VERSION = '2026-10'
const PAGE_SIZE = 250
const COLLECTION_PAGE_SIZE = 250
const PRODUCT_COLLECTION_PAGE_SIZE = 20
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

const COLLECTIONS_QUERY = `query Collections($first: Int!, $after: String) {
  collections(first: $first, after: $after) {
    nodes {
      handle
      title
    }
    pageInfo {
      hasNextPage
      endCursor
    }
  }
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

export async function fetchShopifyCatalog() {
  const { endpoint, token } = getStorefrontConfig()
  const fetchConnection = async (query, variables, authenticatedQuery = query) => {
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

  const products = []
  let after = null
  do {
    const result = await fetchConnection(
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

  const collections = []
  after = null
  do {
    const result = await fetchConnection(COLLECTIONS_QUERY, { first: COLLECTION_PAGE_SIZE, after })
    if (!result.data?.collections) {
      throw new Error('Shopify returned an unexpected response while loading collections.')
    }

    const { nodes, pageInfo } = result.data.collections
    collections.push(...nodes)
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (after)

  const normalizeCollectionName = value => value.replace(/[^a-z]/gi, '').toLowerCase()
  const newArrivalsCollection = collections.find(collection =>
    normalizeCollectionName(`${collection.handle} ${collection.title}`).includes('newarrival'),
  )
  const newArrivalsHandle = newArrivalsCollection?.handle || 'new-arrivals'
  const arrivalsResult = await fetchConnection(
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

  return { products, collections, newArrivals }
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
