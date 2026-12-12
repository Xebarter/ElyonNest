import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createPublicClient } from '@/lib/supabase/public'

export const revalidate = 30

const query = z.object({
  branch: z.string().regex(/^[a-z0-9-]+$/).max(80),
  type: z.string().regex(/^[a-z0-9-]+$/).max(80),
  month: z.string().regex(/^\d{4}-\d{2}$/),
})

/** Per-night availability for one apartment type and month. Public: only counts, never guest data. */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const parsed = query.safeParse(Object.fromEntries(url.searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  const { branch, type, month } = parsed.data

  const supabase = createPublicClient()
  const { data: b } = await supabase.from('branches').select('id').eq('slug', branch).maybeSingle()
  if (!b) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: t } = await supabase.from('unit_types').select('id').eq('branch_id', b.id).eq('slug', type).maybeSingle()
  if (!t) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const [year, mon] = month.split('-').map(Number) as [number, number]
  const from = new Date(Date.UTC(year, mon - 1, 1))
  const to = new Date(Date.UTC(year, mon, 0))
  const fmt = (d: Date) => d.toISOString().slice(0, 10)

  const { data, error } = await supabase.rpc('unit_type_calendar', { p_unit_type: t.id, p_from: fmt(from), p_to: fmt(to) })
  if (error) return NextResponse.json({ error: 'Unavailable' }, { status: 500 })
  const days: Record<string, number> = {}
  for (const row of (data ?? []) as { day: string; available: number }[]) days[row.day] = row.available
  return NextResponse.json({ days }, { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' } })
}
