import React, { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import DOMPurify from 'dompurify'
import { collections, money, discount, thumb } from '../store.js'
import { useStoreData } from '../store-context.jsx'
import { useCart } from '../cart.jsx'
import ProductCard from '../components/ProductCard.jsx'
import { trackMetaEvent } from '../meta-pixel.js'
import { missingSeo, productSeo } from '../seo.js'
import { useSeo } from '../use-seo.js'
export default function Product() {
  const { handle } = useParams(); const { products, byHandle, loading, error, site } = useStoreData(); const p = byHandle[handle]; const { add } = useCart()
  const [img, setImg] = useState(0); const [vi, setVi] = useState(0); const [qty, setQty] = useState(1)
  useEffect(() => { setImg(0); setVi(0); setQty(1); window.scrollTo(0, 0) }, [handle])
  useEffect(() => {
    if (p) {
      trackMetaEvent('ViewContent', {
        content_ids: [p.h],
        content_name: p.t,
        content_type: 'product',
        value: p.v[0]?.price ?? p.price,
        currency: 'INR',
      })
    }
  }, [handle, p?.h])
  useSeo(p ? productSeo(p) : loading || error ? null : missingSeo('Product not found'))
  if (!p && (loading || error)) return null // the error itself is shown above by App
  if (!p) return <div className="wrap empty">Product not found. <Link className="link-u" to="/collections/all">Shop all</Link></div>
  const v = p.v[vi]; const price = v?.price ?? p.price; const compare = v?.compare ?? p.compare
  const vname = v?.name || 'Default Title'
  const col = p.type === 'Tote Bags' ? 'tote-bags' : p.type === 'Beer Mugs' ? 'beer-mugs' : p.type === 'combo' ? 'combos' : 'mugs'
  const productTags = new Set((p.tags || []).map(tag => tag.toLowerCase()))
  const related = products
    .map((product, index) => ({
      product,
      index,
      sharedTags: (product.tags || []).reduce(
        (count, tag) => count + Number(productTags.has(tag.toLowerCase())),
        0,
      ),
    }))
    .filter(({ product }) => product.type === p.type && product.h !== p.h && !product.sold)
    .sort((a, b) => b.sharedTags - a.sharedTags || a.index - b.index)
    .slice(0, 4)
  const lines = p.d.split('\n').filter(Boolean)
  return (<div className="wrap">
    <div className="crumbs"><Link to="/">Home</Link> / <Link to={'/collections/' + col}>{collections[col].title}</Link> / {p.t}</div>
    <div className="pdp">
      <div className="gallery"><div className="main"><img src={thumb(p.img[img], 1000)} alt={p.t} /></div>
        {p.img.length > 1 && <div className="thumbs">{p.img.map((u, n) => <button key={u} className={n === img ? 'on' : ''} onClick={() => setImg(n)}><img src={thumb(u, 160)} alt="" /></button>)}</div>}</div>
      <div>
        <div className="p-price">{money(price)}{compare > price && <><s>{money(compare)}</s><small>Save {discount({ price, compare })}%</small></>}</div>
        <h1>{p.t}</h1>
        {p.mat && <p style={{ marginTop: 14 }}>Material: {p.mat}</p>}
        {p.v.length > 1 && <div className="opts">{p.v.map((x, n) => <button key={x.name} className={n === vi ? 'on' : ''} onClick={() => setVi(n)}>{x.name}</button>)}</div>}
        <div className="buy">
          <div className="r"><div className="qty"><button onClick={() => setQty(Math.max(1, qty - 1))}>−</button><span>{qty}</span><button onClick={() => setQty(qty + 1)}>+</button></div>
            <button className="btn block" disabled={p.sold} onClick={() => add(p.h, vname, qty)}>{p.sold ? 'Sold out' : 'Add to cart'}</button></div>
          <button className="btn outline block" disabled={p.sold} onClick={() => add(p.h, vname, qty)}>Buy Now</button>
        </div>
        <div className="acc">
          <details open><summary>Description</summary>{p.dh
            ? <div className="rte" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(p.dh) }} />
            : lines.map((l, n) => <p key={n}>{l}</p>)}</details>
          <details><summary>Shipping & delivery</summary><p>{site.deliveryText}</p></details>
          <details><summary>Care instructions</summary><p>{site.careText}</p></details>
        </div>
      </div>
    </div>
    <section className="section"><div className="sec-head"><h2>You may also like</h2></div><div className="grid">{related.map(({ product }) => <ProductCard key={product.h} p={product} />)}</div></section>
  </div>)
}
