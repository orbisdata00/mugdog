export function trackMetaEvent(eventName, data = {}) {
  if (typeof window !== 'undefined' && typeof window.fbq === 'function') {
    window.fbq('track', eventName, data)
  }
}
