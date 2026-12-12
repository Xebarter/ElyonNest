'use server'

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { processOutbox } from '@/lib/notifications/send'
import { createClient } from '@/lib/supabase/server'
import { AuthError, requirePermission } from '@/lib/auth/session'

export type PaymentState = { error?: string; ok?: { receipt: string | null; paymentId: string; balance: number; confirmed: boolean } }
export type SimpleResult = { error: string } | { error?: undefined; message: string }

/** Postgres raises plain-English messages for the business rules; pass those through, hide everything else. */
function friendly(message: string | undefined) {
  if (!message) return 'Could not complete that.'
  const known = [
    'open a cashier shift',
    'enter the transaction reference',
    'already been recorded',
    'amount exceeds the balance',
    'enter an amount above zero',
    'this reservation is',
    'give a reason',
    'refund exceeds',
    'only a completed payment',
    'enter the counted cash',
    'shift is already closed',
    'you already have an open shift',
    'invalid float',
    'not allowed',
  ]
  const hit = known.find((k) => message.includes(k))
  if (!hit) return 'Could not complete that.'
  return message.includes('not allowed') ? 'You do not have permission to do that.' : message.charAt(0).toUpperCase() + message.slice(1)
}

const paymentSchema = z.object({
  reservation_id: z.uuid(),
  kind: z.enum(['payment', 'deposit']),
  method: z.enum(['mobile_money', 'card', 'cash', 'bank_transfer', 'other']),
  amount: z.coerce.number().int('Enter a whole number of shillings.').positive('Enter an amount above zero.'),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
})

export async function takePayment(_prev: PaymentState, formData: FormData): Promise<PaymentState> {
  const parsed = paymentSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' }
  const v = parsed.data
  try {
    const supabase = await createClient()
    const { data: res } = await supabase.from('reservations').select('branch_id').eq('id', v.reservation_id).maybeSingle()
    if (!res) return { error: 'Reservation not found.' }
    await requirePermission('payments.record', (res as { branch_id: string }).branch_id)
    await requirePermission('pos.use', (res as { branch_id: string }).branch_id)
    const { data, error } = await supabase.rpc('record_payment', {
      p_reservation: v.reservation_id,
      p_method: v.method,
      p_amount: v.amount,
      p_external_ref: v.reference ?? '',
      p_note: v.note ?? '',
      p_kind: v.kind,
    })
    if (error) return { error: friendly(error.message) }
    const out = data as { payment_id: string; receipt: string | null; confirmed: boolean; balance: number }
    revalidatePath('/admin/pos')
    revalidatePath('/admin/payments')
    revalidatePath(`/admin/reservations/${v.reservation_id}`)
    if (out.confirmed) after(() => processOutbox().catch(() => undefined))
    return { ok: { receipt: out.receipt, paymentId: out.payment_id, balance: Number(out.balance), confirmed: out.confirmed } }
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function openShift(branchId: string, openingFloat: number): Promise<SimpleResult> {
  try {
    if (!z.uuid().safeParse(branchId).success) return { error: 'Choose a branch.' }
    await requirePermission('pos.use', branchId)
    if (!Number.isInteger(openingFloat) || openingFloat < 0) return { error: 'Enter the opening cash as a whole number.' }
    const supabase = await createClient()
    const { error } = await supabase.rpc('open_shift', { p_branch: branchId, p_float: openingFloat })
    if (error) return { error: friendly(error.message) }
    revalidatePath('/admin/pos')
    revalidatePath('/admin/shifts')
    return { message: 'Shift opened. You can take cash now.' }
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function closeShift(shiftId: string, counted: number, note: string): Promise<SimpleResult> {
  try {
    if (!z.uuid().safeParse(shiftId).success) return { error: 'Shift not found.' }
    await requirePermission('pos.use')
    if (!Number.isInteger(counted) || counted < 0) return { error: 'Enter the cash you counted as a whole number.' }
    const supabase = await createClient()
    const { data, error } = await supabase.rpc('close_shift', { p_shift: shiftId, p_counted: counted, p_note: note })
    if (error) return { error: friendly(error.message) }
    const r = data as { expected: number; counted: number; variance: number }
    revalidatePath('/admin/pos')
    revalidatePath('/admin/shifts')
    const v = Number(r.variance)
    return { message: v === 0 ? 'Shift closed. The drawer balances exactly.' : `Shift closed. Variance: ${v > 0 ? 'over' : 'short'} by ${Math.abs(v).toLocaleString('en-UG')}.` }
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}

export async function refundPayment(paymentId: string, amount: number, reason: string, reference: string): Promise<SimpleResult> {
  try {
    if (!z.uuid().safeParse(paymentId).success) return { error: 'Payment not found.' }
    const supabase = await createClient()
    const { data: pay } = await supabase.from('payments').select('branch_id').eq('id', paymentId).maybeSingle()
    if (!pay) return { error: 'Payment not found.' }
    await requirePermission('payments.refund', (pay as { branch_id: string }).branch_id)
    if (!Number.isInteger(amount) || amount <= 0) return { error: 'Enter the refund amount as a whole number above zero.' }
    const { error } = await supabase.rpc('record_refund', { p_payment: paymentId, p_amount: amount, p_reason: reason, p_external_ref: reference })
    if (error) return { error: friendly(error.message) }
    revalidatePath('/admin/payments')
    revalidatePath('/admin/pos')
    return { message: 'Refund recorded. Send the money back through the same method, then keep the reference with the record.' }
  } catch (e) {
    return { error: e instanceof AuthError ? e.message : 'Could not complete that.' }
  }
}
