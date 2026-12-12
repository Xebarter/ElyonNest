import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { todayKampala } from '@/lib/booking/params'
import { money, shortDate } from '@/lib/admin/format'
import { DeskButton } from './desk-button'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Arrivals & departures | Elyon Nest' }

type Row = {
  id: string
  reference: string
  status: string
  check_in: string
  check_out: string
  adults: number
  children: number
  branch_id: string
  currency: string
  guest: { full_name: string; phone: string } | null
  unit: { code: string } | null
  unit_type: { name: string } | null
}

const SELECT = 'id, reference, status, check_in, check_out, adults, children, branch_id, currency, guest:guests(full_name, phone), unit:units(code), unit_type:unit_types(name)'

export default async function FrontDeskPage() {
  const ctx = await requirePermissionPage('checkin.manage')
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const supabase = await createClient()
  const today = todayKampala()

  const base = () => {
    let q = supabase.from('reservations').select(SELECT)
    if (active) q = q.eq('branch_id', active)
    return q
  }

  const [arrivals, inHouse, departures] = await Promise.all([
    base().eq('status', 'confirmed').lte('check_in', today).gte('check_out', today).order('check_in'),
    base().eq('status', 'checked_in').order('check_out'),
    base().eq('status', 'checked_in').lte('check_out', today).order('check_out'),
  ])
  const upcoming = await base().eq('status', 'confirmed').eq('check_in', today)

  // Balances for the departures list so the desk sees who still owes before they check out.
  const depIds = ((departures.data ?? []) as unknown as Row[]).map((r) => r.id)
  const balances = new Map<string, number>()
  if (depIds.length) {
    const { data } = await supabase.from('reservation_balances').select('reservation_id, balance').in('reservation_id', depIds)
    for (const b of data ?? []) balances.set(b.reservation_id as string, Number(b.balance))
  }

  const arrivalRows = (arrivals.data ?? []) as unknown as Row[]
  const inHouseRows = (inHouse.data ?? []) as unknown as Row[]
  const departureRows = (departures.data ?? []) as unknown as Row[]
  const branchName = (id: string) => (active ? '' : ` · ${branches.find((b) => b.id === id)?.name ?? ''}`)

  const section = (title: string, rows: Row[], kind: 'in' | 'out' | null, empty: string) => (
    <div className="adm-card">
      <div className="adm-card-head">
        <h2>{title}</h2>
        <span className="adm-badge">{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <p className="adm-muted">{empty}</p>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <tbody>
              {rows.map((r) => {
                const owing = balances.get(r.id) ?? 0
                return (
                  <tr key={`${title}-${r.id}`}>
                    <td>
                      <Link href={`/admin/reservations/${r.id}`}>
                        <strong>{r.guest?.full_name}</strong>
                      </Link>
                      <div className="adm-muted">
                        {r.reference} · {r.guest?.phone}
                        {branchName(r.branch_id)}
                      </div>
                    </td>
                    <td>
                      {r.unit?.code} <span className="adm-muted">{r.unit_type?.name}</span>
                      <div className="adm-muted">
                        {shortDate(r.check_in)} → {shortDate(r.check_out)} · {r.adults + r.children} guest{r.adults + r.children === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="num">
                      {kind === 'out' && owing > 0 ? (
                        <>
                          <span className="adm-badge bad">Owes {money(owing, r.currency)}</span>{' '}
                          {can(ctx.assignments, 'pos.use', r.branch_id) ? (
                            <Link className="adm-button secondary small" href={`/admin/pos?reservation=${r.id}`}>
                              Take payment
                            </Link>
                          ) : null}
                        </>
                      ) : kind ? (
                        <DeskButton id={r.id} kind={kind} />
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">Front desk · {shortDate(today)}</span>
          <h1>Arrivals & departures</h1>
          <p>Guests due today, anyone overdue, and who is leaving. Check people in and out here.</p>
        </div>
      </div>
      <div className="adm-kpis">
        <div className="adm-kpi">
          <span>Arriving today</span>
          <strong>{upcoming.data?.length ?? 0}</strong>
        </div>
        <div className="adm-kpi">
          <span>In house</span>
          <strong>{inHouseRows.length}</strong>
        </div>
        <div className="adm-kpi">
          <span>Leaving today or overdue</span>
          <strong>{departureRows.length}</strong>
        </div>
      </div>
      <div style={{ display: 'grid', gap: 18 }}>
        {section('Arrivals', arrivalRows, 'in', 'No confirmed arrivals waiting.')}
        {section('Departures', departureRows, 'out', 'Nobody is due to leave.')}
        {section('In house', inHouseRows, null, 'Nobody is in house.')}
      </div>
    </div>
  )
}
