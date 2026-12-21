import React from 'react'
import { Link, NavLink } from 'react-router-dom'
import { resolveLink } from '../site.js'
import { useStoreData } from '../store-context.jsx'
// A link typed in Shopify: a route on this site, or another website in a new tab.
export default function SmartLink({ url, nav = false, children, ...props }) {
  const { site } = useStoreData()
  const { to, href, newTab } = resolveLink(url, site.contact.whatsapp)
  if (href) return <a href={href} {...(newTab ? { target: '_blank', rel: 'noopener' } : {})} {...props}>{children}</a>
  const Internal = nav ? NavLink : Link
  return <Internal to={to} {...props}>{children}</Internal>
}
