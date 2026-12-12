import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { branchScope, can, type Assignment, type Permission } from '@/lib/auth/permissions'

export class AuthError extends Error {
  constructor(
    message: string,
    readonly code: 'unauthenticated' | 'forbidden',
  ) {
    super(message)
  }
}

export type StaffContext = {
  userId: string
  email: string
  fullName: string
  assignments: Assignment[]
}

/** Resolves the signed-in staff member and their active role assignments, or null. */
export const getStaffContext = cache(async (): Promise<StaffContext | null> => {
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  const user = userData.user
  if (!user) return null

  const [{ data: assignments }, { data: profile }] = await Promise.all([
    supabase.from('staff_assignments').select('id, user_id, branch_id, role, active').eq('user_id', user.id).eq('active', true),
    supabase.from('profiles').select('full_name, active').eq('id', user.id).maybeSingle(),
  ])
  if (profile && profile.active === false) return null
  if (!assignments?.length) return null

  return {
    userId: user.id,
    email: user.email ?? '',
    fullName: profile?.full_name || user.email || 'Staff',
    assignments: assignments as Assignment[],
  }
})

/** For pages and layouts: redirects when signed out; returns context otherwise. */
export async function requireStaffPage(): Promise<StaffContext> {
  const ctx = await getStaffContext()
  if (!ctx) redirect('/admin/login')
  return ctx
}

/** For pages: redirects to the dashboard when the permission is missing. */
export async function requirePermissionPage(permission: Permission, branchId?: string | null) {
  const ctx = await requireStaffPage()
  if (!can(ctx.assignments, permission, branchId)) redirect('/admin?denied=1')
  return ctx
}

/** For server actions and route handlers: throws AuthError instead of redirecting. */
export async function requirePermission(permission: Permission, branchId?: string | null) {
  const ctx = await getStaffContext()
  if (!ctx) throw new AuthError('Please sign in again.', 'unauthenticated')
  if (!can(ctx.assignments, permission, branchId)) throw new AuthError('You do not have permission to do that.', 'forbidden')
  return ctx
}

export function scopeFor(ctx: StaffContext, permission: Permission) {
  return branchScope(ctx.assignments, permission)
}
