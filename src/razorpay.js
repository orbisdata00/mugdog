// Razorpay Magic Checkout (https://razorpay.com/docs/payments/magic-checkout/web/).
// There is deliberately no Standard Checkout fallback: if Magic Checkout cannot start,
// the customer sees an error instead of a different checkout.
const MAGIC_CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/magic-checkout.js'
const BACKEND_REQUEST_TIMEOUT = 20000
const STATUS_POLL_ATTEMPTS = 8
const STATUS_POLL_INTERVAL = 2500

let sdkPromise
let checkoutInFlight = false

function getCheckoutConfig() {
  const backendUrl = import.meta.env.VITE_RAZORPAY_BACKEND_URL?.trim()
  const key = import.meta.env.VITE_RAZORPAY_KEY_ID?.trim()
  if (!backendUrl) throw new Error('Checkout is not configured: VITE_RAZORPAY_BACKEND_URL is missing.')
  if (!key || !/^rzp_(live|test)_[A-Za-z0-9]+$/.test(key)) throw new Error('Checkout is not configured: VITE_RAZORPAY_KEY_ID is missing or invalid.')
  let baseUrl
  try {
    baseUrl = new URL(backendUrl)
  } catch {
    throw new Error('VITE_RAZORPAY_BACKEND_URL must be a valid HTTPS URL.')
  }
  if (baseUrl.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(baseUrl.hostname)) {
    throw new Error('VITE_RAZORPAY_BACKEND_URL must use HTTPS.')
  }
  return { backendOrigin: baseUrl.origin, key }
}

async function requestBackend(path, body, backendOrigin) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), BACKEND_REQUEST_TIMEOUT)
  try {
    let response
    try {
      response = await fetch(new URL(path, backendOrigin), {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        cache: 'no-store',
      })
    } catch (reason) {
      if (reason instanceof Error && reason.name === 'AbortError') {
        throw new Error('The checkout service took too long to respond. Please try again.')
      }
      throw new Error('Unable to reach the checkout service. Please check your connection and try again.')
    }
    let result
    try {
      result = await response.json()
    } catch {
      throw new Error('The checkout service returned an invalid response.')
    }
    if (!result || typeof result !== 'object') throw new Error('The checkout service returned an invalid response.')
    if (!response.ok) {
      throw new Error(typeof result.message === 'string' ? result.message : 'Unable to continue with checkout.')
    }
    return result
  } finally {
    window.clearTimeout(timeout)
  }
}

function loadMagicCheckoutSdk() {
  if (sdkPromise) return sdkPromise
  sdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = MAGIC_CHECKOUT_SCRIPT_URL
    script.async = true
    script.onload = () => {
      if (window.Razorpay) resolve(window.Razorpay)
      else {
        sdkPromise = null
        reject(new Error('Razorpay Magic Checkout could not be loaded. Please try again.'))
      }
    }
    script.onerror = () => {
      sdkPromise = null
      script.remove()
      reject(new Error('Unable to load Razorpay Magic Checkout. Check your connection and try again.'))
    }
    document.head.appendChild(script)
  })
  return sdkPromise
}

function getOrder(result, key) {
  if (
    !result
    || typeof result.id !== 'string'
    || !/^order_[A-Za-z0-9]+$/.test(result.id)
    || !Number.isSafeInteger(result.amount)
    || result.amount <= 0
    || result.currency !== 'INR'
    || result.lineItemsTotal !== result.amount
  ) {
    throw new Error('The checkout service returned an invalid Magic Checkout order.')
  }
  if (result.keyId !== key) {
    throw new Error('Checkout is misconfigured: the storefront and server use different Razorpay keys.')
  }
  return result
}

const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms))

async function waitForConfirmation(orderId, backendOrigin, initial) {
  let view = initial
  for (let attempt = 0; attempt < STATUS_POLL_ATTEMPTS && view?.status !== 'confirmed' && view?.status !== 'review'; attempt += 1) {
    await wait(STATUS_POLL_INTERVAL)
    try {
      view = await requestBackend(`/api/razorpay/orders/${encodeURIComponent(orderId)}/status`, undefined, backendOrigin)
    } catch {
      // keep polling; the backend webhook/reconciler will finish the order
    }
  }
  return view
}

function toResult(view, orderId) {
  return {
    status: view?.status || 'processing',
    orderId,
    shopifyOrderName: view?.shopifyOrderName || null,
    cod: Boolean(view?.cod),
  }
}

export async function createRazorpayCheckout(lines, { onCheckoutStart } = {}) {
  if (!lines.length) throw new Error('Your cart is empty.')
  if (checkoutInFlight) throw new Error('Checkout is already open.')
  checkoutInFlight = true
  try {
    const { backendOrigin, key } = getCheckoutConfig()
    const items = lines.map(line => {
      const variantId = line.p.v.find(variant => variant.name === line.variant)?.id
      if (!variantId) throw new Error('A product variant is unavailable. Please reload the store and try again.')
      return { productHandle: line.p.h, variantId, quantity: line.qty }
    })

    const [Razorpay, orderResult] = await Promise.all([
      loadMagicCheckoutSdk(),
      requestBackend('/api/razorpay/orders', { items }, backendOrigin),
    ])
    const order = getOrder(orderResult, key)

    return await new Promise((resolve, reject) => {
      let settled = false
      const settle = (callback, value) => {
        if (settled) return
        settled = true
        callback(value)
      }

      const checkout = new Razorpay({
        key,
        one_click_checkout: true,
        name: 'Mugdog',
        order_id: order.id,
        show_coupons: true,
        image: `${window.location.origin}/mugdog-logo.png`,
        theme: { color: '#222222' },
        handler: async payment => {
          try {
            if (payment?.razorpay_order_id !== order.id || !payment?.razorpay_payment_id || !payment?.razorpay_signature) {
              // No usable callback data: the server confirms via webhook. Poll for it.
              settle(resolve, toResult(await waitForConfirmation(order.id, backendOrigin, null), order.id))
              return
            }
            const verification = await requestBackend('/api/razorpay/verify', {
              razorpay_order_id: payment.razorpay_order_id,
              razorpay_payment_id: payment.razorpay_payment_id,
              razorpay_signature: payment.razorpay_signature,
            }, backendOrigin)
            if (verification.verified !== true) {
              throw new Error('Payment could not be verified. Please contact us before retrying.')
            }
            settle(resolve, toResult(await waitForConfirmation(order.id, backendOrigin, verification), order.id))
          } catch (reason) {
            settle(reject, reason instanceof Error ? reason : new Error('Unable to verify your payment. Please contact us.'))
          }
        },
        modal: {
          confirm_close: true,
          ondismiss: () => settle(resolve, { status: 'dismissed', orderId: order.id }),
        },
      })

      // Magic Checkout's analytics events (initiate, otp_initiated, coupon_applied, ...)
      // are emitted only by the Magic Checkout SDK: they are the runtime evidence that
      // Magic Checkout, not Standard Checkout, is running.
      if (typeof checkout.on === 'function') {
        checkout.on('mx-analytics', event => {
          if (import.meta.env.DEV || window.localStorage?.getItem('mugdog-debug-checkout') === '1') {
            console.info('[Razorpay Magic Checkout]', event)
          }
        })
      }

      try {
        onCheckoutStart?.()
        checkout.open()
      } catch (reason) {
        settle(reject, reason instanceof Error ? reason : new Error('Unable to open Razorpay Magic Checkout.'))
      }
    })
  } finally {
    checkoutInFlight = false
  }
}
