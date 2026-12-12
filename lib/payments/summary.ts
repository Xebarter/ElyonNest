import { createAdminClient } from '@/lib/supabase/admin'

export type PaymentSummary = { paid: number; refunded: number; charges: number; pending: number }

/** Server-only totals for a reservation, read with the service role (guests cannot read payments directly). */
export async function getPaymentSummary(reservationId: string): Promise<PaymentSummary> {
  const admin = createAdminClient()
  const [{ data: balance }, { data: pending }] = await Promise.all([
    admin.from('reservation_balances').select('paid, refunded, charges').eq('reservation_id', reservationId).maybeSingle(),
    admin.from('payments').select('amount').eq('reservation_id', reservationId).eq('status', 'pending').eq('kind', 'payment'),
  ])
  const b = (balance ?? { paid: 0, refunded: 0, charges: 0 }) as { paid: number | null; refunded: number | null; charges: number | null }
  return {
    // Net of refunds: what the guest still holds against the booking.
    paid: Number(b.paid ?? 0) - Number(b.refunded ?? 0),
    refunded: Number(b.refunded ?? 0),
    charges: Number(b.charges ?? 0),
    pending: (pending ?? []).reduce((s, p) => s + Number((p as { amount: number }).amount), 0),
  }
}
