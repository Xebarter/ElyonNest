import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { todayKampala } from '@/lib/booking/params'
import { KIND_LABEL, METHOD_LABEL, SOURCE_LABEL, kampalaDateTime, money, shortDate, statusBadge } from '@/lib/admin/format'
import { ReservationActions } from './reservation-actions'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Reservation | Elyon Nest' }

type Res = {
  id: string
  branch_id: string
  reference: string
  status: string
  check_in: string
  check_out: string
  nights: number
  adults: number
  children: number
  source: string
  special_requests: string
  internal_notes: string
  hold_expires_at: string | null
  currency: string
  total: number
  due_now: number
  security_deposit: number
  promo_code: string
  unit_type_id: string
  unit_id: string
  cancel_reason: string
  created_at: string
  confirmed_at: string | null
  guest: { id: string; full_name: string; email: string; phone: string; nationality: string } | null
  unit: { code: string } | null
  unit_type: { name: string } | null
  branch: { name: string } | null
  corporate: { name: string } | null
}

export default async function ReservationDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const ctx = await requirePermissionPage('reservations.view')
  const supabase = await createClient()

  const { data } = await supabase
    .from('reservations')
    .select(
      '*, guest:guests(id, full_name, email, phone, nationality), unit:units(code), unit_type:unit_types(name), branch:branches(name), corporate:corporate_accounts(name)',
    )
    .eq('id', id)
    .maybeSingle()
  if (!data) notFound()
  const r = data as unknown as Res

  const canManage = can(ctx.assignments, 'reservations.manage', r.branch_id)
  const canCheck = can(ctx.assignments, 'checkin.manage', r.branch_id)
  const canPay = can(ctx.assignments, 'payments.record', r.branch_id) && can(ctx.assignments, 'pos.use', r.branch_id)
  const canSeePayments = can(ctx.assignments, 'payments.view', r.branch_id)

  const [{ data: lines }, { data: payments }, { data: charges }, { data: balance }, { data: unitRows }] = await Promise.all([
    supabase.from('reservation_lines').select('id, position, kind, description, amount').eq('reservation_id', id).order('position'),
    canSeePayments
      ? supabase
          .from('payments')
          .select('id, kind, method, status, amount, external_reference, provider_reference, flag, created_at, receipt:receipts(number)')
          .eq('reservation_id', id)
          .order('created_at')
      : Promise.resolve({ data: [] }),
    supabase.from('folio_charges').select('id, description, amount, created_at').eq('reservation_id', id).order('created_at'),
    supabase.from('reservation_balances').select('paid, refunded, charges, balance, deposit_held').eq('reservation_id', id).maybeSingle(),
    supabase.from('units').select('id, code').eq('unit_type_id', r.unit_type_id).eq('active', true).eq('out_of_service', false).order('sort_order').order('code'),
  ])

  const bal = (balance ?? { paid: 0, refunded: 0, charges: 0, balance: r.total, deposit_held: 0 }) as {
    paid: number
    refunded: number
    charges: number
    balance: number
    deposit_held: number
  }

  const units = await Promise.all(
    ((unitRows ?? []) as { id: string; code: string }[]).map(async (u) => {
      if (u.id === r.unit_id) return { id: u.id, code: u.code, free: true, current: true }
      const { data: free } = await supabase.rpc('unit_is_free', { p_unit: u.id, p_in: r.check_in, p_out: r.check_out, p_ignore: id })
      return { id: u.id, code: u.code, free: free === true, current: false }
    }),
  )

  const badge = statusBadge(r.status)
  const fmt = (n: number) => money(n, r.currency)

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">
            <Link href="/admin/reservations">Reservations</Link> · {r.branch?.name}
          </span>
          <h1>{r.reference}</h1>
          <p>
            <span className={`adm-badge ${badge.tone}`}>{badge.label}</span> {r.unit_type?.name} · Unit {r.unit?.code} · {shortDate(r.check_in)} to {shortDate(r.check_out)} ({r.nights} night
            {r.nights === 1 ? '' : 's'})
          </p>
        </div>
        <div className="adm-actions" style={{ marginTop: 0 }}>
          {canPay && ['hold', 'confirmed', 'checked_in', 'checked_out'].includes(r.status) ? (
            <Link className="adm-button" href={`/admin/pos?reservation=${r.id}`}>
              Take payment
            </Link>
          ) : null}
          {(bal.paid > 0 || bal.refunded > 0) && canSeePayments ? (
            <a className="adm-button secondary" href={`/admin/receipts/reservation/${r.id}`} target="_blank" rel="noreferrer">
              Receipt (PDF)
            </a>
          ) : null}
        </div>
      </div>

      <div className="adm-kpis">
        <div className="adm-kpi">
          <span>Total</span>
          <strong>{fmt(r.total + bal.charges)}</strong>
          <small>{bal.charges > 0 ? `Includes ${fmt(bal.charges)} folio charges` : 'Stay total'}</small>
        </div>
        <div className="adm-kpi">
          <span>Received</span>
          <strong>{fmt(bal.paid - bal.refunded)}</strong>
          <small>{bal.refunded > 0 ? `After ${fmt(bal.refunded)} refunded` : 'Net of refunds'}</small>
        </div>
        <div className="adm-kpi">
          <span>Balance</span>
          <strong>{fmt(Math.max(0, bal.balance))}</strong>
          <small>{r.status === 'hold' ? `Due now to confirm: ${fmt(r.due_now)}` : 'Still to collect'}</small>
        </div>
        <div className="adm-kpi">
          <span>Deposit held</span>
          <strong>{fmt(bal.deposit_held)}</strong>
          <small>{r.security_deposit > 0 ? `Required: ${fmt(r.security_deposit)}` : 'No deposit required'}</small>
        </div>
      </div>

      <div className="adm-split">
        <div style={{ display: 'grid', gap: 18 }}>
          <div className="adm-card">
            <div className="adm-card-head">
              <h2>Guest</h2>
            </div>
            <p>
              <strong>{r.guest?.full_name}</strong>
              <br />
              {r.guest?.email || 'No email'} · {r.guest?.phone || 'No phone'}
              {r.guest?.nationality ? ` · ${r.guest.nationality}` : ''}
            </p>
            <p className="adm-muted">
              {r.adults} adult{r.adults === 1 ? '' : 's'}
              {r.children ? `, ${r.children} child${r.children === 1 ? '' : 'ren'}` : ''} · Source: {SOURCE_LABEL[r.source] ?? r.source}
              {r.corporate ? ` · Corporate: ${r.corporate.name}` : ''}
              {r.promo_code ? ` · Promo: ${r.promo_code}` : ''}
            </p>
            {r.special_requests ? <p>Requests: {r.special_requests}</p> : null}
            {r.status === 'hold' && r.hold_expires_at ? <p className="adm-message">Held until {kampalaDateTime(r.hold_expires_at)} (Kampala time).</p> : null}
            {r.cancel_reason ? <p className="adm-message error">Cancelled: {r.cancel_reason}</p> : null}
          </div>

          <div className="adm-card">
            <div className="adm-card-head">
              <h2>Price</h2>
            </div>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <tbody>
                  <tr>
                    <td>
                      {r.nights} night{r.nights === 1 ? '' : 's'}
                    </td>
                    <td className="num">{fmt((lines ?? []).filter((l) => l.kind === 'room').reduce((s, l) => s + Number(l.amount), 0))}</td>
                  </tr>
                  {(lines ?? [])
                    .filter((l) => l.kind !== 'room')
                    .map((l) => (
                      <tr key={l.id as string}>
                        <td>{l.description as string}</td>
                        <td className="num">{fmt(Number(l.amount))}</td>
                      </tr>
                    ))}
                  {(charges ?? []).map((c) => (
                    <tr key={c.id as string}>
                      <td>
                        Folio: {c.description as string} <span className="adm-muted">({kampalaDateTime(c.created_at as string)})</span>
                      </td>
                      <td className="num">{fmt(Number(c.amount))}</td>
                    </tr>
                  ))}
                  <tr>
                    <td>
                      <strong>Total</strong>
                    </td>
                    <td className="num">
                      <strong>{fmt(r.total + bal.charges)}</strong>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {canSeePayments ? (
            <div className="adm-card">
              <div className="adm-card-head">
                <h2>Payments</h2>
              </div>
              {!payments?.length ? (
                <p className="adm-muted">No payments recorded.</p>
              ) : (
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Type</th>
                        <th>Method</th>
                        <th>Reference</th>
                        <th>Status</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((p) => {
                        const receipt = Array.isArray(p.receipt) ? p.receipt[0] : p.receipt
                        const out = p.kind === 'refund' || p.kind === 'deposit_return'
                        return (
                          <tr key={p.id as string}>
                            <td>{kampalaDateTime(p.created_at as string)}</td>
                            <td>{KIND_LABEL[p.kind as string] ?? p.kind}</td>
                            <td>{METHOD_LABEL[p.method as string] ?? p.method}</td>
                            <td className="adm-muted">
                              {(p.external_reference as string) || (p.provider_reference as string) || ''}
                              {receipt?.number ? ` · ${receipt.number}` : ''}
                              {p.flag ? <span className="adm-badge bad">{String(p.flag).replace(/_/g, ' ')}</span> : null}
                            </td>
                            <td>
                              <span className={`adm-badge ${p.status === 'succeeded' ? 'ok' : p.status === 'pending' ? 'warn' : 'bad'}`}>{p.status as string}</span>
                            </td>
                            <td className="num">
                              {out ? '−' : ''}
                              {fmt(Number(p.amount))}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </div>

        <ReservationActions
          id={r.id}
          status={r.status}
          canManage={canManage}
          canCheck={canCheck}
          arrivalReached={r.check_in <= todayKampala()}
          units={units}
          notes={r.internal_notes}
        />
      </div>
    </div>
  )
}
