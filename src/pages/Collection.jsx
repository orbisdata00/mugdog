import React, { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import ProductCard from '../components/ProductCard.jsx'
import { collections, inCollection, search } from '../store.js'
import { useStoreData } from '../store-context.jsx'
const PER = 24
export default function Collection({ mode }) {
  const { products, shopifyCollections } = useStoreData()
  const { slug = 'all' } = useParams(); const [sp, setSp] = useSearchParams()
  const q = sp.get('q') || ''; const [sort, setSort] = useState('featured'); const [page, setPage] = useState(1); const [avail, setAvail] = useState(false)
  const title = mode === 'search' ? `Search: “${q}”` : (shopifyCollections.find(item => item.handle === slug)?.title || collections[slug]?.title || 'Shop All')
  const items = useMemo(() => {
    let l = mode === 'search' ? search(products, q) : inCollection(products, slug, shopifyCollections)
    if (avail) l = l.filter(p => !p.sold)
    const s = { 'price-asc': (a, b) => a.price - b.price, 'price-desc': (a, b) => b.price - a.price, 'az': (a, b) => a.t.localeCompare(b.t), 'za': (a, b) => b.t.localeCompare(a.t) }[sort]
    return s ? [...l].sort(s) : l
  }, [mode, slug, q, sort, avail, products, shopifyCollections])
  useEffect(() => { setPage(1); window.scrollTo(0, 0) }, [slug, q, sort, avail])
  const pages = Math.ceil(items.length / PER); const shown = items.slice((page - 1) * PER, page * PER)
  const extraCollections = shopifyCollections.filter(item => !Object.hasOwn(collections, item.handle))
  return (<div className="wrap">
    <div className="crumbs"><Link to="/">Home</Link> &nbsp;/&nbsp; {title}</div>
    <div className="col-head"><h1>{title}</h1><span style={{ color: 'var(--muted)' }}>{items.length} products</span></div>
    {mode !== 'search' && <div className="chips" style={{ marginTop: 16 }}>
      {['all', 'mugs', 'beer-mugs', 'tote-bags', 'combos', 'couple', 'personalized', 'under-299', 'under-499'].map(s => <Link key={s} to={'/collections/' + s} className={'chip' + (s === slug ? ' on' : '')}>{shopifyCollections.find(item => item.handle === s)?.title || collections[s].title}</Link>)}
      {extraCollections.map(item => <Link key={item.handle} to={'/collections/' + item.handle} className={'chip' + (item.handle === slug ? ' on' : '')}>{item.title}</Link>)}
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
