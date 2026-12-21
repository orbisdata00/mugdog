import React, { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import ProductCard from '../components/ProductCard.jsx'
import { builtInCollection, search } from '../store.js'
import { useStoreData } from '../store-context.jsx'
import { collectionSeo, missingSeo } from '../seo.js'
import { useSeo } from '../use-seo.js'
const PER = 24
// "*" stands for every other Shopify collection; unknown handles and repeats are dropped.
const chipHandles = (chips, shopifyCollections) => {
  const shopify = shopifyCollections.map(item => item.handle)
  const handles = chips.flatMap(chip => chip === '*' ? shopify.filter(handle => !chips.includes(handle)) : [chip])
  return [...new Set(handles)].filter(handle => shopify.includes(handle) || builtInCollection(handle))
}
export default function Collection({ mode }) {
  const { products, shopifyCollections, productsIn, collectionTitle, site, loading, error } = useStoreData()
  const { slug = 'all' } = useParams(); const [sp, setSp] = useSearchParams()
  const q = sp.get('q') || ''; const [sort, setSort] = useState('featured'); const [page, setPage] = useState(1); const [avail, setAvail] = useState(false)
  const title = mode === 'search' ? `Search: “${q}”` : (collectionTitle(slug) || 'Shop All')
  const items = useMemo(() => {
    let l = mode === 'search' ? search(products, q) : productsIn(slug)
    if (avail) l = l.filter(p => !p.sold)
    const s = { 'price-asc': (a, b) => a.price - b.price, 'price-desc': (a, b) => b.price - a.price, 'az': (a, b) => a.t.localeCompare(b.t), 'za': (a, b) => b.t.localeCompare(a.t) }[sort]
    return s ? [...l].sort(s) : l
  }, [mode, slug, q, sort, avail, products, productsIn])
  useEffect(() => { setPage(1); window.scrollTo(0, 0) }, [slug, q, sort, avail])
  useSeo(mode === 'search' ? missingSeo(q ? `Search: ${q}` : 'Search')
    : loading || error ? null
    : collectionTitle(slug) ? collectionSeo(slug, title, shopifyCollections.find(item => item.handle === slug), productsIn(slug)[0]?.img[0])
    : missingSeo('Collection not found'))
  const pages = Math.ceil(items.length / PER); const shown = items.slice((page - 1) * PER, page * PER)
  return (<div className="wrap">
    <div className="crumbs"><Link to="/">Home</Link> &nbsp;/&nbsp; {title}</div>
    <div className="col-head"><h1>{title}</h1><span style={{ color: 'var(--muted)' }}>{items.length} products</span></div>
    {mode !== 'search' && <div className="chips" style={{ marginTop: 16 }}>
      {chipHandles(site.chips, shopifyCollections).map(s => <Link key={s} to={'/collections/' + s} className={'chip' + (s === slug ? ' on' : '')}>{collectionTitle(s)}</Link>)}
    </div>}
    <div className="toolbar">
      <label><input type="checkbox" checked={avail} onChange={e => setAvail(e.target.checked)} /> In stock only</label>
      <label>Sort: <select value={sort} onChange={e => setSort(e.target.value)}>
        <option value="featured">Featured</option><option value="price-asc">Price, low to high</option><option value="price-desc">Price, high to low</option><option value="az">A–Z</option><option value="za">Z–A</option></select></label>
    </div>
    {shown.length ? <div className="grid">{shown.map(p => <ProductCard key={p.h} p={p} />)}</div> : <div className="empty">No products found.</div>}
    {pages > 1 && <div className="pager">{Array.from({ length: pages }, (_, n) => <button key={n} className={n + 1 === page ? 'on' : ''} onClick={() => { setPage(n + 1); window.scrollTo(0, 0) }}>{n + 1}</button>)}</div>}
  </div>)
}
