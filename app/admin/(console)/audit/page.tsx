import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Audit trail | Elyon Nest' }

const PAGE = 100

function summarise(before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  if (before && after) {
    const changed = Object.keys(after).filter((k) => k !== 'updated_at' && JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    return changed.length ? `Changed: ${changed.join(', ')}` : 'No visible change'
  }
  const row = after ?? before ?? {}
  const label = (row.name ?? row.title ?? row.code ?? row.question ?? row.full_name ?? row.role ?? '') as string
  return label ? String(label) : ''
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ table?: string; page?: string }> }) {
  const ctx = await requirePermissionPage('audit.view')
  const { table, page } = await searchParams
  const pageNo = Math.max(1, Number(page) || 1)
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)

  const supabase = await createClient()
  let query = supabase
    .from('audit_log')
    .select('id, at, actor_label, actor_id, branch_id, table_name, record_id, action, before_data, after_data')
    .order('at', { ascending: false })
    .range((pageNo - 1) * PAGE, pageNo * PAGE - 1)
  if (active) query = query.eq('branch_id', active)
  if (table && /^[a-z_]+$/.test(table)) query = query.eq('table_name', table)
  const { data: rows } = await query

  const actorIds = [...new Set((rows ?? []).map((r) => r.actor_id).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (actorIds.length) {
    const { data } = await supabase.from('profiles').select('id, full_name').in('id', actorIds)
    for (const p of data ?? []) names.set(p.id as string, (p.full_name as string) || '')
  }
  const branchName = (id: string | null) => branches.find((b) => b.id === id)?.name ?? (id ? 'Branch' : 'Head office')

  const base = (extra: Record<string, string>) => {
    const params = new URLSearchParams({ ...(table ? { table } : {}), ...extra })
    return `/admin/audit?${params.toString()}`
  }

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">System</span>
          <h1>Audit trail</h1>
          <p>Every change to property, rates, staff, content and money is recorded automatically and cannot be edited.</p>
        </div>
      </div>
      <div className="adm-table-wrap">
        {!rows?.length ? (
          <p className="adm-empty">No activity recorded yet.</p>
        ) : (
          <table className="adm-table">
            <thead>
              <tr>
                <th>When (Kampala)</th>
                <th>Who</th>
                <th>Branch</th>
                <th>What</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id as number}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {new Date(r.at as string).toLocaleString('en-GB', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' })}
                  </td>
                  <td>{(r.actor_id && names.get(r.actor_id as string)) || (r.actor_label as string) || 'System'}</td>
                  <td>{branchName(r.branch_id as string | null)}</td>
                  <td>
                    <span className="adm-badge">{r.action as string}</span> {(r.table_name as string).replace(/_/g, ' ')}
                  </td>
                  <td className="adm-muted">{summarise(r.before_data as Record<string, unknown> | null, r.after_data as Record<string, unknown> | null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="adm-actions">
        {pageNo > 1 ? (
          <a className="adm-button secondary small" href={base({ page: String(pageNo - 1) })}>
            Newer
          </a>
        ) : null}
        {(rows?.length ?? 0) === PAGE ? (
          <a className="adm-button secondary small" href={base({ page: String(pageNo + 1) })}>
            Older
          </a>
        ) : null}
      </div>
    </div>
  )
}
