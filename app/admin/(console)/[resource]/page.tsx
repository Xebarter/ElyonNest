import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { RESOURCE_MAP } from '@/lib/admin/resources'
import { allowedBranchIds, getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { ResourceManager, type RefOptions } from '../resource-manager'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ resource: string }> }) {
  const { resource } = await params
  const def = RESOURCE_MAP.get(resource)
  return { title: def ? `${def.title} | Elyon Nest` : 'Console | Elyon Nest' }
}

export default async function ResourcePage({ params }: { params: Promise<{ resource: string }> }) {
  const { resource: key } = await params
  const resource = RESOURCE_MAP.get(key)
  if (!resource) notFound()

  const ctx = await requirePermissionPage(resource.permission)
  const branches = await listAccessibleBranches()
  const activeBranch = await getActiveBranchId(ctx, branches)
  const writable = new Set(allowedBranchIds(ctx, resource.permission, branches))
  const headOffice = ctx.assignments.some((a) => a.active && a.branch_id === null)

  const supabase = await createClient()
  let query = supabase.from(resource.table).select('*').limit(1000)
  for (const o of resource.order) query = query.order(o.column, { ascending: o.ascending ?? true })
  if (activeBranch) {
    if (resource.branch === 'required') query = query.eq('branch_id', activeBranch)
    else if (resource.branch === 'optional') query = query.or(`branch_id.eq.${activeBranch},branch_id.is.null`)
    else if (resource.branch === 'self') query = query.eq('id', activeBranch)
  }
  const { data: rows, error } = await query

  // Choices for reference fields (e.g. which apartment type a unit belongs to).
  const refs: RefOptions = {}
  const wanted = new Map<string, { label: string; branchScoped: boolean }>()
  for (const f of resource.fields) {
    if (f.type === 'ref' && f.ref) {
      const prev = wanted.get(f.ref.table)
      wanted.set(f.ref.table, { label: f.ref.label, branchScoped: !!f.ref.branchScoped || !!prev?.branchScoped })
    }
  }
  await Promise.all(
    [...wanted.entries()].map(async ([table, info]) => {
      const columns = info.branchScoped ? `id, ${info.label}, branch_id` : `id, ${info.label}`
      const { data } = await supabase.from(table).select(columns).order(info.label).limit(1000)
      refs[table] = ((data ?? []) as unknown as Record<string, string | null>[]).map((r) => ({
        value: r.id as string,
        label: String(r[info.label] ?? ''),
        branch_id: info.branchScoped ? (r.branch_id ?? null) : null,
      }))
    }),
  )

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">{resource.title}</span>
          <h1>{resource.title}</h1>
          <p>{resource.intro}</p>
        </div>
      </div>
      {error ? <p className="adm-message error">Could not load this list. If you just set up the database, make sure the latest migrations have been applied.</p> : null}
      <ResourceManager
        resource={resource}
        rows={(rows ?? []) as unknown as Record<string, unknown>[]}
        refs={refs}
        branches={branches.map((b) => ({ id: b.id, name: b.name, writable: writable.has(b.id) }))}
        activeBranch={activeBranch}
        headOffice={headOffice}
      />
    </div>
  )
}
