'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { BRANCH_COOKIE } from '@/lib/admin/branch-scope'

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  const store = await cookies()
  store.delete({ name: BRANCH_COOKIE, path: '/admin' })
  redirect('/admin/login')
}

/** Remembers the branch selected in the console. Validity is re-checked on every request. */
export async function setActiveBranch(branchId: string) {
  const store = await cookies()
  const value = branchId === 'all' ? 'all' : z.uuid().parse(branchId)
  store.set(BRANCH_COOKIE, value, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/admin', maxAge: 60 * 60 * 24 * 30 })
}
