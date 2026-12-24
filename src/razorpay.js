const CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js'
const BACKEND_REQUEST_TIMEOUT = 15000

let checkoutSdkPromise

function getCheckoutConfig() {
  const backendUrl = import.meta.env.VITE_RAZORPAY_BACKEND_URL?.trim()
  const key = import.meta.env.VITE_RAZORPAY_KEY_ID?.trim()

  if (!backendUrl) {
    throw new Error('Razorpay checkout is not configured. Set VITE_RAZORPAY_BACKEND_URL.')
  }
  if (!key) {
    throw new Error('Razorpay checkout is not configured. Set VITE_RAZORPAY_KEY_ID.')
  }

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
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
    } catch (reason) {
      if (reason instanceof Error && reason.name === 'AbortError') {
        throw new Error('The Razorpay checkout service took too long to respond. Please try again.')
      }
      throw new Error('Unable to reach the Razorpay checkout service. Please try again.')
    }

    let result
    try {
      result = await response.json()
    } catch {
      throw new Error('The Razorpay checkout service returned an invalid response.')
    }

    if (!result || typeof result !== 'object') {
      throw new Error('The Razorpay checkout service returned an invalid response.')
    }
    if (!response.ok) {
      const message = typeof result.message === 'string'
        ? result.message
        : typeof result.error === 'string' ? result.error : 'Unable to continue with Razorpay checkout.'
      throw new Error(message)
    }
    return result
  } finally {
    window.clearTimeout(timeout)
  }
}

function loadCheckoutSdk() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay)
  if (checkoutSdkPromise) return checkoutSdkPromise

  checkoutSdkPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = CHECKOUT_SCRIPT_URL
    script.async = true
    script.onload = () => {
      if (window.Razorpay) {
        resolve(window.Razorpay)
      } else {
        checkoutSdkPromise = null
        reject(new Error('Razorpay checkout could not be loaded. Please try again.'))
      }
    }
    script.onerror = () => {
      checkoutSdkPromise = null
      script.remove()
      reject(new Error('Unable to load Razorpay checkout. Check your connection and try again.'))
    }
    document.head.appendChild(script)
  })

  return checkoutSdkPromise
}

function getOrder(result) {
  const order = result && typeof result === 'object' ? result.order || result : null
  if (
    !order
    || typeof order !== 'object'
    || typeof order.id !== 'string'
    || !/^order_[A-Za-z0-9]+$/.test(order.id)
    || !Number.isSafeInteger(order.amount)
    || order.amount <= 0
    || order.currency !== 'INR'
  ) {
    throw new Error('The Razorpay service returned an invalid order.')
  }
  return order
}

export async function createRazorpayCheckout(lines, { onCheckoutStart } = {}) {
  if (!lines.length) throw new Error('Your cart is empty.')

  const { backendOrigin, key } = getCheckoutConfig()
  const items = lines.map(line => {
    const variantId = line.p.v.find(variant => variant.name === line.variant)?.id
    if (!variantId) {
      throw new Error('A product variant is unavailable. Please reload the store and try again.')
    }
    return {
      productHandle: line.p.h,
      variantId,
      quantity: line.qty,
    }
  })

  const Razorpay = await loadCheckoutSdk()
  const order = getOrder(await requestBackend('/api/razorpay/orders', { items }, backendOrigin))

  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (callback, value) => {
      if (settled) return
      settled = true
      callback(value)
    }

    const checkout = new Razorpay({
      key,
      amount: order.amount,
      currency: order.currency,
      order_id: order.id,
      name: 'Mugdog',
      description: 'Order from Mugdog',
      image: `${window.location.origin}/mugdog-logo.png`,
      handler: async payment => {
        if (
          payment.razorpay_order_id !== order.id
          || !payment.razorpay_payment_id
          || !payment.razorpay_signature
        ) {
          settle(reject, new Error('Razorpay returned incomplete payment details. Please contact us before retrying.'))
          return
        }

        try {
          const verification = await requestBackend('/api/razorpay/verify', {
            razorpay_order_id: payment.razorpay_order_id,
            razorpay_payment_id: payment.razorpay_payment_id,
            razorpay_signature: payment.razorpay_signature,
          }, backendOrigin)
          if (verification.verified !== true) {
            throw new Error('Payment could not be verified. Please contact us before retrying.')
          }
          settle(resolve, { status: 'paid', orderId: order.id })
        } catch (reason) {
          settle(reject, reason instanceof Error ? reason : new Error('Unable to verify your payment. Please contact us.'))
        }
      },
      modal: {
        ondismiss: () => settle(resolve, { status: 'dismissed' }),
      },
      theme: { color: '#222222' },
    })

    try {
      onCheckoutStart?.()
      checkout.open()
    } catch (reason) {
      settle(reject, reason instanceof Error ? reason : new Error('Unable to open Razorpay checkout.'))
    }
  })
}
