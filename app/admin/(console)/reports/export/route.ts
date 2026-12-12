import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getStaffContext } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { addDays, nightsBetween } from '@/lib/booking/params'
import { getDaily, toCsv } from '@/lib/reports/daily'

export const dynamic = 'force-dynamic'

const query = z.object({
  kind: z.enum(['daily', 'reservations', 'payments']),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  branch: z.uuid().optional(),
})

/** CSV download. The signed-in user's client is used, so row-level security limits the data to their branches. */
export async function GET(request: Request) {
  const ctx = await getStaffContext()
  if (!ctx) return new NextResponse('Unauthorised', { status: 401 })
  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return new NextResponse('Bad request', { status: 400 })
  const { kind, from, to, branch } = parsed.data
  if (to < from || nightsBetween(from, to) > 366) return new NextResponse('Choose a range of up to one year', { status: 400 })
  if (!can(ctx.assignments, 'reports.view', branch ?? null)) return new NextResponse('Forbidden', { status: 403 })

  const supabase = await createClient()
  let body = ''

  if (kind === 'daily') {
    const rows = await getDaily(supabase, branch ?? null, from, to)
    if (!rows) return new NextResponse('Report unavailable', { status: 500 })
    body = toCsv(
      ['date', 'available_nights', 'sold_nights', 'occupancy_percent', 'room_revenue', 'collected', 'refunded'],
      rows.map((r) => [r.day, r.available, r.sold, r.available ? Math.round((r.sold / r.available) * 1000) / 10 : 0, r.room_revenue, r.collected, r.refunded]),
    )
  } else if (kind === 'reservations') {
    let q = supabase
      .from('reservations')
      .select('reference, status, source, check_in, check_out, nights, adults, children, currency, total, created_at, guest:guests(full_name, email, phone), unit_type:unit_types(name), unit:units(code), branch:branches(name)')
      .gte('check_in', from)
      .lte('check_in', to)
      .order('check_in')
      .limit(20000)
    if (branch) q = q.eq('branch_id', branch)
    const { data, error } = await q
    if (error) return new NextResponse('Export failed', { status: 500 })
    type R = { reference: string; status: string; source: string; check_in: string; check_out: string; nights: number; adults: number; children: number; currency: string; total: number; created_at: string; guest: { full_name: string; email: string; phone: string } | null; unit_type: { name: string } | null; unit: { code: string } | null; branch: { name: string } | null }
    body = toCsv(
      ['reference', 'branch', 'status', 'source', 'check_in', 'check_out', 'nights', 'adults', 'children', 'apartment_type', 'unit', 'guest', 'email', 'phone', 'currency', 'total', 'created_at'],
      ((data ?? []) as unknown as R[]).map((r) => [r.reference, r.branch?.name, r.status, r.source, r.check_in, r.check_out, r.nights, r.adults, r.children, r.unit_type?.name, r.unit?.code, r.guest?.full_name, r.guest?.email, r.guest?.phone, r.currency, r.total, r.created_at]),
    )
  } else {
    if (!can(ctx.assignments, 'payments.view', branch ?? null)) return new NextResponse('Forbidden', { status: 403 })
    let q = supabase
      .from('payments')
      .select('created_at, completed_at, kind, method, status, amount, currency, external_reference, provider_reference, reason, flag, reservation:reservations(reference), branch:branches(name), receipt:receipts(number)')
      .gte('created_at', `${from}T00:00:00+03:00`)
      .lt('created_at', `${addDays(to, 1)}T00:00:00+03:00`)
      .order('created_at')
      .limit(20000)
    if (branch) q = q.eq('branch_id', branch)
    const { data, error } = await q
    if (error) return new NextResponse('Export failed', { status: 500 })
    type P = { created_at: string; completed_at: string | null; kind: string; method: string; status: string; amount: number; currency: string; external_reference: string; provider_reference: string; reason: string; flag: string; reservation: { reference: string } | null; branch: { name: string } | null; receipt: { number: string } | { number: string }[] | null }
    body = toCsv(
      ['created_at', 'completed_at', 'branch', 'reservation', 'receipt', 'kind', 'method', 'status', 'amount', 'currency', 'reference', 'reason', 'flag'],
      ((data ?? []) as unknown as P[]).map((p) => [
        p.created_at,
        p.completed_at,
        p.branch?.name,
        p.reservation?.reference,
        (Array.isArray(p.receipt) ? p.receipt[0] : p.receipt)?.number,
        p.kind,
        p.method,
        p.status,
        p.amount,
        p.currency,
        p.external_reference || p.provider_reference,
        p.reason,
        p.flag,
      ]),
    )
  }

  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="elyon-nest-${kind}-${from}-to-${to}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
