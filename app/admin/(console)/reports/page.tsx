import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { addDays, nightsBetween, todayKampala } from '@/lib/booking/params'
import { METHOD_LABEL, SOURCE_LABEL, STATUS_LABEL, money } from '@/lib/admin/format'
import { getDaily, summarise } from '@/lib/reports/daily'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Reports | Elyon Nest' }

const DATE = /^\d{4}-\d{2}-\d{2}$/

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await requirePermissionPage('reports.view')
  const sp = await searchParams
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const today = todayKampala()
  let from = sp.from && DATE.test(sp.from) ? sp.from : addDays(today, -29)
  let to = sp.to && DATE.test(sp.to) ? sp.to : today
  if (to < from) [from, to] = [to, from]
  if (nightsBetween(from, to) > 365) from = addDays(to, -365)

  const supabase = await createClient()
  const rows = await getDaily(supabase, active, from, to)
  const s = rows ? summarise(rows) : null
  const label = active ? branches.find((b) => b.id === active)?.name : 'All branches'

  // Mix breakdowns for stays that start in the period.
  let rq = supabase.from('reservations').select('status, source, total, currency').gte('check_in', from).lte('check_in', to).limit(5000)
  if (active) rq = rq.eq('branch_id', active)
  const { data: res } = await rq
  const bySource = new Map<string, { n: number; total: number }>()
  const byStatus = new Map<string, number>()
  for (const r of (res ?? []) as { status: string; source: string; total: number }[]) {
    byStatus.set(r.status, (byStatus.get(r.status) ?? 0) + 1)
    if (['confirmed', 'checked_in', 'checked_out'].includes(r.status)) {
      const cur = bySource.get(r.source) ?? { n: 0, total: 0 }
      bySource.set(r.source, { n: cur.n + 1, total: cur.total + Number(r.total) })
    }
  }

  let pq = supabase
    .from('payments')
    .select('method, kind, amount')
    .eq('status', 'succeeded')
    .in('kind', ['payment', 'refund'])
    .gte('completed_at', `${from}T00:00:00+03:00`)
    .lt('completed_at', `${addDays(to, 1)}T00:00:00+03:00`)
    .limit(10000)
  if (active) pq = pq.eq('branch_id', active)
  const { data: pays } = await pq
  const byMethod = new Map<string, number>()
  for (const p of (pays ?? []) as { method: string; kind: string; amount: number }[]) {
    byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + (p.kind === 'refund' ? -Number(p.amount) : Number(p.amount)))
  }

  const exportBase = new URLSearchParams({ from, to, ...(active ? { branch: active } : {}) })

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">Money · {label}</span>
          <h1>Reports</h1>
          <p>Occupancy and revenue are measured per night stayed. Collections are measured on the day the money was received (Kampala time).</p>
        </div>
      </div>

      <form method="get" className="adm-toolbar">
        <label className="adm-muted">
          From <input className="adm-input" type="date" name="from" defaultValue={from} />
        </label>
        <label className="adm-muted">
          To <input className="adm-input" type="date" name="to" defaultValue={to} />
        </label>
        <button className="adm-button secondary small">Update</button>
        <Link className="adm-button secondary small" href={`/admin/reports?from=${addDays(today, -6)}&to=${today}`}>
          7 days
        </Link>
        <Link className="adm-button secondary small" href={`/admin/reports?from=${addDays(today, -29)}&to=${today}`}>
          30 days
        </Link>
        <Link className="adm-button secondary small" href={`/admin/reports?from=${today.slice(0, 8)}01&to=${today}`}>
          This month
        </Link>
      </form>

      {!s || !rows ? (
        <p className="adm-message error">Could not load the report. Make sure the latest migrations have been applied.</p>
      ) : (
        <>
          <div className="adm-kpis">
            <div className="adm-kpi">
              <span>Occupancy</span>
              <strong>{Math.round(s.occupancy * 100)}%</strong>
              <small>
                {s.soldNights} of {s.availableNights} nights
              </small>
            </div>
            <div className="adm-kpi">
              <span>Room revenue</span>
              <strong>{money(s.roomRevenue)}</strong>
              <small>After discounts, before tax</small>
            </div>
            <div className="adm-kpi">
              <span>ADR</span>
              <strong>{money(s.adr)}</strong>
              <small>Average daily rate</small>
            </div>
            <div className="adm-kpi">
              <span>RevPAR</span>
              <strong>{money(s.revpar)}</strong>
              <small>Revenue per available night</small>
            </div>
            <div className="adm-kpi">
              <span>Collected</span>
              <strong>{money(s.netCollected)}</strong>
              <small>
                {money(s.collected)} in, {money(s.refunded)} refunded
              </small>
            </div>
          </div>

          <div className="adm-actions" style={{ marginBottom: 18, marginTop: 0 }}>
            <a className="adm-button secondary small" href={`/admin/reports/export?kind=daily&${exportBase}`}>
              Export daily figures (CSV)
            </a>
            <a className="adm-button secondary small" href={`/admin/reports/export?kind=reservations&${exportBase}`}>
              Export reservations (CSV)
            </a>
            <a className="adm-button secondary small" href={`/admin/reports/export?kind=payments&${exportBase}`}>
              Export payments (CSV)
            </a>
          </div>

          <div className="adm-grid-3" style={{ alignItems: 'start' }}>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2>Bookings by source</h2>
              </div>
              {bySource.size === 0 ? (
                <p className="adm-muted">No stays in this period.</p>
              ) : (
                <table className="adm-table">
                  <tbody>
                    {[...bySource.entries()].map(([k, v]) => (
                      <tr key={k}>
                        <td>{SOURCE_LABEL[k] ?? k}</td>
                        <td className="num">{v.n}</td>
                        <td className="num">{money(v.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2>Booking outcomes</h2>
              </div>
              {byStatus.size === 0 ? (
                <p className="adm-muted">No bookings starting in this period.</p>
              ) : (
                <table className="adm-table">
                  <tbody>
                    {[...byStatus.entries()].map(([k, v]) => (
                      <tr key={k}>
                        <td>{STATUS_LABEL[k] ?? k}</td>
                        <td className="num">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="adm-card">
              <div className="adm-card-head">
                <h2>Collected by method</h2>
              </div>
              {byMethod.size === 0 ? (
                <p className="adm-muted">No payments in this period.</p>
              ) : (
                <table className="adm-table">
                  <tbody>
                    {[...byMethod.entries()].map(([k, v]) => (
                      <tr key={k}>
                        <td>{METHOD_LABEL[k] ?? k}</td>
                        <td className="num">{money(v)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="adm-table-wrap" style={{ marginTop: 18 }}>
            <table className="adm-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Sold</th>
                  <th className="num">Available</th>
                  <th className="num">Occupancy</th>
                  <th className="num">Room revenue</th>
                  <th className="num">Collected</th>
                  <th className="num">Refunded</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.day}>
                    <td>{r.day}</td>
                    <td className="num">{r.sold}</td>
                    <td className="num">{r.available}</td>
                    <td className="num">{r.available ? Math.round((r.sold / r.available) * 100) : 0}%</td>
                    <td className="num">{money(r.room_revenue)}</td>
                    <td className="num">{money(r.collected)}</td>
                    <td className="num">{money(r.refunded)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
