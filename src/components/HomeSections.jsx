import React from 'react'
import { Link } from 'react-router-dom'
import Carousel from './Carousel.jsx'
import Hero from './Hero.jsx'
import ProductCard from './ProductCard.jsx'
import SmartLink from './SmartLink.jsx'
import { builtInCollection, thumb } from '../store.js'
import { list, text } from '../site.js'
import { useStoreData } from '../store-context.jsx'

const count = (value, fallback) => {
  const number = value === '' || value == null ? NaN : Number(value)
  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : fallback
}
const rows = value => list(value).filter(Array.isArray).map(row => row.map(text))

// Collection lookups for homepage sections. A mistyped handle counts as unknown and is
// left out; until collections have loaded nothing is treated as unknown.
function useCollections() {
  const { shopifyCollections, productsIn, collectionTitle, loading } = useStoreData()
  const isKnown = slug => Boolean(slug) && (!shopifyCollections.length
    || shopifyCollections.some(item => item.handle === slug) || Boolean(builtInCollection(slug)))
  const inStock = slug => (isKnown(slug) ? productsIn(slug).filter(product => !product.sold) : [])
  const cover = slug => (inStock(slug)[0] || productsIn(slug)[0])?.img[0]
  return { isKnown, inStock, cover, collectionTitle, loading }
}

function Section({ spaced, title, link, wrap = '', children }) {
  return (<section className="section" style={spaced ? undefined : { paddingTop: 0 }}><div className={('wrap ' + wrap).trim()}>
    {title && <div className="sec-head"><h2>{title}</h2>{link && <Link className="link-u" to={link}>View all products</Link>}</div>}
    {children}
  </div></section>)
}

function Categories({ section, spaced }) {
  const { isKnown, cover, collectionTitle } = useCollections()
  const items = rows(section.items).filter(([handle]) => isKnown(handle))
  if (!items.length) return null
  return (<Section spaced={spaced} title={text(section.title)}>
    <Carousel className="cats">{items.map(([handle, label], n) => <Link key={n} className="cat" to={'/collections/' + handle}><img loading="lazy" src={thumb(cover(handle), 240)} alt="" />{label || collectionTitle(handle)}</Link>)}</Carousel>
  </Section>)
}

function NewArrivals({ section, spaced }) {
  const { newArrivals, productsIn } = useStoreData()
  if (!newArrivals) return null
  const ordered = productsIn(newArrivals.handle).filter(product => product.collections?.includes(newArrivals.handle)).slice(0, 8)
  const items = ordered.length ? ordered : newArrivals.products
  return (<Section spaced={spaced} title={text(section.title) || 'New Arrivals'} link={'/collections/' + newArrivals.handle}>
    {items.length
      ? <div className="grid">{items.map(product => <ProductCard key={product.h} p={product} />)}</div>
      : <div className="empty">No new arrivals available right now.</div>}
  </Section>)
}

function Products({ section, spaced }) {
  const { inStock, collectionTitle, loading } = useCollections()
  const handle = text(section.collection)
  const skip = count(section.skip, 0)
  const items = inStock(handle).slice(skip, skip + count(section.limit, 8))
  if (!items.length && !loading) return null
  return (<Section spaced={spaced} title={text(section.title) || collectionTitle(handle)} link={'/collections/' + handle}>
    <div className="grid">{items.map(product => <ProductCard key={product.h} p={product} />)}</div>
  </Section>)
}

function Tiles({ section, spaced }) {
  const { isKnown, inStock } = useCollections()
  const items = list(section.items).filter(item => isKnown(text(item?.collection)))
  if (!items.length) return null
  return (<Section spaced={spaced} wrap="tiles">
    {items.map((item, n) => {
      const handle = text(item.collection); const products = inStock(handle)
      return (<div className="tile" key={n} style={{ background: text(item.bg) || 'var(--sand)' }}>
        <img loading="lazy" src={thumb((products[n * 3] || products[0])?.img[0], 700)} alt="" />
        <small>{text(item.small)}</small><h3>{text(item.title)}</h3><Link className="btn sm" to={'/collections/' + handle}>Show more</Link>
      </div>)
    })}
  </Section>)
}

function Occasions({ section, spaced }) {
  const { isKnown, cover, collectionTitle } = useCollections()
  const items = rows(section.items).filter(([handle]) => isKnown(handle))
  if (!items.length) return null
  return (<Section spaced={spaced} title={text(section.title)}>
    <div className="circles">{items.map(([handle, subtitle, label], n) => <Link key={n} to={'/collections/' + handle}><img loading="lazy" src={thumb(cover(handle), 300)} alt="" />{label || collectionTitle(handle)}<small>{subtitle}</small></Link>)}</div>
  </Section>)
}

// "*word*" is italic and "|" starts a new line.
const bandTitle = title => title.split('|').map((line, n) => <React.Fragment key={n}>
  {n > 0 && <br />}
  {line.split(/\*([^*]+)\*/).map((part, i) => i % 2 ? <em key={i}>{part}</em> : part)}
</React.Fragment>)

function Band({ section, spaced }) {
  const buttons = list(section.buttons).filter(button => text(button?.label))
  return (<Section spaced={spaced}>
    <div className="band"><h2>{bandTitle(text(section.title))}</h2>
      {text(section.text) && <p style={{ marginTop: 14 }}>{text(section.text)}</p>}
      {buttons.length > 0 && <div className="row">{buttons.map((button, n) => <SmartLink key={n} className={'btn' + (button.outline === true ? ' outline' : '')} url={button.link}>{text(button.label)}</SmartLink>)}</div>}</div>
  </Section>)
}

function PhotoBand({ section, spaced }) {
  const { inStock } = useCollections()
  const skip = count(section.skip, 0); const limit = count(section.limit, 12)
  const products = inStock(text(section.collection))
  // A collection smaller than "skip" still shows its photos.
  const mosaic = products.length > skip ? products.slice(skip, skip + limit) : products.slice(0, limit)
  return (<Section spaced={spaced}>
    <div className="photo-band"><div className="mosaic">{mosaic.map(product => <img key={product.h} loading="lazy" src={thumb(product.img[0], 300)} alt="" />)}</div>
      <div className="content"><div>{text(section.big)}</div><h2>{text(section.title)}</h2>
        {text(section.button) && <SmartLink className="btn" style={{ background: 'var(--accent)', borderColor: 'var(--accent)' }} url={section.link}>{text(section.button)}</SmartLink>}</div></div>
  </Section>)
}

function PromiseSection({ section, spaced }) {
  const items = rows(section.items)
  if (!items.length) return null
  return (<Section spaced={spaced} title={text(section.title)}>
    <div className="promise">{items.map(([big, small], n) => <div key={n}><small>{big}</small><h3>{small}</h3></div>)}</div>
  </Section>)
}

function ImageBanner({ section, spaced }) {
  const desktop = text(section.image_desktop); const mobile = text(section.image_mobile)
  if (!desktop && !mobile) return null
  const picture = <picture>
    {mobile && <source media="(max-width: 700px)" srcSet={mobile} />}
    <img loading="lazy" src={desktop || mobile} alt={text(section.alt)} />
  </picture>
  return (<Section spaced={spaced}>
    {text(section.link) ? <SmartLink className="image-banner" url={section.link}>{picture}</SmartLink> : <div className="image-banner">{picture}</div>}
  </Section>)
}

function TextSection({ section, spaced }) {
  if (!text(section.title) && !text(section.text)) return null
  return (<Section spaced={spaced} title={text(section.title)}>
    {text(section.text) && <p className="text-section">{text(section.text)}</p>}
  </Section>)
}

const SECTIONS = {
  hero: Hero, categories: Categories, new_arrivals: NewArrivals, products: Products, tiles: Tiles, occasions: Occasions,
  band: Band, photo_band: PhotoBand, promise: PromiseSection, image_banner: ImageBanner, text: TextSection,
}

export default function HomeSection({ section, spaced }) {
  const Component = SECTIONS[section.type]
  return Component ? <Component section={section} spaced={spaced} /> : null
}
