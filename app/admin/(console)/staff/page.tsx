import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { requirePermissionPage } from '@/lib/auth/session'
import { listAccessibleBranches } from '@/lib/admin/branch-scope'
import { StaffManager, type StaffRow } from './staff-manager'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Staff & roles | Elyon Nest' }

export default async function StaffPage() {
  const ctx = await requirePermissionPage('staff.manage')
  const headOffice = ctx.assignments.some((a) => a.active && a.branch_id === null)
  const branches = await listAccessibleBranches()
  const supabase = await createClient()

  const [{ data: assignments }, { data: profiles }] = await Promise.all([
    supabase.from('staff_assignments').select('id, user_id, branch_id, role, active, created_at').order('created_at'),
    supabase.from('profiles').select('id, full_name, active'),
  ])

  // Emails live in the auth schema, which only the service role can read.
  const emails = new Map<string, string>()
  if (headOffice) {
    const list = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 1000 })
    for (const u of list.data?.users ?? []) emails.set(u.id, u.email ?? '')
  }
  const names = new Map((profiles ?? []).map((p) => [p.id as string, p.full_name as string]))

  const rows: StaffRow[] = (assignments ?? []).map((a) => ({
    id: a.id as string,
    name: names.get(a.user_id as string) || '',
    email: emails.get(a.user_id as string) || '',
    role: a.role as string,
    branchId: (a.branch_id as string | null) ?? null,
    active: Boolean(a.active),
    isSelf: a.user_id === ctx.userId,
  }))

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">System</span>
          <h1>Staff &amp; roles</h1>
          <p>
            Each person gets a role at one branch, or across all branches. Roles decide what they can see and do; the database enforces
            it, not just the menu.
          </p>
        </div>
      </div>
      {headOffice ? null : <p className="adm-message">Only head office can invite or change staff. You can view assignments.</p>}
      <StaffManager rows={rows} branches={branches.map((b) => ({ id: b.id, name: b.name }))} canEdit={headOffice} />
    </div>
  )
}
