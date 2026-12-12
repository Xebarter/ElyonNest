import Link from 'next/link'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { money, shortDate, statusBadge } from '@/lib/admin/format'
import { CloseShift, OpenShift } from './shift-panel'
import { PosForm } from './pos-form'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Point of sale | Elyon Nest' }

type Res = {
  id: string
  branch_id: string
  reference: string
  status: string
  check_in: string
  check_out: string
  currency: string
  total: number
  due_now: number
  security_deposit: number
  guest: { full_name: string; phone: string } | null
  unit: { code: string } | null
  unit_type: { name: string } | null
}

const SELECT = 'id, branch_id, reference, status, check_in, check_out, currency, total, due_now, security_deposit, guest:guests(full_name, phone), unit:units(code), unit_type:unit_types(name)'

export default async function PosPage({ searchParams }: { searchParams: Promise<{ reservation?: string; q?: string }> }) {
  const ctx = await requirePermissionPage('pos.use')
  const sp = await searchParams
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const supabase = await createClient()

  let selected: Res | null = null
  if (sp.reservation && z.uuid().safeParse(sp.reservation).success) {
    const { data } = await supabase.from('reservations').select(SELECT).eq('id', sp.reservation).maybeSingle()
    selected = (data as unknown as Res | null) ?? null
  }

  const branchId = selected?.branch_id ?? active
  const branch = branches.find((b) => b.id === branchId)

  // Search results
  const q = (sp.q ?? '').replace(/[%,()*\\]/g, ' ').trim().slice(0, 60)
  let results: Res[] = []
  if (q && branchId) {
    const { data: guests } = await supabase
      .from('guests')
      .select('id')
      .eq('branch_id', branchId)
      .or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`)
      .limit(50)
    const ids = (guests ?? []).map((g) => g.id as string)
    const { data } = await supabase
      .from('reservations')
      .select(SELECT)
      .eq('branch_id', branchId)
      .in('status', ['hold', 'confirmed', 'checked_in', 'checked_out'])
      .or(`reference.ilike.%${q}%${ids.length ? `,guest_id.in.(${ids.join(',')})` : ''}`)
      .order('check_in', { ascending: false })
      .limit(10)
    results = (data ?? []) as unknown as Res[]
  }

  const { data: shiftRow } = branchId
    ? await supabase.from('cashier_shifts').select('id, opened_at, opening_float').eq('branch_id', branchId).eq('cashier_id', ctx.userId).eq('status', 'open').maybeSingle()
    : { data: null }
  const shift = shiftRow as { id: string; opened_at: string; opening_float: number } | null
  let expected = 0
  if (shift) {
    const { data } = await supabase.rpc('shift_cash_expected', { p_shift: shift.id })
    expected = Number(data ?? 0)
  }

  let balance = 0
  let depositHeld = 0
  if (selected) {
    const { data } = await supabase.from('reservation_balances').select('balance, deposit_held').eq('reservation_id', selected.id).maybeSingle()
    balance = Math.max(0, Number((data as { balance: number } | null)?.balance ?? selected.total))
    depositHeld = Number((data as { deposit_held: number } | null)?.deposit_held ?? 0)
  }
  const paidSoFar = selected ? Math.max(0, selected.total - balance) : 0
  const dueNow = selected && selected.status === 'hold' ? Math.max(0, selected.due_now - paidSoFar) : 0

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">Money{branch ? ` · ${branch.name}` : ''}</span>
          <h1>Point of sale</h1>
          <p>Find a reservation and record what the guest pays. Every entry is permanent, numbered and tied to your shift.</p>
        </div>
        <Link className="adm-button secondary" href="/admin/shifts">
          Shifts
        </Link>
      </div>

      {!branchId || !branch ? (
        <p className="adm-message">Choose a branch from the switcher at the top, or open a reservation and press “Take payment”.</p>
      ) : (
        <div className="adm-pos">
          <div style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
            <form method="get" className="adm-toolbar">
              <input className="adm-input" name="q" defaultValue={sp.q ?? ''} placeholder="Reference, guest name, phone or email" style={{ minWidth: 280 }} autoFocus />
              <button className="adm-button">Find</button>
            </form>

            {q && results.length === 0 ? <p className="adm-message">No reservations found for “{q}”.</p> : null}
            {results.length > 0 ? (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <tbody>
                    {results.map((r) => {
                      const badge = statusBadge(r.status)
                      return (
                        <tr key={r.id} className={selected?.id === r.id ? 'selected' : ''}>
                          <td>
                            <strong>{r.reference}</strong>
                            <div className="adm-muted">{r.guest?.full_name}</div>
                          </td>
                          <td>
                            {r.unit_type?.name} · {r.unit?.code}
                            <div className="adm-muted">
                              {shortDate(r.check_in)} → {shortDate(r.check_out)}
                            </div>
                          </td>
                          <td>
                            <span className={`adm-badge ${badge.tone}`}>{badge.label}</span>
                          </td>
                          <td className="num">
                            <Link className="adm-button secondary small" href={`/admin/pos?reservation=${r.id}`}>
                              Select
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            {selected ? (
              <div className="adm-card">
                <div className="adm-card-head">
                  <h2>{selected.reference}</h2>
                  <span className={`adm-badge ${statusBadge(selected.status).tone}`}>{statusBadge(selected.status).label}</span>
                </div>
                <p>
                  <strong>{selected.guest?.full_name}</strong> · {selected.guest?.phone}
                  <br />
                  <span className="adm-muted">
                    {selected.unit_type?.name} · Unit {selected.unit?.code} · {shortDate(selected.check_in)} → {shortDate(selected.check_out)}
                  </span>
                </p>
                <div className="adm-total">{money(balance, selected.currency)}</div>
                <p className="adm-muted">balance to collect</p>
                <Link className="adm-link" href={`/admin/reservations/${selected.id}`}>
                  Open reservation
                </Link>
              </div>
            ) : null}
          </div>

          <div style={{ display: 'grid', gap: 18, alignContent: 'start' }}>
            {shift ? (
              <div className="adm-card">
                <div className="adm-card-head">
                  <h2>Your shift</h2>
                  <span className="adm-badge ok">Open</span>
                </div>
                <p className="adm-muted">
                  Opened {new Date(shift.opened_at).toLocaleString('en-GB', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' })} with {money(shift.opening_float)}.
                </p>
                <details>
                  <summary className="adm-link">Close shift</summary>
                  <div style={{ marginTop: 12 }}>
                    <CloseShift shiftId={shift.id} expected={expected} blind={!can(ctx.assignments, 'shifts.manage', branchId)} />
                  </div>
                </details>
              </div>
            ) : (
              <OpenShift branchId={branchId} branchName={branch.name} />
            )}

            {selected && ['hold', 'confirmed', 'checked_in', 'checked_out'].includes(selected.status) && can(ctx.assignments, 'payments.record', selected.branch_id) ? (
              <PosForm
                key={selected.id}
                reservationId={selected.id}
                currency={selected.currency}
                balance={balance}
                dueNow={dueNow}
                depositRequired={selected.security_deposit}
                depositHeld={depositHeld}
                hasOpenShift={!!shift}
                canTakeDeposit={selected.status !== 'hold'}
              />
            ) : selected ? (
              <p className="adm-message">Payments cannot be recorded on a {statusBadge(selected.status).label.toLowerCase()} reservation.</p>
            ) : (
              <p className="adm-muted">Select a reservation to take a payment.</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
