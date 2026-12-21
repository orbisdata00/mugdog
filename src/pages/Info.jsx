import React, { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import DOMPurify from 'dompurify'
import { fetchShopifyPage } from '../shopify.js'
import { resolveLink } from '../site.js'
import { useStoreData } from '../store-context.jsx'
import { builtInPages } from '../info-pages.js'
import { missingSeo, pageSeo } from '../seo.js'
import { useSeo } from '../use-seo.js'

// Sanitised page HTML, with its links pointing at this site's own routes.
function pageHtml(body, whatsapp) {
  const root = DOMPurify.sanitize(body, { RETURN_DOM: true })
  root.querySelectorAll('a[href]').forEach(link => {
    const target = link.getAttribute('href')
    if (/^#(?!\/)/.test(target)) return // a jump within the same page
    const { to, href, newTab } = resolveLink(target, whatsapp)
    link.setAttribute('href', href || to)
    link.removeAttribute('target')
    if (newTab) { link.setAttribute('target', '_blank'); link.setAttribute('rel', 'noopener') }
  })
  return root.innerHTML
}

export default function Info() {
  const navigate = useNavigate()
  const { slug } = useParams()
  const { site: { contact } } = useStoreData()
  const pages = builtInPages(contact)
  const builtIn = Object.hasOwn(pages, slug) ? pages[slug] : null
  const handle = builtIn ? 'mugdog-' + slug : slug
  const [result, setResult] = useState({})

  useEffect(() => {
    let active = true
    window.scrollTo(0, 0)
    fetchShopifyPage(handle)
      .then(page => { if (active) setResult({ handle, page }) })
      .catch(() => { if (active) setResult({ handle, failed: true }) })
    return () => { active = false }
  }, [handle])

  const loading = result.handle !== handle
  const page = loading ? null : result.page
  const usePage = page && (page.body?.trim() || !builtIn)

  // Open this site's own links without reloading the page.
  const followLink = event => {
    const link = event.target.closest('a[href^="/"]')
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(link.getAttribute('href'))
  }

  useSeo(loading ? null
    : usePage ? pageSeo(slug, page.title, page.body, page.seo)
    : builtIn ? pageSeo(slug, ...builtIn)
    : result.failed ? null : missingSeo('Page not found'))

  let title; let body = null
  if (usePage) {
    title = page.title
    body = <div className="page-body" onClick={followLink} dangerouslySetInnerHTML={{ __html: pageHtml(page.body || '', contact.whatsapp) }} />
  } else if (builtIn) {
    title = builtIn[0]
    body = loading ? null : <p>{builtIn[1]}</p>
  } else if (loading) {
    title = 'Loading…'
  } else {
    title = result.failed ? 'This page could not be loaded' : 'Page not found'
    body = <p>{result.failed ? 'Please check your connection and try again.' : 'The page you are looking for does not exist.'}</p>
  }
  return <div className="wrap"><div className="prose"><h1>{title}</h1>{body}</div></div>
}
