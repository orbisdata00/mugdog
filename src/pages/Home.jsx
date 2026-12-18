import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import Carousel from '../components/Carousel.jsx'
import ProductCard from '../components/ProductCard.jsx'
import { collections, inCollection, coverOf, thumb, STORE } from '../store.js'
import heroDesktop from '../assets/hero-desktop.jpg'
import heroMobile from '../assets/hero-mobile.jpg'
import heroVideo from '../assets/Video_1440x550.mp4'
import heroMobileVideo from '../assets/picasso-asset-1796986751699.mp4'
import { useStoreData } from '../store-context.jsx'

const slides = [
  { t: ['Mugs.', 'Made for.', 'You.'], to: 'mugs', bg: 'var(--sage)' },
  { t: ['Christmas.', 'Gifted.', 'Personal.'], to: 'personalized', bg: 'var(--blush)' },
  { t: ['Beer.', 'Mugs.', 'Cheers.'], to: 'beer-mugs', bg: 'var(--sand)' },
]
const cats = ['mugs', 'beer-mugs', 'tote-bags', 'combos', 'bar-set', 'couple', 'rakhi', 'fathers-day', 'mothers-day', 'eid', 'religious', 'personalized', 'christmas']
const occ = [['birthday', 'Cake, candles & a perfect mug'], ['couple', 'Matching sets for two'], ['friendship', 'For the one who gets you'], ['corporate', 'Gifts that impress'], ['personalized', 'Your name, your design'], ['under-299', 'Thoughtful, pocket-friendly']]

export default function Home() {
  const [activeHero, setActiveHero] = useState(0)
  const [heroMuted, setHeroMuted] = useState(false)
  const [heroPlaying, setHeroPlaying] = useState(false)
  const heroVideoRef = useRef(null)
  const heroVideoPassRef = useRef(0)
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 700px)').matches)
  const { products, shopifyCollections, newArrivals } = useStoreData()
  const homeCategories = [
    ...cats.map(handle => ({
      handle,
      title: shopifyCollections.find(item => item.handle === handle)?.title || collections[handle].title,
    })),
    ...shopifyCollections
      .filter(item => !Object.hasOwn(collections, item.handle))
      .map(item => ({ handle: item.handle, title: item.title })),
  ]
  const beer = inCollection(products, 'beer-mugs').filter(p => !p.sold).slice(0, 8)
  const tote = inCollection(products, 'tote-bags').filter(p => !p.sold).slice(0, 8)
  const mosaic = inCollection(products, 'mugs').filter(p => !p.sold).slice(40, 52)

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 700px)')
    const updateViewport = event => setIsMobile(event.matches)
    mediaQuery.addEventListener('change', updateViewport)
    return () => mediaQuery.removeEventListener('change', updateViewport)
  }, [])

  useEffect(() => {
    if (activeHero !== 0) return
    const video = heroVideoRef.current
    if (!video) return

    video.play().catch(() => {
      video.muted = true
      setHeroMuted(true)
      video.play().catch(error => {
        console.error('Unable to autoplay the hero video:', error)
      })
    })
  }, [activeHero, isMobile])

  useEffect(() => {
    if (activeHero === 0) return
    const timer = window.setTimeout(() => {
      setActiveHero(index => (index + 1) % 2)
    }, isMobile ? 8000 : 10000)
    return () => window.clearTimeout(timer)
  }, [activeHero, isMobile])

  const showHero = index => setActiveHero((index + 2) % 2)
  const handleHeroVideoEnded = () => {
    const video = heroVideoRef.current
    if (!video) return

    if (heroVideoPassRef.current === 0) {
      heroVideoPassRef.current = 1
      video.currentTime = 0
      video.muted = true
      setHeroMuted(true)
      video.play().catch(error => {
        console.error('Unable to replay the hero video muted:', error)
      })
      return
    }

    heroVideoPassRef.current = 0
    setActiveHero(1)
  }
  const toggleHeroSound = () => {
    const video = heroVideoRef.current
    if (!video) return

    if (video.paused) {
      video.muted = false
      setHeroMuted(false)
      video.play().catch(error => {
        console.error('Unable to play the hero video with sound:', error)
      })
      return
    }

    const nextMuted = !heroMuted
    video.muted = nextMuted
    setHeroMuted(nextMuted)
  }

  return (<>
    <section className="hero-banner">
      <h1 className="sr-only">Shop custom mugs, beer mugs and tote bags from Mugdog</h1>
      <div className="hero-carousel">
        <Link to={activeHero === 0 ? '/collections/christmas' : '/collections/under-499'} aria-label={activeHero === 0 ? 'Shop the Christmas collection' : 'Shop gifts under ₹499'}>
          {activeHero === 0
            ? <video ref={heroVideoRef} key={isMobile ? heroMobileVideo : heroVideo} className="hero-media" src={isMobile ? heroMobileVideo : heroVideo} width={isMobile ? '900' : '1440'} height={isMobile ? '1200' : '550'} autoPlay muted={heroMuted} playsInline preload="auto" onEnded={handleHeroVideoEnded} onPlay={() => setHeroPlaying(true)} onPause={() => setHeroPlaying(false)} aria-label="Mugdog promotional video" />
            : <picture>
                <source media="(max-width: 700px)" srcSet={heroMobile} width="900" height="1200" />
                <img className="hero-media" src={heroDesktop} alt="Shop Mugdog gifts" width="1440" height="550" fetchPriority="high" />
              </picture>}
        </Link>
        <div className="hero-carousel-controls" aria-label="Hero banner controls">
          {activeHero === 0 && <button
            type="button"
            className="hero-sound"
            aria-label={!heroPlaying ? 'Play video with sound' : heroMuted ? 'Turn video sound on' : 'Mute video'}
            aria-pressed={!heroMuted}
            onClick={toggleHeroSound}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H3v6h3l5 4V5Z" />
              {heroMuted ? <path d="m16 9 5 6m0-6-5 6" /> : <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></>}
            </svg>
          </button>}
          <button type="button" aria-label="Show previous banner" onClick={() => showHero(activeHero - 1)}>‹</button>
          <div className="hero-carousel-dots">
            {[0, 1].map(index => <button key={index} type="button" aria-label={`Show banner ${index + 1}`} aria-current={activeHero === index ? 'true' : undefined} onClick={() => showHero(index)} />)}
          </div>
          <button type="button" aria-label="Show next banner" onClick={() => showHero(activeHero + 1)}>›</button>
        </div>
      </div>
    </section>

    <section className="section"><div className="wrap">
      <div className="sec-head"><h2>Shop by Category</h2></div>
      <Carousel className="cats">{homeCategories.map(category => <Link key={category.handle} className="cat" to={'/collections/' + category.handle}><img loading="lazy" src={thumb(coverOf(products, category.handle, shopifyCollections), 240)} alt="" />{category.title}</Link>)}</Carousel>
    </div></section>

    {newArrivals && <section className="section" style={{ paddingTop: 0 }}><div className="wrap">
      <div className="sec-head"><h2>New Arrivals</h2><Link className="link-u" to={'/collections/' + newArrivals.handle}>View all products</Link></div>
      {newArrivals.products.length
        ? <div className="grid">{newArrivals.products.map(product => <ProductCard key={product.h} p={product} />)}</div>
        : <div className="empty">No new arrivals available right now.</div>}
    </div></section>}

    <section className="section" style={{ paddingTop: 0 }}><div className="wrap">
      <div className="sec-head"><h2>Beer Mugs</h2><Link className="link-u" to="/collections/beer-mugs">View all products</Link></div>
      <div className="grid">{beer.map(p => <ProductCard key={p.h} p={p} />)}</div>
    </div></section>

    <section className="section" style={{ paddingTop: 0 }}><div className="wrap tiles">
      {[['Special combo', 'Winter Sale', 'combos', 'var(--sand)'], ['Collection', 'Christmas Gifts', 'christmas', 'var(--sky)']].map(([a, b, s, bg], n) => (
        <div className="tile" key={s} style={{ background: bg }}>
          <img loading="lazy" src={thumb(inCollection(products, s).filter(p => !p.sold)[n * 3]?.img[0], 700)} alt="" />
          <small>{a}</small><h3>{b}</h3><Link className="btn sm" to={'/collections/' + s}>Show more</Link>
        </div>))}
    </div></section>

    <section className="section" style={{ paddingTop: 0 }}><div className="wrap">
      <div className="sec-head"><h2>Shop by Occasion</h2></div>
      <div className="circles">{occ.map(([s, d]) => <Link key={s} to={'/collections/' + s}><img loading="lazy" src={thumb(coverOf(products, s), 300)} alt="" />{collections[s].title}<small>{d}</small></Link>)}</div>
    </div></section>

    <section className="section" style={{ paddingTop: 0 }}><div className="wrap">
      <div className="sec-head"><h2>Tote Bags</h2><Link className="link-u" to="/collections/tote-bags">View all products</Link></div>
      <div className="grid">{tote.map(p => <ProductCard key={p.h} p={p} />)}</div>
    </div></section>

    <section className="section" style={{ paddingTop: 0 }}><div className="wrap">
      <div className="band"><h2>Gifts <em>delivered</em> to your<br />doorstep</h2>
        <p style={{ marginTop: 14 }}>Same-day delivery in Jaipur · Pan-India shipping · Customised on WhatsApp</p>
        <div className="row"><Link className="btn" to="/page/about">ABOUT US</Link><a className="btn outline" href={`https://wa.me/${STORE.whatsapp}`}>CUSTOM ORDER</a></div></div>
    </div></section>

    <section className="section" style={{ paddingTop: 0 }}><div className="wrap">
      <div className="photo-band"><div className="mosaic">{mosaic.map(p => <img key={p.h} loading="lazy" src={thumb(p.img[0], 300)} alt="" />)}</div>
        <div className="content"><div>100%</div><h2>Customised Mugs</h2><Link className="btn" style={{ background: 'var(--accent)', borderColor: 'var(--accent)' }} to="/collections/personalized">View products</Link></div></div>
    </div></section>

    <section className="section" style={{ paddingTop: 0 }}><div className="wrap">
      <div className="sec-head"><h2>We promise!</h2></div>
      <div className="promise">{[['Every day', 'Fresh designs'], ['Hand-checked', 'Quality prints'], ['Same day', 'Jaipur delivery']].map(([a, b]) => <div key={b}><small>{a}</small><h3>{b}</h3></div>)}</div>
    </div></section>
  </>)
}
