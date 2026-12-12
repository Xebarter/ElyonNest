import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { addDays, nightsBetween, todayKampala } from '@/lib/booking/params'
import { BoardGrid, type BoardItem, type BoardRow } from './board-grid'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Allocation board | Elyon Nest' }

const DAYS = 21
const DATE = /^\d{4}-\d{2}-\d{2}$/

export default async function BoardPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const ctx = await requirePermissionPage('reservations.view')
  const sp = await searchParams
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const branch = branches.find((b) => b.id === active)

  if (!branch) {
    return (
      <div className="adm-workspace">
        <div className="adm-heading">
          <div>
            <span className="adm-kicker">Front desk</span>
            <h1>Allocation board</h1>
            <p>Choose a branch from the switcher at the top to see its units.</p>
          </div>
        </div>
      </div>
    )
  }

  const today = todayKampala()
  const from = sp.from && DATE.test(sp.from) ? sp.from : today
  const to = addDays(from, DAYS)
  const supabase = await createClient()

  const [{ data: units }, { data: types }, { data: reservations }, { data: blocks }] = await Promise.all([
    supabase.from('units').select('id, code, unit_type_id, out_of_service, active').eq('branch_id', branch.id).eq('active', true).order('sort_order').order('code'),
    supabase.from('unit_types').select('id, name').eq('branch_id', branch.id).order('sort_order').order('name'),
    supabase
      .from('reservations')
      .select('id, unit_id, status, check_in, check_out, reference, guest:guests(full_name)')
      .eq('branch_id', branch.id)
      .in('status', ['hold', 'confirmed', 'checked_in'])
      .lt('check_in', to)
      .gt('check_out', from),
    supabase.from('unit_blocks').select('id, unit_id, starts_on, ends_on, reason').eq('branch_id', branch.id).lte('starts_on', to).gte('ends_on', from),
  ])

  const typeName = new Map(((types ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name]))
  const byUnit = new Map<string, BoardItem[]>()
  const push = (unitId: string, item: BoardItem) => byUnit.set(unitId, [...(byUnit.get(unitId) ?? []), item])

  const clip = (start: string, end: string) => {
    const a = Math.max(0, nightsBetween(from, start))
    const b = Math.min(DAYS, nightsBetween(from, end))
    return { start: a, span: b - a, clippedStart: nightsBetween(from, start) < 0 }
  }

  for (const r of (reservations ?? []) as unknown as { id: string; unit_id: string; status: string; check_in: string; check_out: string; reference: string; guest: { full_name: string } | null }[]) {
    const c = clip(r.check_in, r.check_out)
    if (c.span > 0) push(r.unit_id, { kind: 'res', id: r.id, label: `${r.guest?.full_name ?? ''} · ${r.reference}`, status: r.status, ...c })
  }
  for (const b of (blocks ?? []) as { id: string; unit_id: string; starts_on: string; ends_on: string; reason: string }[]) {
    const c = clip(b.starts_on, addDays(b.ends_on, 1))
    if (c.span > 0) push(b.unit_id, { kind: 'block', id: b.id, label: b.reason, status: 'block', ...c })
  }

  const rows: BoardRow[] = ((units ?? []) as { id: string; code: string; unit_type_id: string; out_of_service: boolean }[]).map((u) => ({
    unitId: u.id,
    code: u.code,
    typeId: u.unit_type_id,
    typeName: typeName.get(u.unit_type_id) ?? 'Apartment',
    outOfService: u.out_of_service,
    items: byUnit.get(u.id) ?? [],
  }))
  const order = new Map(((types ?? []) as { id: string }[]).map((t, i) => [t.id, i]))
  rows.sort((a, b) => (order.get(a.typeId) ?? 0) - (order.get(b.typeId) ?? 0))

  const days = Array.from({ length: DAYS }, (_, i) => {
    const d = addDays(from, i)
    return {
      label: new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }),
      weekday: new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short' }),
      today: d === today,
    }
  })

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">Front desk · {branch.name}</span>
          <h1>Allocation board</h1>
          <p>Every unit across the next {DAYS} days. Gold is held awaiting payment, maroon is confirmed, green is in house.</p>
        </div>
        <div className="adm-actions" style={{ marginTop: 0 }}>
          <Link className="adm-button secondary small" href={`/admin/board?from=${addDays(from, -7)}`}>
            ← Week
          </Link>
          <Link className="adm-button secondary small" href="/admin/board">
            Today
          </Link>
          <Link className="adm-button secondary small" href={`/admin/board?from=${addDays(from, 7)}`}>
            Week →
          </Link>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="adm-empty">This branch has no active units yet. Add them under Property → Units.</p>
      ) : (
        <BoardGrid days={days} rows={rows} canMove={can(ctx.assignments, 'reservations.manage', branch.id)} />
      )}
    </div>
  )
}
