import React, { useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { STORE, collections, search } from '../store.js'
import { useCart } from '../cart.jsx'
import { useStoreData } from '../store-context.jsx'
import CartDrawer from './CartDrawer.jsx'
import logo from '../../Untitled-1_logo_1_200x__2_-removebg-preview.avif'

const occasions = ['birthday', 'couple', 'friendship', 'corporate', 'personalized', 'under-299', 'under-499']
export function Logo() { return <Link to="/" className="logo"><img src={logo} alt={`${STORE.name} home`} /></Link> }

export function Header() {
  const nav = useNavigate(); const location = useLocation(); const { count, total, setOpen } = useCart()
  const { products, shopifyCollections } = useStoreData()
  const [q, setQ] = useState(''); const [menu, setMenu] = useState(false); const [searchOpen, setSearchOpen] = useState(false)
  const categoryHandles = ['mugs', 'beer-mugs', 'tote-bags', 'combos', 'bar-set']
  const extraCollections = shopifyCollections.filter(item => !Object.hasOwn(collections, item.handle))
  const showRecommendations = !location.pathname.startsWith('/collections/')
  const matchingProducts = q.trim() ? search(products, q).slice(0, 5) : []
  const recommendedCollections = ['mugs', 'beer-mugs', 'tote-bags', 'new-arrivals']
    .map(handle => shopifyCollections.find(item => item.handle === handle) || { handle, title: collections[handle]?.title || 'New Arrivals' })
    .filter((item, index, list) => list.findIndex(candidate => candidate.handle === item.handle) === index)
    .slice(0, 4)
  const go = e => {
    e.preventDefault()
    if (q.trim()) {
      nav('/search?q=' + encodeURIComponent(q.trim()))
      setSearchOpen(false)
      setMenu(false)
    }
  }
  return (<>
    <div className="announce">{STORE.announcement}</div>
    <header className={'header' + (menu ? ' open' : '')}>
      <div className="wrap">
        <div className="top">
          <Logo />
          <div className="search-wrap">
            <form className="searchbox" onSubmit={go} role="search">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
              <input
                value={q}
                onChange={e => setQ(e.target.value)}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
                onKeyDown={e => { if (e.key === 'Escape') setSearchOpen(false) }}
                placeholder="Search for…"
                aria-label="Search products"
                aria-autocomplete="list"
                aria-expanded={searchOpen}
              />
              <button type="submit" aria-label="Submit search">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
              </button>
            </form>
            {searchOpen && (q.trim() || showRecommendations) && <div className="search-suggestions">
              {q.trim() ? <>
                <span className="search-suggestions-title">Matching products</span>
                {matchingProducts.length
                  ? matchingProducts.map(product => <Link key={product.h} to={'/products/' + product.h} onClick={() => setSearchOpen(false)}>
                      <img src={product.img[0]} alt="" />
                      <span>{product.t}</span>
                    </Link>)
                  : <span className="search-no-results">No matching products yet. Press Enter to search all products.</span>}
                {matchingProducts.length > 0 && <button
                  type="button"
                  className="search-all"
                  onClick={() => {
                    nav('/search?q=' + encodeURIComponent(q.trim()))
                    setSearchOpen(false)
                    setMenu(false)
                  }}
                >View all results for “{q.trim()}”</button>}
              </> : showRecommendations && <>
                <span className="search-suggestions-title">Recommended searches</span>
                {recommendedCollections.map(collection => <Link key={collection.handle} to={'/collections/' + collection.handle} onClick={() => setSearchOpen(false)}>{collection.title}</Link>)}
              </>}
            </div>}
          </div>
          <Link to="/page/contact" className="pill"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 15-5 16 0"/></svg><span>Account</span></Link>
          <button className="pill dark" onClick={() => setOpen(true)} aria-label="Open cart">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 4h2l2.5 11h11L21 7H6"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/></svg>
            <span>{'₹' + total.toLocaleString('en-IN')} ({count})</span>
          </button>
          <button className="burger pill" onClick={() => setMenu(m => !m)} aria-label="Menu">☰</button>
        </div>
        <nav className="nav" onClick={() => setMenu(false)}>
          <NavLink to="/">Home</NavLink>
          <NavLink to="/collections/best-sellers">Best Sellers</NavLink>
          <div className="dd"><span>Gifts By Occasion ▾</span>
            <div className="menu">{occasions.map(s => <Link key={s} to={'/collections/' + s}>{collections[s].title}</Link>)}</div></div>
          <div className="dd"><span>Categories ▾</span>
            <div className="menu">
              {categoryHandles.map(s => <Link key={s} to={'/collections/' + s}>{shopifyCollections.find(item => item.handle === s)?.title || collections[s].title}</Link>)}
              {extraCollections.map(item => <Link key={item.handle} to={'/collections/' + item.handle}>{item.title}</Link>)}
            </div></div>
          <NavLink to="/collections/all">Shop All</NavLink>
          <NavLink to="/page/about">About Us</NavLink>
          <NavLink to="/page/contact">Contact Us</NavLink>
          <div className="right"><div>Jaipur delivery?<b>Same Day Delivery</b></div></div>
        </nav>
      </div>
    </header>
    <CartDrawer />
  </>)
}

export function Footer() {
  const list = ['mugs', 'beer-mugs', 'tote-bags', 'couple', 'rakhi', 'fathers-day', 'mothers-day', 'eid']
  return (
    <footer className="footer"><div className="wrap">
      <div className="fgrid">
        <div><Logo /><p style={{marginTop:14}}>Custom mugs, beer mugs, tote bags & gifts — made to be remembered.</p>
          <p>{STORE.phone}<br/>{STORE.email}<br/>{STORE.address}</p></div>
        <div><h4>Collections</h4>{list.map(s => <Link key={s} to={'/collections/' + s}>{collections[s].title}</Link>)}</div>
        <div><h4>Quick links</h4><Link to="/collections/all">Shop All</Link><Link to="/collections/best-sellers">Best Sellers</Link><Link to="/page/about">About Us</Link><Link to="/page/contact">Contact Us</Link></div>
        <div><h4>Information</h4><Link to="/page/shipping">Shipping Policy</Link><Link to="/page/refund">Refund Policy</Link><Link to="/page/privacy">Privacy Policy</Link><Link to="/page/terms">Terms of Service</Link></div>
      </div>
      <div className="copy">© {new Date().getFullYear()} {STORE.name}. All rights reserved.</div>
    </div>
    <a className="wa" href={`https://wa.me/${STORE.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp us</a>
    </footer>)
}
