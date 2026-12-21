import React, { useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { STORE, collections, search } from '../store.js'
import { useCart } from '../cart.jsx'
import { useStoreData } from '../store-context.jsx'
import CartDrawer from './CartDrawer.jsx'
import SmartLink from './SmartLink.jsx'
import { resolveLink } from '../site.js'
import logo from '../../Untitled-1_logo_1_200x__2_-removebg-preview.avif'

const occasions = ['birthday', 'couple', 'friendship', 'corporate', 'personalized', 'under-299', 'under-499']
export function Logo() { return <Link to="/" className="logo"><img src={logo} alt={`${STORE.name} home`} /></Link> }

function CategoriesMenu({ title, handles }) {
  const { shopifyCollections, collectionTitle } = useStoreData()
  const extraCollections = shopifyCollections.filter(item => !Object.hasOwn(collections, item.handle))
  return (<div className="dd"><span>{title} ▾</span>
    <div className="menu">
      {handles.map(s => <Link key={s} to={'/collections/' + s}>{collectionTitle(s)}</Link>)}
      {extraCollections.map(item => <Link key={item.handle} to={'/collections/' + item.handle}>{item.title}</Link>)}
    </div></div>)
}

function ShopifyNavItem({ item }) {
  if (item.items.length) return (<div className="dd"><span>{item.title} ▾</span>
    <div className="menu">{item.items.map((sub, n) => <SmartLink key={n} url={sub.url}>{sub.title}</SmartLink>)}</div></div>)
  if (resolveLink(item.url).to === '/collections') return <CategoriesMenu title={item.title} handles={['mugs', 'beer-mugs', 'tote-bags']} />
  return <SmartLink nav url={item.url}>{item.title}</SmartLink>
}

export function Header() {
  const nav = useNavigate(); const location = useLocation(); const { count, total, setOpen } = useCart()
  const { products, shopifyCollections, site } = useStoreData()
  const [q, setQ] = useState(''); const [menu, setMenu] = useState(false); const [searchOpen, setSearchOpen] = useState(false); const [mobileSearchVisible, setMobileSearchVisible] = useState(false)
  const isProductPage = location.pathname.startsWith('/products/')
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
    {site.announcement !== 'hide' && (site.announcementLink
      ? <SmartLink className="announce" url={site.announcementLink}>{site.announcement}</SmartLink>
      : <div className="announce">{site.announcement}</div>)}
    <header className={'header' + (menu ? ' open' : '') + (isProductPage ? ' product-page' : '') + (mobileSearchVisible ? ' mobile-search-open' : '')}>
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
          {isProductPage && <button className="mobile-search-toggle" onClick={() => setMobileSearchVisible(visible => !visible)} aria-label={mobileSearchVisible ? 'Close search' : 'Open search'} aria-expanded={mobileSearchVisible}>
            {mobileSearchVisible
              ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m18 6-12 12M6 6l12 12"/></svg>
              : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>}
          </button>}
          <Link to="/page/contact" className="pill"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 15-5 16 0"/></svg><span>Account</span></Link>
          <button className="pill dark" onClick={() => setOpen(true)} aria-label="Open cart">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 4h2l2.5 11h11L21 7H6"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/></svg>
            <span>{'₹' + total.toLocaleString('en-IN')} ({count})</span>
          </button>
          <button className="burger pill" onClick={() => setMenu(m => !m)} aria-label="Menu">☰</button>
        </div>
        <nav className="nav" onClick={() => setMenu(false)}>
          {site.mainMenu.length ? site.mainMenu.map((item, n) => <ShopifyNavItem key={n} item={item} />) : <>
            <NavLink to="/">Home</NavLink>
            <NavLink to="/collections/best-sellers">Best Sellers</NavLink>
            <div className="dd"><span>Gifts By Occasion ▾</span>
              <div className="menu">{occasions.map(s => <Link key={s} to={'/collections/' + s}>{collections[s].title}</Link>)}</div></div>
            <CategoriesMenu title="Categories" handles={['mugs', 'beer-mugs', 'tote-bags', 'combos', 'bar-set']} />
            <NavLink to="/collections/all">Shop All</NavLink>
            <NavLink to="/page/about">About Us</NavLink>
            <NavLink to="/page/contact">Contact Us</NavLink>
          </>}
          <div className="right"><div>{site.headerNote}<b>{site.headerNoteBold}</b></div></div>
        </nav>
      </div>
    </header>
    <CartDrawer />
  </>)
}

export function Footer() {
  const { site } = useStoreData(); const { contact, footMenu } = site
  const list = ['mugs', 'beer-mugs', 'tote-bags', 'couple', 'rakhi', 'fathers-day', 'mothers-day', 'eid']
  return (
    <footer className="footer"><div className="wrap">
      <div className="fgrid" style={footMenu.length ? { '--footer-columns': footMenu.length } : undefined}>
        <div><Logo /><p style={{marginTop:14}}>{site.footerText}</p>
          <p>{contact.phone}<br/>{contact.email}<br/>{contact.address}</p></div>
        {footMenu.length ? footMenu.map((column, n) => <div key={n}><h4>{column.title}</h4>{column.items.map((item, i) => <SmartLink key={i} url={item.url}>{item.title}</SmartLink>)}</div>) : <>
        <div><h4>Collections</h4>{list.map(s => <Link key={s} to={'/collections/' + s}>{collections[s].title}</Link>)}</div>
        <div><h4>Quick links</h4><Link to="/collections/all">Shop All</Link><Link to="/collections/best-sellers">Best Sellers</Link><Link to="/page/about">About Us</Link><Link to="/page/contact">Contact Us</Link></div>
        <div><h4>Information</h4><Link to="/page/shipping">Shipping Policy</Link><Link to="/page/refund">Refund Policy</Link><Link to="/page/privacy">Privacy Policy</Link><Link to="/page/terms">Terms of Service</Link></div>
        </>}
      </div>
      <div className="copy">© {new Date().getFullYear()} {STORE.name}. All rights reserved.</div>
    </div>
    <a className="wa" href={`https://wa.me/${contact.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp us</a>
    </footer>)
}
