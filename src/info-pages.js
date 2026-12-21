// Built-in info pages, shown until a Shopify page "mugdog-<slug>" exists: slug -> [title, text].
export const builtInPages = contact => ({
  about: ['About Us', 'Mugdog is a Jaipur-based gifting studio crafting custom mugs, beer mugs, tote bags and festive gift sets. Every piece is designed to be personal, printed with care and delivered with a smile.'],
  contact: ['Contact Us', `Call or WhatsApp us on ${contact.phone}, or write to ${contact.email}. ${contact.address}.`],
  shipping: ['Shipping Policy', 'Same-day delivery in Jaipur on eligible orders. Pan-India orders ship in 4–7 business days.'],
  refund: ['Refund Policy', 'Customised products are made to order and cannot be returned. Damaged items are replaced — message us with photos within 48 hours.'],
  privacy: ['Privacy Policy', 'We only use your details to process and deliver your orders.'],
  terms: ['Terms of Service', 'By placing an order you agree to our shipping and refund policies.'],
})
