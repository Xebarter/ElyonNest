export type TourSection = {
  id: string
  title: string
  eyebrow: string
  description: string
  category: 'hero' | 'apartment' | 'facility' | 'service' | 'gallery' | 'promotion'
  layout: 'split' | 'full'
  animation: 'fade' | 'rise' | 'none'
  media_url: string
  media_type: 'image' | 'video'
  media_alt: string
  occupancy: string
  price: string
  cta_label: string
  cta_url: string
  sort_order: number
  published: boolean
  branch_id: string | null
  updated_at: string
}

export const TOUR_CATEGORIES = [
  { value: 'hero', label: 'Opening', hint: 'Welcome guests in', eyebrow: 'WELCOME TO ELYON NEST', layout: 'full', animation: 'fade' },
  { value: 'apartment', label: 'Apartment', hint: 'Rooms & suites', eyebrow: 'STAY WITH US', layout: 'split', animation: 'rise' },
  { value: 'facility', label: 'Facility', hint: 'Pool, bar, garden…', eyebrow: 'THE ELYON EXPERIENCE', layout: 'split', animation: 'rise' },
  { value: 'service', label: 'Service', hint: 'Amenities & care', eyebrow: 'THOUGHTFUL DETAILS', layout: 'split', animation: 'rise' },
  { value: 'gallery', label: 'Gallery', hint: 'A visual moment', eyebrow: 'A CLOSER LOOK', layout: 'full', animation: 'fade' },
  { value: 'promotion', label: 'Offer', hint: 'Special stay deal', eyebrow: 'SPECIAL OFFER', layout: 'full', animation: 'rise' },
] as const

export const CTA_PRESETS = [
  { label: 'Explore Apartments', url: '/stay' },
  { label: 'View Gallery', url: '/stay' },
  { label: 'Book Now', url: '/book' },
  { label: 'Contact Us', url: '/contact' },
] as const

export function categoryLabel(category: TourSection['category']) {
  return TOUR_CATEGORIES.find((item) => item.value === category)?.label ?? category
}

export function defaultsForCategory(category: TourSection['category']) {
  const match = TOUR_CATEGORIES.find((item) => item.value === category)
  return {
    eyebrow: match?.eyebrow ?? '',
    layout: (match?.layout ?? 'split') as TourSection['layout'],
    animation: (match?.animation ?? 'rise') as TourSection['animation'],
  }
}

export function safeLink(value: string) {
  const trimmed = value.trim()
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed
  if (trimmed.startsWith('#')) return trimmed
  try {
    const url = new URL(trimmed)
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol) ? trimmed : ''
  } catch {
    return ''
  }
}
