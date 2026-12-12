import { cache } from 'react'
import { createPublicClient } from '@/lib/supabase/public'
import type { TourSection } from '@/lib/tour'

export type PublicBranch = {
  id: string
  slug: string
  name: string
  area: string
  address: string
  city: string
  country: string
  phone: string
  whatsapp: string
  email: string
  latitude: number | null
  longitude: number | null
  description: string
  check_in_time: string
  check_out_time: string
  currency: string
  hold_minutes: number
}

export type PublicUnitType = {
  id: string
  branch_id: string
  slug: string
  name: string
  summary: string
  description: string
  bedrooms: number
  bathrooms: number
  max_guests: number
  size_sqm: number | null
  bed_configuration: string
  cover_url: string
  cover_alt: string
  /** Lowest published nightly rate, or null when no rate is published (price is then never shown). */
  from_rate: number | null
}

export type PublicRatePlan = {
  id: string
  name: string
  description: string
  nightly_rate: number
  weekend_rate: number | null
  weekly_discount_percent: number
  monthly_discount_percent: number
  min_nights: number
  max_nights: number | null
  refundable: boolean
  cancellation_policy: string
  prepayment_percent: number
  security_deposit: number
}

export type Photo = { id: string; url: string; alt: string; unit_type_id: string | null }
export type Faq = { id: string; question: string; answer: string; branch_id: string | null }
export type Testimonial = { id: string; guest_name: string; stay_label: string; quote: string; rating: number | null; branch_id: string | null }
export type Banner = { id: string; message: string; link_label: string; link_url: string }
export type NamedItem = { name: string; category: string }
export type ServiceItem = { name: string; category: string; description: string; price: number | null; pricing_unit: string }

const BRANCH_COLUMNS =
  'id, slug, name, area, address, city, country, phone, whatsapp, email, latitude, longitude, description, check_in_time, check_out_time, currency, hold_minutes'
const TYPE_COLUMNS =
  'id, branch_id, slug, name, summary, description, bedrooms, bathrooms, max_guests, size_sqm, bed_configuration, cover_url, cover_alt'

export function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

export function formatMoney(amount: number, currency = 'UGX') {
  return new Intl.NumberFormat('en-UG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
}

export function formatTime(value: string) {
  const [h = '0', m = '00'] = value.split(':')
  const hour = Number(h)
  return `${hour % 12 || 12}:${m} ${hour < 12 ? 'AM' : 'PM'}`
}

export const getBranches = cache(async (): Promise<PublicBranch[]> => {
  const { data } = await createPublicClient().from('branches').select(BRANCH_COLUMNS).order('sort_order').order('name')
  return (data ?? []) as PublicBranch[]
})

export const getBranch = cache(async (slug: string): Promise<PublicBranch | null> => {
  const { data } = await createPublicClient().from('branches').select(BRANCH_COLUMNS).eq('slug', slug).maybeSingle()
  return (data as PublicBranch | null) ?? null
})

function withinValidity(plan: { valid_from: string | null; valid_to: string | null }, today: string) {
  return (!plan.valid_from || plan.valid_from <= today) && (!plan.valid_to || plan.valid_to >= today)
}

export const getUnitTypes = cache(async (branchId: string): Promise<PublicUnitType[]> => {
  const supabase = createPublicClient()
  const { data: types } = await supabase.from('unit_types').select(TYPE_COLUMNS).eq('branch_id', branchId).order('sort_order').order('name')
  const list = (types ?? []) as Omit<PublicUnitType, 'from_rate'>[]
  if (!list.length) return []
  const { data: plans } = await supabase
    .from('rate_plans')
    .select('unit_type_id, nightly_rate, valid_from, valid_to')
    .in('unit_type_id', list.map((t) => t.id))
  const today = new Date().toISOString().slice(0, 10)
  const lowest = new Map<string, number>()
  for (const plan of plans ?? []) {
    if (!withinValidity(plan as { valid_from: string | null; valid_to: string | null }, today)) continue
    const current = lowest.get(plan.unit_type_id as string)
    if (current === undefined || (plan.nightly_rate as number) < current) lowest.set(plan.unit_type_id as string, plan.nightly_rate as number)
  }
  return list.map((t) => ({ ...t, from_rate: lowest.get(t.id) ?? null }))
})

export const getUnitType = cache(async (branchId: string, slug: string): Promise<PublicUnitType | null> => {
  return (await getUnitTypes(branchId)).find((t) => t.slug === slug) ?? null
})

export async function getRatePlans(unitTypeId: string): Promise<PublicRatePlan[]> {
  const { data } = await createPublicClient()
    .from('rate_plans')
    .select(
      'id, name, description, nightly_rate, weekend_rate, weekly_discount_percent, monthly_discount_percent, min_nights, max_nights, refundable, cancellation_policy, prepayment_percent, security_deposit, valid_from, valid_to',
    )
    .eq('unit_type_id', unitTypeId)
    .order('sort_order')
    .order('nightly_rate')
  const today = new Date().toISOString().slice(0, 10)
  return ((data ?? []) as (PublicRatePlan & { valid_from: string | null; valid_to: string | null })[]).filter((p) => withinValidity(p, today))
}

export async function getPhotos(branchId: string, unitTypeId?: string): Promise<Photo[]> {
  let query = createPublicClient().from('property_images').select('id, url, alt, unit_type_id').eq('branch_id', branchId).order('sort_order')
  query = unitTypeId ? query.eq('unit_type_id', unitTypeId) : query.is('unit_type_id', null)
  const { data } = await query
  return (data ?? []) as Photo[]
}

/** Only amenities an administrator has confirmed (also enforced by RLS). */
export async function getBranchAmenities(branchId: string): Promise<NamedItem[]> {
  const { data } = await createPublicClient()
    .from('branch_amenities')
    .select('amenity:amenities(name, category)')
    .eq('branch_id', branchId)
    .eq('confirmed', true)
  return flattenAmenity(data)
}

export async function getUnitTypeAmenities(unitTypeId: string): Promise<NamedItem[]> {
  const { data } = await createPublicClient()
    .from('unit_type_amenities')
    .select('amenity:amenities(name, category)')
    .eq('unit_type_id', unitTypeId)
    .eq('confirmed', true)
  return flattenAmenity(data)
}

function flattenAmenity(data: unknown): NamedItem[] {
  const rows = (data ?? []) as { amenity: NamedItem | NamedItem[] | null }[]
  return rows
    .map((r) => (Array.isArray(r.amenity) ? r.amenity[0] : r.amenity))
    .filter((a): a is NamedItem => !!a)
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
}

export async function getBranchServices(branchId: string): Promise<ServiceItem[]> {
  const { data } = await createPublicClient()
    .from('branch_services')
    .select('price, pricing_unit, service:services(name, category, description)')
    .eq('branch_id', branchId)
    .eq('confirmed', true)
  const rows = (data ?? []) as unknown as { price: number | null; pricing_unit: string; service: Omit<ServiceItem, 'price' | 'pricing_unit'> | Omit<ServiceItem, 'price' | 'pricing_unit'>[] | null }[]
  return rows
    .map((r) => {
      const s = Array.isArray(r.service) ? r.service[0] : r.service
      return s ? { ...s, price: r.price, pricing_unit: r.pricing_unit } : null
    })
    .filter((s): s is ServiceItem => !!s)
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function getFaqs(branchId?: string): Promise<Faq[]> {
  let query = createPublicClient().from('faqs').select('id, question, answer, branch_id').order('sort_order')
  if (branchId) query = query.or(`branch_id.eq.${branchId},branch_id.is.null`)
  const { data } = await query
  return (data ?? []) as Faq[]
}

export async function getTestimonials(branchId?: string): Promise<Testimonial[]> {
  let query = createPublicClient().from('testimonials').select('id, guest_name, stay_label, quote, rating, branch_id').order('sort_order')
  if (branchId) query = query.or(`branch_id.eq.${branchId},branch_id.is.null`)
  const { data } = await query
  return (data ?? []) as Testimonial[]
}

export async function getActiveBanner(): Promise<Banner | null> {
  const now = new Date().toISOString()
  const { data } = await createPublicClient()
    .from('banners')
    .select('id, message, link_label, link_url, starts_at, ends_at')
    .is('branch_id', null)
    .or(`starts_at.is.null,starts_at.lte.${now}`)
    .order('created_at', { ascending: false })
    .limit(10)
  const live = ((data ?? []) as (Banner & { ends_at: string | null })[]).find((b) => !b.ends_at || b.ends_at > now)
  return live ?? null
}

export async function getBranchStories(branchId: string): Promise<TourSection[]> {
  const { data } = await createPublicClient().from('tour_sections').select('*').eq('published', true).eq('branch_id', branchId).order('sort_order').order('id')
  return (data ?? []) as TourSection[]
}
