import React from 'react'
import { Link } from 'react-router-dom'
import { missingSeo } from '../seo.js'
import { useSeo } from '../use-seo.js'
export default function NotFound() {
  useSeo(missingSeo('Page not found'))
  return <div className="wrap"><div className="prose"><h1>Page not found</h1><p>The page you are looking for does not exist. <Link className="link-u" to="/">Go to the homepage</Link></p></div></div>
}
