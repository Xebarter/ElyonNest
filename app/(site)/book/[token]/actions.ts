'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { processOutbox } from '@/lib/notifications/send'
import { createAdminClient } from '@/lib/supabase/admin'
import { createPublicClient } from '@/lib/supabase/public'
import { getReservationByToken } from '@/lib/booking/public-reservation'
import { getPaymentSummary } from '@/lib/payments/summary'
import { createPurchase, paytotaConfigured } from '@/lib/payments/paytota'
import { siteUrl } from '@/lib/public/data'

export type PayState = { error?: string }

async function clientKey() {
  const h = await headers()
  return h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown'
}

/** Opens a Paytota checkout for what is due now, then sends the guest there. */
export async function startCheckout(token: string, _prev: PayState): Promise<PayState> {
  const r = await getReservationByToken(token)
  if (!r) return { error: 'We could not find this reservation.' }
  if (r.status !== 'hold') return { error: 'This reservation is no longer waiting for payment.' }
  if (!paytotaConfigured()) return { error: 'Online payment is not available right now. Please contact the property to pay.' }

  const { data: allowed } = await createPublicClient().rpc('check_rate_limit', {
    p_key: `pay:${await clientKey()}`,
    p_limit: 10,
    p_window_seconds: 900,
  })
  if (allowed === false) return { error: 'Too many attempts. Please wait a few minutes and try again.' }

  const admin = createAdminClient()
  const created = await admin.rpc('create_online_payment', { p_reservation: r.id, p_provider: 'paytota' })
  const result = created.data as { ok: boolean; error?: string; payment_id?: string; amount?: number; currency?: string; checkout_url?: string; reused?: boolean } | null
  if (created.error || !result) return { error: 'We could not start the payment. Please try again.' }
  if (!result.ok) {
    if (result.error === 'hold_expired') return { error: 'The time to pay has run out and the apartment was released.' }
    if (result.error === 'nothing_due') return { error: 'Nothing is due right now.' }
    return { error: 'We could not start the payment. Please try again.' }
  }
  if (result.reused && result.checkout_url) redirect(result.checkout_url)

  const site = siteUrl()
  let checkoutUrl = ''
  try {
    const purchase = await createPurchase({
      reference: result.payment_id!,
      amount: Number(result.amount),
      currency: String(result.currency),
      description: `${r.reference} · ${r.unit_type.name}, ${r.branch.name}`,
      email: r.guest.email,
      phone: r.guest.phone,
      fullName: r.guest.full_name,
      successRedirect: `${site}/book/${token}?payment=return`,
      failureRedirect: `${site}/book/${token}?payment=failed`,
      cancelRedirect: `${site}/book/${token}?payment=cancelled`,
      callbackUrl: `${site}/api/payments/paytota/webhook`,
    })
    await admin.rpc('attach_provider_reference', {
      p_payment: result.payment_id,
      p_reference: purchase.id,
      p_checkout_url: purchase.checkout_url,
    })
    checkoutUrl = purchase.checkout_url
  } catch {
    // Nothing was charged: close the dangling attempt so it does not count as pending.
    await admin.from('payments').update({ status: 'failed' }).eq('id', result.payment_id!).eq('status', 'pending')
    return { error: 'The payment provider could not be reached. Please try again in a moment.' }
  }
  redirect(checkoutUrl)
}

/** For bookings that need no upfront payment: confirm the stay, pay at the property. */
export async function confirmWithoutPayment(token: string, _prev: PayState): Promise<PayState> {
  const r = await getReservationByToken(token)
  if (!r) return { error: 'We could not find this reservation.' }
  if (r.status !== 'hold') redirect(`/book/${token}`)
  if (r.hold_expires_at && new Date(r.hold_expires_at).getTime() <= Date.now()) return { error: 'This hold has expired. Please search again.' }
  const summary = await getPaymentSummary(r.id)
  if (r.due_now - summary.paid > 0) return { error: 'A payment is required to confirm this booking.' }
  const { data, error } = await createAdminClient().rpc('internal_confirm_reservation', { p_reservation: r.id })
  if (error) return { error: 'We could not confirm the booking. Please try again.' }
  const result = data as { ok?: boolean; error?: string } | null
  if (result && result.ok === false) return { error: 'This hold has expired. Please search again.' }
  after(() => processOutbox().catch(() => undefined))
  redirect(`/book/${token}`)
}
