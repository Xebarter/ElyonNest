import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { kampalaDateTime, money } from '@/lib/admin/format'
import { CloseShift } from '../pos/shift-panel'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Cashier shifts | Elyon Nest' }

type Shift = {
  id: string
  branch_id: string
  cashier_id: string
  status: 'open' | 'closed'
  opened_at: string
  closed_at: string | null
  opening_float: number
  expected_cash: number | null
  counted_cash: number | null
  variance: number | null
  note: string
}

export default async function ShiftsPage() {
  const ctx = await requirePermissionPage('pos.use')
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const supabase = await createClient()

  let query = supabase
    .from('cashier_shifts')
    .select('id, branch_id, cashier_id, status, opened_at, closed_at, opening_float, expected_cash, counted_cash, variance, note')
    .order('opened_at', { ascending: false })
    .limit(100)
  if (active) query = query.eq('branch_id', active)
  const { data } = await query
  const shifts = (data ?? []) as Shift[]

  const names = new Map<string, string>()
  const ids = [...new Set(shifts.map((s) => s.cashier_id))]
  if (ids.length) {
    const { data: profiles } = await supabase.from('profiles').select('id, full_name').in('id', ids)
    for (const p of profiles ?? []) names.set(p.id as string, (p.full_name as string) || '')
  }

  const expectedFor = new Map<string, number>()
  await Promise.all(
    shifts
      .filter((s) => s.status === 'open')
      .map(async (s) => {
        const { data: v } = await supabase.rpc('shift_cash_expected', { p_shift: s.id })
        expectedFor.set(s.id, Number(v ?? 0))
      }),
  )

  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? ''
  const open = shifts.filter((s) => s.status === 'open')

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">Money</span>
          <h1>Cashier shifts</h1>
          <p>Each cashier counts the drawer at the start and end of a shift. The difference between expected and counted cash is recorded and cannot be edited.</p>
        </div>
        <Link className="adm-button" href="/admin/pos">
          Point of sale
        </Link>
      </div>

      {open.length > 0 ? (
        <div className="adm-card" style={{ marginBottom: 18 }}>
          <div className="adm-card-head">
            <h2>Open now</h2>
          </div>
          <div style={{ display: 'grid', gap: 14 }}>
            {open.map((s) => {
              const mine = s.cashier_id === ctx.userId
              const manager = can(ctx.assignments, 'shifts.manage', s.branch_id)
              return (
                <details key={s.id} className="adm-card" style={{ padding: 14 }}>
                  <summary>
                    <strong>{names.get(s.cashier_id) || 'Cashier'}</strong> · {branchName(s.branch_id)} · since {kampalaDateTime(s.opened_at)}
                    {mine ? ' (you)' : ''}
                  </summary>
                  {mine || manager ? (
                    <div style={{ marginTop: 12 }}>
                      <CloseShift shiftId={s.id} expected={expectedFor.get(s.id) ?? 0} blind={!manager} />
                    </div>
                  ) : null}
                </details>
              )
            })}
          </div>
        </div>
      ) : null}

      <div className="adm-table-wrap">
        {shifts.length === 0 ? (
          <p className="adm-empty">No shifts yet.</p>
        ) : (
          <table className="adm-table">
            <thead>
              <tr>
                <th>Cashier</th>
                <th>Branch</th>
                <th>Opened</th>
                <th>Closed</th>
                <th className="num">Opening</th>
                <th className="num">Expected</th>
                <th className="num">Counted</th>
                <th className="num">Variance</th>
              </tr>
            </thead>
            <tbody>
              {shifts.map((s) => (
                <tr key={s.id}>
                  <td>{names.get(s.cashier_id) || 'Cashier'}</td>
                  <td>{branchName(s.branch_id)}</td>
                  <td>{kampalaDateTime(s.opened_at)}</td>
                  <td>{s.closed_at ? kampalaDateTime(s.closed_at) : <span className="adm-badge ok">Open</span>}</td>
                  <td className="num">{money(s.opening_float)}</td>
                  <td className="num">{s.expected_cash === null ? '—' : money(s.expected_cash)}</td>
                  <td className="num">{s.counted_cash === null ? '—' : money(s.counted_cash)}</td>
                  <td className="num">
                    {s.variance === null ? (
                      '—'
                    ) : (
                      <span className={`adm-badge ${s.variance === 0 ? 'ok' : 'bad'}`}>
                        {s.variance === 0 ? 'Balanced' : `${s.variance > 0 ? '+' : '−'}${money(Math.abs(s.variance))}`}
                      </span>
                    )}
                    {s.note ? <div className="adm-muted">{s.note}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
