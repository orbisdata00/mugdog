import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCart } from '../cart.jsx'
import { createRazorpayCheckout } from '../razorpay.js'
import { money, thumb } from '../store.js'
import { trackMetaEvent } from '../meta-pixel.js'
export default function CartDrawer() {
  const { open, setOpen, lines, total, setQty } = useCart()
  const [checkingOut, setCheckingOut] = useState(false)
  const [checkoutError, setCheckoutError] = useState('')
  const [checkoutNotice, setCheckoutNotice] = useState('')
  if (!open) return null
  const checkout = async () => {
    setCheckingOut(true)
    setCheckoutError('')
    setCheckoutNotice('')
    try {
      const result = await createRazorpayCheckout(lines, {
        onCheckoutStart: () => trackMetaEvent('InitiateCheckout', {
          content_ids: lines.map(line => line.p.h),
          content_type: 'product',
          contents: lines.map(line => ({
            id: line.p.h,
            quantity: line.qty,
            item_price: line.price,
          })),
          value: total,
          currency: 'INR',
          num_items: lines.reduce((quantity, line) => quantity + line.qty, 0),
        }),
      })
      const ref = result.shopifyOrderName ? `Order ${result.shopifyOrderName}` : `Reference ${result.orderId}`
      if (result.status === 'confirmed') {
        // Cart is cleared only once the server has verified payment and created the Shopify order.
        lines.forEach(line => setQty(line.k, 0))
        setCheckoutNotice(result.cod
          ? `Order placed with Cash on Delivery. ${ref}.`
          : `Payment confirmed and order placed. ${ref}.`)
      } else if (result.status === 'processing') {
        setCheckoutError(`We received your ${result.cod ? 'COD order' : 'payment'} and are finalising your order (${ref}). Please do not pay again; you will receive a confirmation shortly.`)
      } else if (result.status === 'review') {
        setCheckoutError(`We received your payment, but the order needs a quick manual check (${ref}). Please do not pay again; we will contact you.`)
      } else if (result.status === 'failed') {
        setCheckoutError('The payment failed. No money was taken for this order; you can try again.')
      }
    } catch (reason) {
      setCheckoutError(reason instanceof Error ? reason.message : 'Unable to start checkout.')
    } finally {
      setCheckingOut(false)
    }
  }
  return (<>
    <div className="scrim" onClick={() => setOpen(false)} />
    <aside className="drawer" aria-label="Cart">
      <header>Your cart <button onClick={() => setOpen(false)} aria-label="Close">✕</button></header>
      <div className="lines">
        {!lines.length && <div className="empty">{checkoutNotice || 'Your cart is empty.'}</div>}
        {lines.map(l => (
          <div className="line" key={l.k}>
            <img src={thumb(l.p.img[0], 160)} alt="" />
            <div><Link to={'/products/' + l.p.h} onClick={() => setOpen(false)}>{l.p.t}</Link>
              {l.variant !== 'Default Title' && <div style={{color:'var(--muted)'}}>{l.variant}</div>}
              <div>{money(l.price)}</div>
              <div className="q"><button onClick={() => setQty(l.k, l.qty - 1)}>−</button>{l.qty}<button onClick={() => setQty(l.k, l.qty + 1)}>+</button></div></div>
          </div>))}
      </div>
      {lines.length > 0 && <footer>
        <div className="tot"><span>Subtotal</span><b style={{fontWeight:500}}>{money(total)}</b></div>
        <button className="btn block" onClick={checkout} disabled={checkingOut}>{checkingOut ? 'Opening checkout...' : 'Checkout'}</button>
        {checkoutError && <p role="alert" style={{color:'var(--sale)',textAlign:'center'}}>{checkoutError}</p>}
      </footer>}
    </aside></>)
}
