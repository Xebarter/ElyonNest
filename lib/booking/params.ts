import { z } from 'zod'

export const DAY_MS = 86_400_000

/** Today's date in Kampala (UTC+3, no daylight saving), as YYYY-MM-DD. */
export function todayKampala(now = Date.now()) {
  return new Date(now + 3 * 3_600_000).toISOString().slice(0, 10)
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

export function nightsBetween(checkIn: string, checkOut: string) {
  return Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / DAY_MS)
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const one = (v: unknown) => (Array.isArray(v) ? v[0] : v)

export const searchSchema = z.object({
  branch: z.string().regex(/^[a-z0-9-]+$/).max(80),
  in: date,
  out: date,
  adults: z.coerce.number().int().min(1).max(6).catch(2),
  children: z.coerce.number().int().min(0).max(5).catch(0),
  type: z.string().regex(/^[a-z0-9-]+$/).max(80).optional().catch(undefined),
  promo: z.string().trim().max(40).optional().catch(undefined),
})
export type SearchParams = z.infer<typeof searchSchema>

/** Validates raw URL params; returns null when dates are missing or impossible. */
export function parseSearch(raw: Record<string, string | string[] | undefined>): SearchParams | null {
  const flat = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, one(v)]))
  const parsed = searchSchema.safeParse(flat)
  if (!parsed.success) return null
  const p = parsed.data
  const today = todayKampala()
  if (p.in < today || p.out <= p.in || nightsBetween(p.in, p.out) > 365) return null
  if (p.adults + p.children > 6) return null
  return p
}

export const checkoutSchema = searchSchema.extend({
  type: z.string().regex(/^[a-z0-9-]+$/).max(80),
  plan: z.uuid(),
  svc: z
    .string()
    .optional()
    .catch(undefined)
    .transform((v) => (v ? v.split(',').filter((id) => z.uuid().safeParse(id).success).slice(0, 10) : [])),
})

export function parseCheckout(raw: Record<string, string | string[] | undefined>) {
  const flat: Record<string, unknown> = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, one(v)]))
  const picked = [flat.svc, ...(Array.isArray(raw.svcs) ? raw.svcs : raw.svcs ? [raw.svcs] : [])].filter((x): x is string => typeof x === 'string' && x.length > 0)
  flat.svc = picked.join(',')
  delete flat.svcs
  const parsed = checkoutSchema.safeParse(flat)
  if (!parsed.success) return null
  const p = parsed.data
  if (p.in < todayKampala() || p.out <= p.in || nightsBetween(p.in, p.out) > 365) return null
  return p
}

export const ERROR_MESSAGES: Record<string, string> = {
  invalid_dates: 'Please choose valid dates. Check-in cannot be in the past and check-out must be after check-in.',
  min_nights: 'This rate has a minimum length of stay. Please extend your dates.',
  max_nights: 'This rate has a maximum length of stay. Please shorten your dates.',
  rate_not_valid_for_dates: 'This rate is not available for the dates you chose.',
  too_many_guests: 'This apartment cannot host that many guests.',
  promo_invalid: 'That promo code is not valid for this stay.',
  service_unavailable: 'One of the selected extras is no longer available.',
  not_bookable: 'This apartment is not open for online booking.',
  sold_out: 'Sorry, that apartment has just been taken for your dates. Please choose other dates or another apartment.',
  guest_details_required: 'Please enter your name, a valid email and a phone number.',
  rate_plan_not_found: 'That rate is no longer available.',
  unit_type_not_found: 'That apartment is no longer available.',
}

export const messageFor = (code: string | undefined) => (code && ERROR_MESSAGES[code]) || 'Something went wrong. Please try again.'
