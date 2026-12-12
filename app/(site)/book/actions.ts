'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createPublicClient } from '@/lib/supabase/public'
import { messageFor, nightsBetween, todayKampala } from '@/lib/booking/params'

export type HoldState = { error?: string }

const schema = z.object({
  plan: z.uuid(),
  in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.coerce.number().int().min(1).max(6),
  children: z.coerce.number().int().min(0).max(5),
  promo: z.string().trim().max(40).optional(),
  svc: z.string().max(500).optional(),
  full_name: z.string().trim().min(2, 'Please enter your full name.').max(120),
  email: z.email('Please enter a valid email address.').max(200),
  phone: z.string().trim().min(6, 'Please enter a phone number we can reach you on.').max(40),
  nationality: z.string().trim().max(80).optional(),
  special: z.string().trim().max(1000).optional(),
  terms: z.literal('on', 'Please accept the booking terms to continue.'),
})

async function clientKey() {
  const h = await headers()
  const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim()
  return forwarded || h.get('x-real-ip') || 'unknown'
}

export async function createHold(_prev: HoldState, formData: FormData): Promise<HoldState> {
  // Honeypot: real visitors never fill this hidden field.
  if (String(formData.get('company') ?? '').length > 0) return { error: messageFor(undefined) }

  const parsed = schema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check your details.' }
  const v = parsed.data
  if (v.in < todayKampala() || v.out <= v.in || nightsBetween(v.in, v.out) > 365) return { error: messageFor('invalid_dates') }

  const supabase = createPublicClient()
  const key = await clientKey()
  const { data: allowed } = await supabase.rpc('check_rate_limit', { p_key: `hold:${key}`, p_limit: 8, p_window_seconds: 900 })
  if (allowed === false) return { error: 'Too many booking attempts. Please wait a few minutes and try again.' }

  const { data: plan } = await supabase.from('rate_plans').select('unit_type_id').eq('id', v.plan).maybeSingle()
  if (!plan) return { error: messageFor('rate_plan_not_found') }

  const services = (v.svc ?? '')
    .split(',')
    .filter((id) => z.uuid().safeParse(id).success)
    .slice(0, 10)
    .map((service_id) => ({ service_id, quantity: 1 }))

  const { data, error } = await supabase.rpc('create_booking_hold', {
    p_unit_type: plan.unit_type_id,
    p_rate_plan: v.plan,
    p_check_in: v.in,
    p_check_out: v.out,
    p_adults: v.adults,
    p_children: v.children,
    p_guest: { full_name: v.full_name, email: v.email, phone: v.phone, nationality: v.nationality ?? '' },
    p_source: 'website',
    p_promo: v.promo || null,
    p_services: services,
    p_special: v.special ?? '',
  })
  if (error || !data) return { error: 'We could not reserve that right now. Please try again.' }
  const result = data as { ok: boolean; error?: string; public_token?: string }
  if (!result.ok || !result.public_token) return { error: messageFor(result.error) }
  redirect(`/book/${result.public_token}`)
}
