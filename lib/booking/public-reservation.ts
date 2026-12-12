import { createAdminClient } from '@/lib/supabase/admin'

export type PublicReservation = {
  id: string
  branch_id: string
  reference: string
  status: 'hold' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'expired' | 'no_show'
  check_in: string
  check_out: string
  nights: number
  adults: number
  children: number
  currency: string
  total: number
  due_now: number
  security_deposit: number
  hold_expires_at: string | null
  guest: { full_name: string; email: string; phone: string }
  unit_type: { name: string }
  branch: { name: string; address: string; phone: string; whatsapp: string; email: string; check_in_time: string; check_out_time: string; slug: string }
  lines: { id: string; position: number; kind: string; description: string; amount: number }[]
}

/** Server-only lookup by the unguessable public token. Never expose other guests' data. */
export async function getReservationByToken(token: string): Promise<PublicReservation | null> {
  if (!/^[a-f0-9]{64}$/.test(token)) return null
  const { data } = await createAdminClient()
    .from('reservations')
    .select(
      'id, branch_id, reference, status, check_in, check_out, nights, adults, children, currency, total, due_now, security_deposit, hold_expires_at, guest:guests(full_name, email, phone), unit_type:unit_types(name), branch:branches(name, address, phone, whatsapp, email, check_in_time, check_out_time, slug), lines:reservation_lines(id, position, kind, description, amount)',
    )
    .eq('public_token', token)
    .maybeSingle()
  if (!data) return null
  const r = data as unknown as PublicReservation
  r.lines = [...(r.lines ?? [])].sort((a, b) => a.position - b.position)
  return r
}
