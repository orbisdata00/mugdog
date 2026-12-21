import React, { useEffect, useRef, useState } from 'react'
import SmartLink from './SmartLink.jsx'
import { list, text } from '../site.js'

// Uses the media for the current screen size, or the other size when only one was given.
const mediaFor = (slide, isMobile) => {
  const [own, other] = isMobile ? ['mobile', 'desktop'] : ['desktop', 'mobile']
  for (const size of [own, other]) {
    if (text(slide?.['video_' + size])) return { type: 'video', src: text(slide['video_' + size]) }
    if (text(slide?.['image_' + size])) return { type: 'image', src: text(slide['image_' + size]) }
  }
  return null
}

export default function Hero({ section }) {
  const [active, setActive] = useState(0)
  const [muted, setMuted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [videoFailed, setVideoFailed] = useState(false)
  const videoRef = useRef(null)
  const videoPassRef = useRef(0)
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 700px)').matches)

  const slides = list(section.slides).filter(slide => mediaFor(slide, isMobile))
  const count = slides.length
  const slide = slides[active]
  const media = slide && mediaFor(slide, isMobile)
  const isVideo = media?.type === 'video'

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 700px)')
    const updateViewport = event => setIsMobile(event.matches)
    mediaQuery.addEventListener('change', updateViewport)
    return () => mediaQuery.removeEventListener('change', updateViewport)
  }, [])

  useEffect(() => {
    videoPassRef.current = 0
    setVideoFailed(false)
    const video = videoRef.current
    if (!isVideo || !video) return

    video.play().catch(() => {
      // Ignore a video that was replaced while it was starting.
      if (videoRef.current !== video) return
      video.muted = true
      setMuted(true)
      video.play().catch(error => console.warn('Unable to autoplay the hero video:', error.message))
    })
  }, [active, isVideo, media?.src])

  useEffect(() => {
    if (count < 2 || (isVideo && !videoFailed)) return
    const timer = window.setTimeout(() => setActive(index => (index + 1) % count), isMobile ? 8000 : 10000)
    return () => window.clearTimeout(timer)
  }, [active, count, isMobile, isVideo, videoFailed])

  if (!media) return null

  const show = index => setActive((index + count) % count)
  const handleEnded = () => {
    const video = videoRef.current
    if (!video) return

    // Plays once with sound, once muted, then moves on (a lone video keeps looping muted).
    if (videoPassRef.current === 0 || count === 1) {
      videoPassRef.current = 1
      video.currentTime = 0
      video.muted = true
      setMuted(true)
      video.play().catch(error => console.warn('Unable to replay the hero video muted:', error.message))
      return
    }
    show(active + 1)
  }
  const toggleSound = () => {
    const video = videoRef.current
    if (!video) return

    if (video.paused) {
      video.muted = false
      setMuted(false)
      video.play().catch(error => console.warn('Unable to play the hero video with sound:', error.message))
      return
    }

    video.muted = !muted
    setMuted(!muted)
  }

  const alt = text(slide.alt)
  const mobileImage = text(slide.image_mobile)
  const content = isVideo
    ? <video ref={videoRef} key={active + media.src} className="hero-media" src={media.src} width={isMobile ? '900' : '1440'} height={isMobile ? '1200' : '550'} autoPlay muted={muted} playsInline preload="auto" onEnded={handleEnded} onError={() => setVideoFailed(true)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} aria-label={alt || 'Mugdog promotional video'} />
    : <picture>
        {mobileImage && <source media="(max-width: 700px)" srcSet={mobileImage} width="900" height="1200" />}
        <img className="hero-media" src={media.src} alt={alt || 'Shop Mugdog gifts'} width="1440" height="550" fetchpriority="high" />
      </picture>

  return (
    <section className="hero-banner">
      <div className="hero-carousel">
        {text(slide.link) ? <SmartLink url={slide.link} aria-label={alt || undefined}>{content}</SmartLink> : content}
        {(isVideo || count > 1) && <div className="hero-carousel-controls" aria-label="Hero banner controls">
          {isVideo && <button
            type="button"
            className="hero-sound"
            aria-label={!playing ? 'Play video with sound' : muted ? 'Turn video sound on' : 'Mute video'}
            aria-pressed={!muted}
            onClick={toggleSound}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H3v6h3l5 4V5Z" />
              {muted ? <path d="m16 9 5 6m0-6-5 6" /> : <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></>}
            </svg>
          </button>}
          {count > 1 && <>
            <button type="button" aria-label="Show previous banner" onClick={() => show(active - 1)}>‹</button>
            <div className="hero-carousel-dots">
              {slides.map((_, index) => <button key={index} type="button" aria-label={`Show banner ${index + 1}`} aria-current={active === index ? 'true' : undefined} onClick={() => show(index)} />)}
            </div>
            <button type="button" aria-label="Show next banner" onClick={() => show(active + 1)}>›</button>
          </>}
        </div>}
      </div>
    </section>)
}
