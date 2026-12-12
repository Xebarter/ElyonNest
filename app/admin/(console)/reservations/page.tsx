import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { SOURCE_LABEL, money, shortDate, statusBadge, STATUS_LABEL } from '@/lib/admin/format'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Reservations | Elyon Nest' }

const PAGE = 50

type Row = {
  id: string
  reference: string
  status: string
  check_in: string
  check_out: string
  source: string
  total: number
  currency: string
  branch_id: string
  guest: { full_name: string; phone: string } | null
  unit: { code: string } | null
  unit_type: { name: string } | null
}

export default async function ReservationsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string; from?: string; to?: string }> }) {
  const ctx = await requirePermissionPage('reservations.view')
  const sp = await searchParams
  const pageNo = Math.max(1, Number(sp.page) || 1)
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const supabase = await createClient()

  let query = supabase
    .from('reservations')
    .select('id, reference, status, check_in, check_out, source, total, currency, branch_id, guest:guests(full_name, phone), unit:units(code), unit_type:unit_types(name)')
    .order('check_in', { ascending: false })
    .order('created_at', { ascending: false })
    .range((pageNo - 1) * PAGE, pageNo * PAGE - 1)
  if (active) query = query.eq('branch_id', active)
  if (sp.status && STATUS_LABEL[sp.status]) query = query.eq('status', sp.status)
  if (sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from)) query = query.gte('check_in', sp.from)
  if (sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to)) query = query.lte('check_in', sp.to)

  const q = (sp.q ?? '').replace(/[%,()*\\]/g, ' ').trim().slice(0, 60)
  if (q) {
    let gq = supabase.from('guests').select('id').or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`).limit(100)
    if (active) gq = gq.eq('branch_id', active)
    const { data: guests } = await gq
    const ids = (guests ?? []).map((g) => g.id as string)
    query = query.or(`reference.ilike.%${q}%${ids.length ? `,guest_id.in.(${ids.join(',')})` : ''}`)
  }

  const { data, error } = await query
  const rows = (data ?? []) as unknown as Row[]
  const canCreate = can(ctx.assignments, 'reservations.manage', active)

  const link = (extra: Record<string, string>) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries({ status: sp.status, q: sp.q, from: sp.from, to: sp.to, ...extra })) if (v) params.set(k, v)
    return `/admin/reservations?${params}`
  }

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">Front desk</span>
          <h1>Reservations</h1>
          <p>Every booking from the website, phone, WhatsApp and the front desk. Search by reference, guest name, phone or email.</p>
        </div>
        {canCreate && active ? (
          <Link className="adm-button" href="/admin/reservations/new">
            New booking
          </Link>
        ) : null}
      </div>

      <form className="adm-toolbar" method="get">
        <input className="adm-input" name="q" defaultValue={sp.q ?? ''} placeholder="Reference, guest, phone or email" />
        <select className="adm-select" name="status" defaultValue={sp.status ?? ''}>
          <option value="">Any status</option>
          {Object.entries(STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <label className="adm-muted">
          Arriving from <input className="adm-input" type="date" name="from" defaultValue={sp.from ?? ''} />
        </label>
        <label className="adm-muted">
          to <input className="adm-input" type="date" name="to" defaultValue={sp.to ?? ''} />
        </label>
        <button className="adm-button secondary small">Filter</button>
      </form>

      {!active && branches.length > 1 ? <p className="adm-message">Showing all branches. Choose a branch at the top to focus on one.</p> : null}
      {error ? <p className="adm-message error">Could not load reservations. Make sure the latest migrations have been applied.</p> : null}

      <div className="adm-table-wrap">
        {rows.length === 0 ? (
          <p className="adm-empty">No reservations match.</p>
        ) : (
          <table className="adm-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Guest</th>
                <th>Stay</th>
                <th>Unit</th>
                <th>Source</th>
                <th>Status</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const badge = statusBadge(r.status)
                return (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/admin/reservations/${r.id}`}>
                        <strong>{r.reference}</strong>
                      </Link>
                      {!active ? <div className="adm-muted">{branches.find((b) => b.id === r.branch_id)?.name}</div> : null}
                    </td>
                    <td>
                      {r.guest?.full_name}
                      <div className="adm-muted">{r.guest?.phone}</div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {shortDate(r.check_in)} → {shortDate(r.check_out)}
                    </td>
                    <td>
                      {r.unit?.code} <span className="adm-muted">{r.unit_type?.name}</span>
                    </td>
                    <td>{SOURCE_LABEL[r.source] ?? r.source}</td>
                    <td>
                      <span className={`adm-badge ${badge.tone}`}>{badge.label}</span>
                    </td>
                    <td className="num">{money(r.total, r.currency)}</td>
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
