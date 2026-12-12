'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { z } from 'zod'
import { processOutbox } from '@/lib/notifications/send'
import { createClient } from '@/lib/supabase/server'
import { AuthError, requirePermission } from '@/lib/auth/session'
import { messageFor, nightsBetween, todayKampala } from '@/lib/booking/params'

export type ActionResult = { error: string } | { error?: undefined; message: string }
export type BookingState = { error?: string }

const dbMessage = (message: string | undefined) => {
  if (!message) return 'Could not complete that.'
  if (message.includes('exclusion') || message.includes('overlap') || message.includes('no_overlap')) return 'That unit is already taken for those dates.'
  if (message.includes('blocked')) return 'That unit is blocked for those dates.'
  if (message.includes('dates_no_longer_available')) return 'The dates are no longer available.'
  if (message.includes('cannot change a')) return 'That change is not allowed for this reservation’s current status.'
  if (message.includes('not allowed')) return 'You do not have permission to do that.'
  return 'Could not complete that.'
}

const bookingSchema = z.object({
  branch_id: z.uuid(),
  type: z.uuid(),
  plan: z.uuid(),
  in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.coerce.number().int().min(1).max(6),
  children: z.coerce.number().int().min(0).max(5),
  source: z.enum(['front_desk', 'phone', 'whatsapp', 'walk_in', 'corporate']),
  full_name: z.string().trim().min(2, 'Enter the guest’s full name.').max(120),
  email: z.union([z.literal(''), z.email('Enter a valid email address.')]),
  phone: z.string().trim().min(6, 'Enter a phone number.').max(40),
  nationality: z.string().trim().max(80).optional(),
  promo: z.string().trim().max(40).optional(),
  unit: z.union([z.literal(''), z.uuid()]).optional(),
  corporate: z.union([z.literal(''), z.uuid()]).optional(),
  hold_minutes: z.coerce.number().int().min(5).max(10080).optional(),
  special: z.string().trim().max(1000).optional(),
})

/** Staff booking: held first (so the dates cannot be sold twice), then confirmed or paid at the POS. */
export async function createStaffBooking(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const parsed = bookingSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' }
  const v = parsed.data
  try {
    await requirePermission('reservations.manage', v.branch_id)
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Not allowed.' }
  }
  if (v.out <= v.in || nightsBetween(v.in, v.out) > 365) return { error: messageFor('invalid_dates') }
  if (v.in < todayKampala()) return { error: messageFor('invalid_dates') }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('create_booking_hold', {
    p_unit_type: v.type,
    p_rate_plan: v.plan,
    p_check_in: v.in,
    p_check_out: v.out,
    p_adults: v.adults,
    p_children: v.children,
    p_guest: { full_name: v.full_name, email: v.email, phone: v.phone, nationality: v.nationality ?? '' },
    p_source: v.source,
    p_promo: v.promo || null,
    p_services: [],
    p_special: v.special ?? '',
    p_unit: v.unit || null,
    p_hold_minutes: v.hold_minutes ?? 60,
    p_corporate: v.corporate || null,
  })
  if (error) return { error: dbMessage(error.message) }
  const result = data as { ok: boolean; error?: string; reservation_id?: string }
  if (!result?.ok || !result.reservation_id) return { error: messageFor(result?.error) }
  revalidatePath('/admin/reservations')
  redirect(`/admin/reservations/${result.reservation_id}`)
}

const idSchema = z.uuid()

type Row = { id: string; branch_id: string; status: string; check_in: string; check_out: string; unit_id: string; unit_type_id: string }

async function load(id: string) {
  if (!idSchema.safeParse(id).success) return null
  const supabase = await createClient()
  const { data } = await supabase.from('reservations').select('id, branch_id, status, check_in, check_out, unit_id, unit_type_id').eq('id', id).maybeSingle()
  return { supabase, row: (data as Row | null) ?? null }
}

function done(id: string, message: string): ActionResult {
  after(() => processOutbox().catch(() => undefined))
  revalidatePath(`/admin/reservations/${id}`)
  revalidatePath('/admin/reservations')
  revalidatePath('/admin/front-desk')
  revalidatePath('/admin/board')
  return { message }
}

export async function confirmReservation(id: string): Promise<ActionResult> {
  try {
    const found = await load(id)
    if (!found?.row) return { error: 'Reservation not found.' }
    await requirePermission('reservations.manage', found.row.branch_id)
    const { error } = await found.supabase.rpc('confirm_reservation', { p_reservation: id })
    if (error) return { error: dbMessage(error.message) }
    return done(id, 'Reservation confirmed.')
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function checkIn(id: string): Promise<ActionResult> {
  try {
    const found = await load(id)
    if (!found?.row) return { error: 'Reservation not found.' }
    const { row, supabase } = found
    await requirePermission('checkin.manage', row.branch_id)
    if (row.status !== 'confirmed') return { error: 'Only a confirmed reservation can be checked in.' }
    if (row.check_in > todayKampala()) return { error: `This guest arrives on ${row.check_in}.` }
    const { error } = await supabase.from('reservations').update({ status: 'checked_in' }).eq('id', id).eq('status', 'confirmed')
    if (error) return { error: dbMessage(error.message) }
    return done(id, 'Guest checked in.')
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function checkOut(id: string): Promise<ActionResult> {
  try {
    const found = await load(id)
    if (!found?.row) return { error: 'Reservation not found.' }
    const { row, supabase } = found
    await requirePermission('checkin.manage', row.branch_id)
    if (row.status !== 'checked_in') return { error: 'Only an in-house guest can be checked out.' }
    const { data: balance } = await supabase.from('reservation_balances').select('balance').eq('reservation_id', id).maybeSingle()
    if (Number((balance as { balance: number } | null)?.balance ?? 0) > 0) {
      return { error: 'There is an unpaid balance. Take payment at the point of sale before checking out.' }
    }
    const { error } = await supabase.from('reservations').update({ status: 'checked_out' }).eq('id', id).eq('status', 'checked_in')
    if (error) return { error: dbMessage(error.message) }
    return done(id, 'Guest checked out.')
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function cancelReservation(id: string, reason: string): Promise<ActionResult> {
  try {
    const found = await load(id)
    if (!found?.row) return { error: 'Reservation not found.' }
    const { row, supabase } = found
    await requirePermission('reservations.manage', row.branch_id)
    const why = reason.trim()
    if (why.length < 3) return { error: 'Give a reason for the cancellation.' }
    if (!['hold', 'confirmed'].includes(row.status)) return { error: 'Only a held or confirmed reservation can be cancelled.' }
    const { error } = await supabase.from('reservations').update({ status: 'cancelled', cancel_reason: why.slice(0, 500) }).eq('id', id).in('status', ['hold', 'confirmed'])
    if (error) return { error: dbMessage(error.message) }
    return done(id, 'Reservation cancelled. If money was received, record a refund from Payments & refunds.')
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function markNoShow(id: string): Promise<ActionResult> {
  try {
    const found = await load(id)
    if (!found?.row) return { error: 'Reservation not found.' }
    const { row, supabase } = found
    await requirePermission('reservations.manage', row.branch_id)
    if (row.status !== 'confirmed') return { error: 'Only a confirmed reservation can be marked as a no-show.' }
    if (row.check_in >= todayKampala()) return { error: 'A guest can only be marked as a no-show after their arrival date.' }
    const { error } = await supabase.from('reservations').update({ status: 'no_show' }).eq('id', id).eq('status', 'confirmed')
    if (error) return { error: dbMessage(error.message) }
    return done(id, 'Marked as a no-show.')
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function moveToUnit(id: string, unitId: string): Promise<ActionResult> {
  try {
    const found = await load(id)
    if (!found?.row) return { error: 'Reservation not found.' }
    const { row, supabase } = found
    await requirePermission('reservations.manage', row.branch_id)
    if (!idSchema.safeParse(unitId).success) return { error: 'Choose a unit.' }
    if (!['hold', 'confirmed', 'checked_in'].includes(row.status)) return { error: 'This reservation can no longer be moved.' }
    if (unitId === row.unit_id) return { message: 'Already in that unit.' }
    const { data: unit } = await supabase.from('units').select('id, unit_type_id, active, out_of_service, branch_id').eq('id', unitId).maybeSingle()
    const u = unit as { unit_type_id: string; active: boolean; out_of_service: boolean; branch_id: string } | null
    if (!u || u.branch_id !== row.branch_id) return { error: 'That unit is not available.' }
    if (u.unit_type_id !== row.unit_type_id) return { error: 'Guests can only be moved between units of the same apartment type, so the price they were quoted stays valid.' }
    if (!u.active || u.out_of_service) return { error: 'That unit is out of service.' }
    await supabase.rpc('release_expired_holds', { p_branch: row.branch_id })
    const { error } = await supabase.from('reservations').update({ unit_id: unitId }).eq('id', id)
    if (error) return { error: dbMessage(error.message) }
    return done(id, 'Moved to the new unit.')
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function saveInternalNotes(id: string, notes: string): Promise<ActionResult> {
  try {
    const found = await load(id)
    if (!found?.row) return { error: 'Reservation not found.' }
    await requirePermission('reservations.manage', found.row.branch_id)
    const { error } = await found.supabase.from('reservations').update({ internal_notes: notes.slice(0, 4000) }).eq('id', id)
    if (error) return { error: dbMessage(error.message) }
    return done(id, 'Notes saved.')
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function addCharge(id: string, description: string, amount: number): Promise<ActionResult> {
  try {
    const found = await load(id)
    if (!found?.row) return { error: 'Reservation not found.' }
    await requirePermission('reservations.manage', found.row.branch_id)
    if (!description.trim()) return { error: 'Describe the charge.' }
    if (!Number.isInteger(amount) || amount === 0) return { error: 'Enter a whole-shilling amount (negative for a correction).' }
    const { error } = await found.supabase.rpc('add_folio_charge', { p_reservation: id, p_description: description.trim().slice(0, 200), p_amount: amount })
    if (error) return { error: error.message.includes('confirmed stay') ? 'Charges can only be added once the stay is confirmed.' : dbMessage(error.message) }
    return done(id, 'Charge added to the folio.')
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}
