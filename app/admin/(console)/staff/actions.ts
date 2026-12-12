'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { AuthError, requirePermission } from '@/lib/auth/session'
import { ROLES } from '@/lib/auth/permissions'

type Result = { error: string } | { error?: undefined; message: string }

const inviteSchema = z
  .object({
    email: z.email('Enter a valid email address.').transform((v) => v.trim().toLowerCase()),
    full_name: z.string().trim().min(1, 'Enter the staff member’s name.').max(120),
    role: z.enum(ROLES),
    branch_id: z.union([z.uuid(), z.null()]),
  })
  .strict()
  .refine((v) => !(v.role === 'super_admin' || v.role === 'owner') || v.branch_id === null, {
    message: 'Super administrators and owners work across all branches.',
  })

/** Staff accounts are head-office managed: the database also enforces this through RLS. */
async function requireHeadOffice() {
  const ctx = await requirePermission('staff.manage')
  if (!ctx.assignments.some((a) => a.active && a.branch_id === null)) {
    throw new AuthError('Only head office can manage staff.', 'forbidden')
  }
  return ctx
}

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || process.env.SITE_URL || '').replace(/\/$/, '')
}

export async function inviteStaff(input: unknown): Promise<Result> {
  try {
    const ctx = await requireHeadOffice()
    const parsed = inviteSchema.safeParse(input)
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' }
    const { email, full_name, role, branch_id } = parsed.data

    const admin = createAdminClient()
    let userId: string | null = null
    let invited = false

    const created = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name },
      redirectTo: `${siteUrl()}/auth/callback?next=/auth/reset`,
    })
    if (created.data?.user) {
      userId = created.data.user.id
      invited = true
    } else {
      // Already registered: reuse the account instead of failing.
      const list = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
      userId = list.data?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null
      if (!userId) return { error: 'Could not send the invitation. Check the email address and try again.' }
    }

    const supabase = await createClient()
    const { error } = await supabase.from('staff_assignments').insert({ user_id: userId, branch_id, role, created_by: ctx.userId })
    if (error) {
      return { error: error.code === '23505' ? 'That person already has this role.' : 'Could not assign the role.' }
    }
    revalidatePath('/admin/staff')
    return { message: invited ? `Invitation sent to ${email}.` : `${email} already had an account and now has the role.` }
  } catch (error) {
    return { error: error instanceof AuthError ? error.message : 'Could not complete that.' }
  }
}

export async function setAssignmentActive(id: string, active: boolean): Promise<Result> {
  try {
    await requireHeadOffice()
    if (!z.uuid().safeParse(id).success) return { error: 'Invalid assignment.' }
    const supabase = await createClient()
    const { data, error } = await supabase.from('staff_assignments').update({ active }).eq('id', id).select('id')
    if (error) return { error: error.message.includes('super administrator') ? 'You cannot remove the last super administrator.' : 'Could not update.' }
    if (!data?.length) return { error: 'Could not update.' }
    revalidatePath('/admin/staff')
    return { message: active ? 'Access restored.' : 'Access suspended.' }
  } catch (error) {
    return { error: error instanceof AuthError ? error.message : 'Could not complete that.' }
  }
}

export async function removeAssignment(id: string): Promise<Result> {
  try {
    await requireHeadOffice()
    if (!z.uuid().safeParse(id).success) return { error: 'Invalid assignment.' }
    const supabase = await createClient()
    const { data, error } = await supabase.from('staff_assignments').delete().eq('id', id).select('id')
    if (error) return { error: error.message.includes('super administrator') ? 'You cannot remove the last super administrator.' : 'Could not remove.' }
    if (!data?.length) return { error: 'Could not remove.' }
    revalidatePath('/admin/staff')
    return { message: 'Role removed.' }
  } catch (error) {
    return { error: error instanceof AuthError ? error.message : 'Could not complete that.' }
  }
}
