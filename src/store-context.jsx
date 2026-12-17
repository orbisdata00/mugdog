import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { fetchShopifyCatalog, PRODUCT_REFRESH_INTERVAL } from './shopify.js'

const StoreContext = createContext(null)

export function StoreProvider({ children }) {
  const [products, setProducts] = useState([])
  const [shopifyCollections, setShopifyCollections] = useState([])
  const [newArrivals, setNewArrivals] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadId, setReloadId] = useState(0)

  useEffect(() => {
    let active = true
    let requestPending = false
    const domain = import.meta.env.VITE_SHOPIFY_STORE_DOMAIN?.trim()
    const token = import.meta.env.VITE_SHOPIFY_STOREFRONT_ACCESS_TOKEN?.trim()
    const shopifyConfigured = Boolean(domain || token)

    setLoading(true)
    setError('')

    const loadCatalog = async () => {
      if (requestPending) return
      requestPending = true
      try {
        if (!shopifyConfigured) {
          const { default: items } = await import('./data/products.json')
          if (active) {
            setProducts(items)
            setShopifyCollections([])
            setNewArrivals(null)
          }
        } else {
          const catalog = await fetchShopifyCatalog()
          if (active) {
            setProducts(catalog.products)
            setShopifyCollections(catalog.collections)
            setNewArrivals(catalog.newArrivals)
          }
        }
        if (active) setError('')
      } catch (reason) {
        if (active) setError(reason.message || 'Unable to refresh the product catalog.')
      } finally {
        requestPending = false
        if (active) setLoading(false)
      }
    }

    loadCatalog()
    const refreshTimer = shopifyConfigured
      ? window.setInterval(loadCatalog, PRODUCT_REFRESH_INTERVAL)
      : null
    return () => {
      active = false
      if (refreshTimer != null) window.clearInterval(refreshTimer)
    }
  }, [reloadId])

  const value = useMemo(() => ({
    products,
    shopifyCollections,
    newArrivals,
    byHandle: Object.fromEntries(products.map(product => [product.h, product])),
    loading,
    error,
    retry: () => setReloadId(id => id + 1),
  }), [products, shopifyCollections, newArrivals, loading, error])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStoreData() {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStoreData must be used within StoreProvider.')
  return value
}
