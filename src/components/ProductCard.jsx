import React from 'react'
import { Link } from 'react-router-dom'
import { useCart } from '../cart.jsx'
import { money, discount, thumb } from '../store.js'
export default function ProductCard({ p }) {
  const { add } = useCart(); const d = discount(p)
  const needsOpt = p.v.length > 1
  return (
    <article className="card">
      {p.sold ? <span className="badge sold">SOLD OUT</span> : d > 0 && <span className="badge">-{d}%</span>}
      <Link to={'/products/' + p.h} className="img"><img loading="lazy" src={thumb(p.img[0], 500)} alt={p.t} /></Link>
      <div className="body">
        <div className="price">{needsOpt && 'From '}{money(p.price)}{p.compare > p.price && <s>{money(p.compare)}</s>}</div>
        <h3><Link to={'/products/' + p.h}>{p.t}</Link></h3>
        {needsOpt ? <Link className="btn outline sm" to={'/products/' + p.h}>Choose options</Link>
          : <button className="btn outline sm" disabled={p.sold} onClick={() => add(p.h)}>{p.sold ? 'Sold out' : 'Add to cart'}</button>}
      </div>
    </article>)
}
