import type { SupabaseClient } from '@supabase/supabase-js'
import type { ReceiptData } from './receipt-pdf'

type PaymentRow = {
  kind: string
  method: string
  status: string
  amount: number
  currency: string
  external_reference: string
  provider_reference: string
  completed_at: string | null
  created_at: string
  receipt: { number: string } | { number: string }[] | null
}

type ReservationRow = {
  reference: string
  check_in: string
  check_out: string
  total: number
  currency: string
  guest: { full_name: string } | null
  unit_type: { name: string } | null
  branch: { name: string; address: string; phone: string; email: string } | null
}

/**
 * Builds receipt content for a reservation using whatever client is passed in: the admin client for the
 * public token route, or the signed-in staff client (so RLS decides who may see which branch).
 */
export async function loadReceiptData(client: SupabaseClient, reservationId: string, onlyPaymentId?: string): Promise<ReceiptData | null> {
  const { data: res } = await client
    .from('reservations')
    .select('reference, check_in, check_out, total, currency, guest:guests(full_name), unit_type:unit_types(name), branch:branches(name, address, phone, email)')
    .eq('id', reservationId)
    .maybeSingle()
  if (!res) return null
  const r = res as unknown as ReservationRow

  let query = client
    .from('payments')
    .select('kind, method, status, amount, currency, external_reference, provider_reference, completed_at, created_at, receipt:receipts(number)')
    .eq('reservation_id', reservationId)
    .eq('status', 'succeeded')
    .order('created_at')
  if (onlyPaymentId) query = query.eq('id', onlyPaymentId)
  const { data: pays } = await query
  const rows = (pays ?? []) as unknown as PaymentRow[]
  if (rows.length === 0) return null

  const lines = rows.map((p) => {
    const receipt = Array.isArray(p.receipt) ? p.receipt[0] : p.receipt
    return {
      number: receipt?.number ?? '',
      kind: p.kind,
      method: p.method,
      amount: Number(p.amount),
      currency: p.currency,
      at: p.completed_at ?? p.created_at,
      reference: p.external_reference || p.provider_reference,
    }
  })
  const paid = rows.reduce((s, p) => s + (p.kind === 'payment' ? Number(p.amount) : p.kind === 'refund' ? -Number(p.amount) : 0), 0)
  return {
    branch: r.branch ?? { name: '', address: '', phone: '', email: '' },
    reservation: {
      reference: r.reference,
      guest: r.guest?.full_name ?? '',
      check_in: r.check_in,
      check_out: r.check_out,
      unit_type: r.unit_type?.name ?? '',
      total: Number(r.total),
      currency: r.currency,
    },
    lines,
    paid,
  }
}
