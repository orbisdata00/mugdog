import React, { useEffect, useRef } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { Header, Footer } from './components/Layout.jsx'
import Home from './pages/Home.jsx'
import Collection from './pages/Collection.jsx'
import Product from './pages/Product.jsx'
import Info from './pages/Info.jsx'
import { useStoreData } from './store-context.jsx'
import { trackMetaEvent } from './meta-pixel.js'
export default function App() {
  const { products, error, retry } = useStoreData()
  const location = useLocation()
  const previousLocation = useRef(`${location.pathname}${location.search}`)

  useEffect(() => {
    const currentLocation = `${location.pathname}${location.search}`
    if (previousLocation.current !== currentLocation) {
      trackMetaEvent('PageView')
      previousLocation.current = currentLocation
    }
  }, [location.pathname, location.search])

  if (error && !products.length) return <div className="wrap empty" role="alert">{error} <button className="btn" onClick={retry}>Try again</button></div>
  return (<>
    <Header />
    {error && <div className="wrap empty" role="alert">{error} <button className="btn" onClick={retry}>Try again</button></div>}
    <main>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/collections/:slug" element={<Collection />} />
        <Route path="/search" element={<Collection mode="search" />} />
        <Route path="/products/:handle" element={<Product />} />
        <Route path="/page/:slug" element={<Info />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </main>
    <Footer />
  </>)
}
