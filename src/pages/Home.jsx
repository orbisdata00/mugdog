import React from 'react'
import HomeSection from '../components/HomeSections.jsx'
import { useStoreData } from '../store-context.jsx'
import { homeSeo } from '../seo.js'
import { useSeo } from '../use-seo.js'

// One broken section must never take the page down.
class SectionBoundary extends React.Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? null : this.props.children }
}

export default function Home() {
  const { site } = useStoreData()
  useSeo(homeSeo)
  return (<>
    <h1 className="sr-only">{site.heroHeading}</h1>
    {site.homepage.map((section, index) => {
      const previous = site.homepage[index - 1]
      const key = index + JSON.stringify(section)
      return <SectionBoundary key={key}><HomeSection section={section} spaced={!previous || previous.type === 'hero'} /></SectionBoundary>
    })}
  </>)
}
