const API_VERSION = '2026-10'
const PAGE_SIZE = 250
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

const productsQuery = includeTags => `query Products($first: Int!, $after: String) {
  products(first: $first, after: $after) {
    nodes {
      handle
      title
      description
      descriptionHtml
      productType
      ${includeTags ? 'tags' : ''}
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
    img: product.images.nodes.map(image => image.url),
    price: Math.min(...prices),
    compare: comparePrices.length ? Math.min(...comparePrices) : null,
    v: variants,
    sold: !product.availableForSale,
    mat: '',
  }
}

export async function fetchShopifyProducts() {
  const { endpoint, token } = getStorefrontConfig()
  const allProducts = []
  let after = null

  do {
    const variables = { first: PAGE_SIZE, after }
    let response = await storefrontRequest(endpoint, productsQuery(Boolean(token)), variables, token)
    if (response.status === 401 && token) {
      response = await storefrontRequest(endpoint, productsQuery(false), variables, null)
    }
    if (!response.ok) {
      throw new Error(`Shopify request failed (${response.status}). Check the store domain and Storefront API access.`)
    }

    const result = await response.json()
    if (result.errors?.length) {
      throw new Error(`Shopify could not load products: ${result.errors.map(error => error.message).join('; ')}`)
    }
    if (!result.data?.products) {
      throw new Error('Shopify returned an unexpected response while loading products.')
    }

    const { nodes, pageInfo } = result.data.products
    allProducts.push(...nodes
      .filter(product => !EXCLUDED_PRODUCT_TERMS.test([
        product.handle,
        product.title,
        product.description,
        ...(product.tags || []),
      ].join(' ')))
      .map(mapProduct))
    after = pageInfo.hasNextPage ? pageInfo.endCursor : null
  } while (after)

  return allProducts
}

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
