import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { can } from '@/lib/auth/permissions'
import type { StaffContext } from '@/lib/auth/session'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { addDays, todayKampala } from '@/lib/booking/params'
import { getDaily, summarise } from '@/lib/reports/daily'
import { money } from '@/lib/admin/format'

export async function Dashboard({ ctx, denied }: { ctx: StaffContext; denied: boolean }) {
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const scopeBranch = active ?? undefined
  const showReports = can(ctx.assignments, 'reports.view', scopeBranch)
  const showFront = can(ctx.assignments, 'reservations.view', scopeBranch)
  const showMoney = can(ctx.assignments, 'payments.view', scopeBranch)
  const today = todayKampala()
  const supabase = await createClient()
  const label = active ? branches.find((b) => b.id === active)?.name : 'All branches'

  const count = async (build: (q: ReturnType<typeof base>) => unknown) => {
    const { count: n } = (await build(base())) as { count: number | null }
    return n ?? 0
  }
  function base() {
    let q = supabase.from('reservations').select('id', { count: 'exact', head: true })
    if (active) q = q.eq('branch_id', active)
    return q
  }

  const [arrivals, inHouse, departures, holds] = showFront
    ? await Promise.all([
        count((q) => q.eq('status', 'confirmed').eq('check_in', today)),
        count((q) => q.eq('status', 'checked_in')),
        count((q) => q.in('status', ['checked_in', 'confirmed']).eq('check_out', today)),
        count((q) => q.eq('status', 'hold').gt('hold_expires_at', new Date().toISOString())),
      ])
    : [0, 0, 0, 0]

  const todayRows = showReports ? await getDaily(supabase, active, today, today) : null
  const weekRows = showReports ? await getDaily(supabase, active, addDays(today, -6), today) : null
  const monthRows = showReports ? await getDaily(supabase, active, addDays(today, -29), today) : null
  const t = todayRows ? summarise(todayRows) : null
  const w = weekRows ? summarise(weekRows) : null
  const m = monthRows ? summarise(monthRows) : null

  let flagged = 0
  if (showMoney) {
    let fq = supabase.from('payments').select('id', { count: 'exact', head: true }).neq('flag', '')
    if (active) fq = fq.eq('branch_id', active)
    flagged = (await fq).count ?? 0
  }

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">Overview · {label}</span>
          <h1>Welcome, {ctx.fullName.split(' ')[0]}.</h1>
          <p>Here is where the property stands today.</p>
        </div>
      </div>
      {denied ? <p className="adm-message error">You do not have access to that page.</p> : null}
      {!active && branches.length > 1 && showReports ? <p className="adm-message">Showing every branch together. Choose a branch at the top to focus on one.</p> : null}

      {showFront ? (
        <div className="adm-kpis">
          <Link className="adm-kpi" href="/admin/front-desk">
            <span>Arriving today</span>
            <strong>{arrivals}</strong>
            <small>Confirmed arrivals</small>
          </Link>
          <Link className="adm-kpi" href="/admin/front-desk">
            <span>In house</span>
            <strong>{inHouse}</strong>
            <small>Guests staying now</small>
          </Link>
          <Link className="adm-kpi" href="/admin/front-desk">
            <span>Leaving today</span>
            <strong>{departures}</strong>
            <small>Check-outs due</small>
          </Link>
          <Link className="adm-kpi" href="/admin/reservations?status=hold">
            <span>Awaiting payment</span>
            <strong>{holds}</strong>
            <small>Active holds</small>
          </Link>
          {showMoney ? (
            <Link className="adm-kpi" href="/admin/payments?view=flagged">
              <span>Payments needing attention</span>
              <strong style={flagged ? { color: '#B42318' } : undefined}>{flagged}</strong>
              <small>{flagged ? 'Review now' : 'All clear'}</small>
            </Link>
          ) : null}
        </div>
      ) : null}

      {t && w && m ? (
        <>
          <div className="adm-kpis">
            <div className="adm-kpi">
              <span>Occupancy today</span>
              <strong>{Math.round(t.occupancy * 100)}%</strong>
              <small>
                {t.soldNights} of {t.availableNights} units
              </small>
            </div>
            <div className="adm-kpi">
              <span>Room revenue · 7 days</span>
              <strong>{money(w.roomRevenue)}</strong>
              <small>
                ADR {money(w.adr)} · RevPAR {money(w.revpar)}
              </small>
            </div>
            <div className="adm-kpi">
              <span>Collected · 7 days</span>
              <strong>{money(w.netCollected)}</strong>
              <small>Net of refunds</small>
            </div>
            <div className="adm-kpi">
              <span>Occupancy · 30 days</span>
              <strong>{Math.round(m.occupancy * 100)}%</strong>
              <small>{money(m.roomRevenue)} room revenue</small>
            </div>
          </div>
          <Link className="adm-link" href="/admin/reports">
            Full reports and export
          </Link>
        </>
      ) : null}

      {!showFront && !showReports ? <p className="adm-muted">Use the menu to open the areas you work in.</p> : null}
    </div>
  )
}
