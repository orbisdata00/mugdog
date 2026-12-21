import { useEffect } from 'react'
import { applySeo } from './seo.js'
// Pass null while the page is still loading: the tags already in the HTML then stay in place.
export function useSeo(seo) {
  const key = seo && JSON.stringify(seo)
  useEffect(() => { if (key) applySeo(JSON.parse(key)) }, [key])
}
