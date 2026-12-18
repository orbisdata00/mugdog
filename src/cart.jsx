import React, { createContext, useContext, useEffect, useState } from 'react'
import { useStoreData } from './store-context.jsx'
import { trackMetaEvent } from './meta-pixel.js'
const Ctx = createContext(null)
export const useCart = () => useContext(Ctx)
export function CartProvider({ children }) {
  const { byHandle } = useStoreData()
  const [items, setItems] = useState(() => { try { return JSON.parse(localStorage.getItem('mugdog-cart')) || [] } catch { return [] } })
  const [open, setOpen] = useState(false)
  useEffect(() => { try { localStorage.setItem('mugdog-cart', JSON.stringify(items)) } catch {} }, [items])
  const key = (h, v) => h + '|' + v
  const add = (h, variant = 'Default Title', qty = 1) => {
    const product = byHandle[h]
    const selectedVariant = product?.v.find(item => item.name === variant)
    if (product) {
      const price = selectedVariant?.price ?? product.price
      trackMetaEvent('AddToCart', {
        content_ids: [h],
        content_name: product.t,
        content_type: 'product',
        contents: [{ id: h, quantity: qty, item_price: price }],
        value: price * qty,
        currency: 'INR',
      })
    }
    setItems(it => { const k = key(h, variant); const f = it.find(i => i.k === k); return f ? it.map(i => i.k === k ? { ...i, qty: i.qty + qty } : i) : [...it, { k, h, variant, qty }] })
    setOpen(true)
  }
  const setQty = (k, qty) => setItems(it => qty <= 0 ? it.filter(i => i.k !== k) : it.map(i => i.k === k ? { ...i, qty } : i))
  const lines = items.map(i => { const p = byHandle[i.h]; if (!p) return null; const v = p.v.find(v => v.name === i.variant); return { ...i, p, price: v?.price ?? p.price } }).filter(Boolean)
  const count = lines.reduce((a, l) => a + l.qty, 0)
  const total = lines.reduce((a, l) => a + l.qty * l.price, 0)
  return <Ctx.Provider value={{ lines, count, total, add, setQty, open, setOpen }}>{children}</Ctx.Provider>
}
