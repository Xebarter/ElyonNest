import { createPublicClient } from '@/lib/supabase/public'

export type Quote = {
  nights: number
  currency: string
  room_total: number
  long_stay_discount: number
  promotion_id: string | null
  promotion_discount: number
  services_total: number
  service_charge: number
  tax: number
  total: number
  due_now: number
  security_deposit: number
  refundable: boolean
  lines: { position: number; kind: string; description: string; quantity: number; unit_amount: number; amount: number; night?: string }[]
}
export type QuoteResult = { quote: Quote; error?: undefined } | { error: string; quote?: undefined }

/** Authoritative price from the database. Never compute prices in application code. */
export async function getQuote(args: {
  planId: string
  checkIn: string
  checkOut: string
  guests: number
  promo?: string
  services?: string[]
}): Promise<QuoteResult> {
  const { data, error } = await createPublicClient().rpc('quote_stay', {
    p_rate_plan: args.planId,
    p_check_in: args.checkIn,
    p_check_out: args.checkOut,
    p_guests: args.guests,
    p_promo: args.promo || null,
    p_services: (args.services ?? []).map((service_id) => ({ service_id, quantity: 1 })),
  })
  if (error || !data) return { error: 'unavailable' }
  const result = data as Quote & { error?: string }
  if (result.error) return { error: result.error }
  return { quote: result }
}
