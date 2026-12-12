import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { branchScope, type Permission } from '@/lib/auth/permissions'
import { getStaffContext, type StaffContext } from '@/lib/auth/session'

export type BranchOption = { id: string; name: string; slug: string; currency: string }

export const BRANCH_COOKIE = 'en_branch'

/** Branches the user can see (RLS already limits this to assigned branches). */
export async function listAccessibleBranches(): Promise<BranchOption[]> {
  const ctx = await getStaffContext()
  if (!ctx) return []
  const supabase = await createClient()
  const { data } = await supabase
    .from('branches')
    .select('id, name, slug, currency')
    .eq('active', true)
    .order('sort_order')
    .order('name')
  const all = (data ?? []) as BranchOption[]
  // Published branches are publicly readable, so narrow to the branches this user is assigned to.
  if (ctx.assignments.some((a) => a.active && a.branch_id === null)) return all
  const mine = new Set(ctx.assignments.filter((a) => a.active).map((a) => a.branch_id))
  return all.filter((b) => mine.has(b.id))
}

/**
 * The branch currently selected in the console. null means "all branches", which is only
 * available to users with a head-office assignment. Branch-scoped staff are always pinned.
 */
export async function getActiveBranchId(ctx: StaffContext, branches: BranchOption[]): Promise<string | null> {
  const headOffice = ctx.assignments.some((a) => a.active && a.branch_id === null)
  const store = await cookies()
  const chosen = store.get(BRANCH_COOKIE)?.value
  if (chosen && chosen !== 'all' && branches.some((b) => b.id === chosen)) return chosen
  if (headOffice) return null
  return branches[0]?.id ?? null
}

/** Branch ids a user may act on for a permission, intersected with accessible branches. */
export function allowedBranchIds(ctx: StaffContext, permission: Permission, branches: BranchOption[]) {
  const scope = branchScope(ctx.assignments, permission)
  return scope === null ? branches.map((b) => b.id) : branches.filter((b) => scope.includes(b.id)).map((b) => b.id)
}
