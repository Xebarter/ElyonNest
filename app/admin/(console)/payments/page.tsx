import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { KIND_LABEL, METHOD_LABEL, kampalaDateTime, money } from '@/lib/admin/format'
import { RefundForm } from './refund-form'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Payments & refunds | Elyon Nest' }

const PAGE = 50

type Pay = {
  id: string
  branch_id: string
  reservation_id: string
  kind: string
  method: string
  status: string
  amount: number
  currency: string
  external_reference: string
  provider_reference: string
  refund_of: string | null
  reason: string
  flag: string
  created_at: string
  reservation: { reference: string; guest: { full_name: string } | null } | null
  receipt: { number: string } | { number: string }[] | null
}

const FLAG_HELP: Record<string, string> = {
  paid_but_dates_unavailable: 'Paid online after the dates were re-sold. Refund the guest or find another apartment.',
  amount_or_state_mismatch: 'The provider reported an amount or state that did not match. Check Paytota before acting.',
  overpaid: 'More was received than the booking total. Refund the difference.',
}

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ view?: string; method?: string; status?: string; page?: string; q?: string }> }) {
  const ctx = await requirePermissionPage('payments.view')
  const sp = await searchParams
  const pageNo = Math.max(1, Number(sp.page) || 1)
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const supabase = await createClient()

  let query = supabase
    .from('payments')
    .select('id, branch_id, reservation_id, kind, method, status, amount, currency, external_reference, provider_reference, refund_of, reason, flag, created_at, reservation:reservations(reference, guest:guests(full_name)), receipt:receipts(number)')
    .order('created_at', { ascending: false })
    .range((pageNo - 1) * PAGE, pageNo * PAGE - 1)
  if (active) query = query.eq('branch_id', active)
  if (sp.view === 'flagged') query = query.neq('flag', '')
  if (sp.method && METHOD_LABEL[sp.method]) query = query.eq('method', sp.method)
  if (sp.status && ['pending', 'succeeded', 'failed', 'cancelled'].includes(sp.status)) query = query.eq('status', sp.status)
  const q = (sp.q ?? '').replace(/[%,()*\\]/g, ' ').trim().slice(0, 60)
  if (q) query = query.or(`external_reference.ilike.%${q}%,provider_reference.ilike.%${q}%`)
  const { data, error } = await query
  const rows = (data ?? []) as unknown as Pay[]

  // How much of each payment has already been refunded.
  const ids = rows.filter((r) => ['payment', 'deposit'].includes(r.kind)).map((r) => r.id)
  const refunded = new Map<string, number>()
  if (ids.length) {
    const { data: refunds } = await supabase.from('payments').select('refund_of, amount').in('refund_of', ids).in('status', ['pending', 'succeeded'])
    for (const r of refunds ?? []) refunded.set(r.refund_of as string, (refunded.get(r.refund_of as string) ?? 0) + Number(r.amount))
  }

  const { count: flaggedCount } = await (active ? supabase.from('payments').select('id', { count: 'exact', head: true }).neq('flag', '').eq('branch_id', active) : supabase.from('payments').select('id', { count: 'exact', head: true }).neq('flag', ''))

  const link = (extra: Record<string, string>) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries({ view: sp.view, method: sp.method, status: sp.status, q: sp.q, ...extra })) if (v) params.set(k, v)
    return `/admin/payments?${params}`
  }

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">Money</span>
          <h1>Payments & refunds</h1>
          <p>The permanent record of money in and out. Entries are never edited or deleted: mistakes are corrected with a refund.</p>
        </div>
        <div className="adm-actions" style={{ marginTop: 0 }}>
          <Link className={`adm-button ${sp.view === 'flagged' ? '' : 'secondary'}`} href={sp.view === 'flagged' ? '/admin/payments' : '/admin/payments?view=flagged'}>
            Needs attention{flaggedCount ? ` (${flaggedCount})` : ''}
          </Link>
        </div>
      </div>

      <form method="get" className="adm-toolbar">
        {sp.view ? <input type="hidden" name="view" value={sp.view} /> : null}
        <input className="adm-input" name="q" defaultValue={sp.q ?? ''} placeholder="Transaction reference" />
        <select className="adm-select" name="method" defaultValue={sp.method ?? ''}>
          <option value="">Any method</option>
          {Object.entries(METHOD_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select className="adm-select" name="status" defaultValue={sp.status ?? ''}>
          <option value="">Any status</option>
          <option value="succeeded">Succeeded</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <button className="adm-button secondary small">Filter</button>
      </form>

      {error ? <p className="adm-message error">Could not load payments. Make sure the latest migrations have been applied.</p> : null}

      <div className="adm-table-wrap">
        {rows.length === 0 ? (
          <p className="adm-empty">{sp.view === 'flagged' ? 'Nothing needs attention.' : 'No payments yet.'}</p>
        ) : (
          <table className="adm-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Reservation</th>
                <th>Type</th>
                <th>Method</th>
                <th>Status</th>
                <th className="num">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const receipt = Array.isArray(p.receipt) ? p.receipt[0] : p.receipt
                const out = p.kind === 'refund' || p.kind === 'deposit_return'
                const remaining = Number(p.amount) - (refunded.get(p.id) ?? 0)
                const canRefund = p.status === 'succeeded' && ['payment', 'deposit'].includes(p.kind) && remaining > 0 && can(ctx.assignments, 'payments.refund', p.branch_id)
                return (
                  <tr key={p.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{kampalaDateTime(p.created_at)}</td>
                    <td>
                      <Link href={`/admin/reservations/${p.reservation_id}`}>
                        <strong>{p.reservation?.reference}</strong>
                      </Link>
                      <div className="adm-muted">{p.reservation?.guest?.full_name}</div>
                      {!active ? <div className="adm-muted">{branches.find((b) => b.id === p.branch_id)?.name}</div> : null}
                    </td>
                    <td>
                      {KIND_LABEL[p.kind] ?? p.kind}
                      {p.reason ? <div className="adm-muted">{p.reason}</div> : null}
                    </td>
                    <td>
                      {METHOD_LABEL[p.method] ?? p.method}
                      <div className="adm-muted">
                        {p.external_reference || p.provider_reference}
                        {receipt?.number ? ` · ${receipt.number}` : ''}
                      </div>
                    </td>
                    <td>
                      <span className={`adm-badge ${p.status === 'succeeded' ? 'ok' : p.status === 'pending' ? 'warn' : 'bad'}`}>{p.status}</span>
                      {p.flag ? (
                        <div style={{ marginTop: 4 }}>
                          <span className="adm-badge bad">{p.flag.replace(/_/g, ' ')}</span>
                          <div className="adm-muted" style={{ maxWidth: 240 }}>
                            {FLAG_HELP[p.flag] ?? ''}
                          </div>
                        </div>
                      ) : null}
                    </td>
                    <td className="num">
                      {out ? '−' : ''}
                      {money(p.amount, p.currency)}
                    </td>
                    <td>
                      {p.status === 'succeeded' ? (
                        <a className="adm-link" href={`/admin/receipts/payment/${p.id}`} target="_blank" rel="noreferrer">
                          Receipt
                        </a>
                      ) : null}
                      {canRefund ? <RefundForm paymentId={p.id} max={remaining} currency={p.currency} /> : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="adm-actions">
        {pageNo > 1 ? (
          <Link className="adm-button secondary small" href={link({ page: String(pageNo - 1) })}>
            Newer
          </Link>
        ) : null}
        {rows.length === PAGE ? (
          <Link className="adm-button secondary small" href={link({ page: String(pageNo + 1) })}>
            Older
          </Link>
        ) : null}
      </div>
    </div>
  )
}
