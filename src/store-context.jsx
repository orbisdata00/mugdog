import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { fetchShopifyCatalog, fetchSiteContent, PRODUCT_REFRESH_INTERVAL } from './shopify.js'
import { buildSite, readSavedContent, saveContent } from './site.js'
import { builtInCollection, orderedCollection } from './store.js'

const StoreContext = createContext(null)

export function StoreProvider({ children }) {
  const [products, setProducts] = useState([])
  const [shopifyCollections, setShopifyCollections] = useState([])
  const [collectionOrder, setCollectionOrder] = useState(() => new Map())
  const [content, setContent] = useState(readSavedContent)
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

    const loadSite = async () => {
      const { menus, fields } = await fetchSiteContent()
      if (!active || (!menus && !fields)) return
      setContent(current => ({ menus: menus || current.menus, fields: fields || current.fields }))
    }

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
          const catalog = await fetchShopifyCatalog({ onCollectionsLoaded: loadSite })
          if (active) {
            setProducts(catalog.products)
            setShopifyCollections(catalog.collections)
            setCollectionOrder(catalog.collectionOrder)
            setNewArrivals(catalog.newArrivals)
          }
        }
        if (active) setError('')
      } catch (reason) {
        if (active) {
          // fetch() rejects with a TypeError when Shopify can't be reached at all.
          setError(reason instanceof TypeError ? 'We can’t load our products right now. Please try again in a moment.' : reason.message || 'Unable to refresh the product catalog.')
        }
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

  const site = useMemo(() => buildSite(content), [content])
  useEffect(() => saveContent(content), [content])

  useLayoutEffect(() => {
    let style = document.getElementById('mg-css')
    if (!style) {
      style = document.createElement('style')
      style.id = 'mg-css'
      document.head.appendChild(style)
    }
    style.textContent = site.customCss
  }, [site.customCss])

  const value = useMemo(() => ({
    site,
    products,
    shopifyCollections,
    // Products of a collection, in the same order everywhere on the site.
    productsIn: slug => orderedCollection(products, slug, shopifyCollections, collectionOrder),
    collectionTitle: slug => shopifyCollections.find(item => item.handle === slug)?.title || builtInCollection(slug)?.title,
    newArrivals,
    byHandle: Object.fromEntries(products.map(product => [product.h, product])),
    loading,
    error,
    retry: () => setReloadId(id => id + 1),
  }), [site, products, shopifyCollections, collectionOrder, newArrivals, loading, error])

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStoreData() {
  const value = useContext(StoreContext)
  if (!value) throw new Error('useStoreData must be used within StoreProvider.')
  return value
}
