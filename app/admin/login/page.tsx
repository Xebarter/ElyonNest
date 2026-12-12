import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { LogOut, ShieldAlert } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { getStaffContext } from '@/lib/auth/session'
import { signOut } from '@/lib/auth/actions'
import { AuthShell } from '../admin-brand'
import { AuthHeading } from '../auth-ui'
import { LoginForm } from './login-form'
import '../admin.css'

export const metadata: Metadata = { title: 'Staff sign in | Elyon Nest', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams
  const staff = await getStaffContext()
  if (staff) redirect('/admin')

  // Signed in, but no active staff role: explain instead of looping.
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (data.user) {
    return (
      <AuthShell>
        <div className="adm-auth-step">
          <span className="adm-auth-badge warn" aria-hidden="true">
            <ShieldAlert size={26} />
          </span>
          <AuthHeading
            title="No access yet"
            subtitle={
              <>
                <strong>{data.user.email}</strong> is signed in but has no active staff role. Ask a super administrator to assign one, then sign in again.
              </>
            }
          />
          <form action={signOut}>
            <button type="submit" className="adm-submit">
              <LogOut size={18} aria-hidden="true" /> Sign out
            </button>
          </form>
        </div>
      </AuthShell>
    )
  }

  const notice = error === 'link' ? 'That link has expired or was already used. Please request a new one.' : undefined
  return <LoginForm notice={notice} />
}
