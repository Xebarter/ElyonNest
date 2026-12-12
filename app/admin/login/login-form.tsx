'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, MailCheck } from 'lucide-react'
import { AuthShell } from '../admin-brand'
import { Alert, AuthHeading, Field, PasswordField, SubmitButton } from '../auth-ui'
import { createClient } from '@/lib/supabase/client'

type Mode = 'signin' | 'forgot' | 'sent'

function signInError(error: { code?: string; status?: number }) {
  if (error.code === 'email_not_confirmed') return 'Please confirm your email before signing in.'
  if (error.status === 429) return 'Too many attempts. Please wait a few minutes and try again.'
  if (error.code === 'invalid_credentials') return 'Incorrect email or password. Please check your details and try again.'
  return 'Unable to sign in right now. Please try again.'
}

export function LoginForm({ notice }: { notice?: string }) {
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(notice ?? '')
  const [busy, setBusy] = useState(false)
  const router = useRouter()
  const passwordRef = useRef<HTMLInputElement>(null)

  function go(next: Mode) {
    setMode(next)
    setError('')
    setBusy(false)
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const address = email.trim()
    const supabase = createClient()

    if (mode === 'forgot') {
      await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset`,
      })
      // Same outcome whether or not the address exists, to avoid account enumeration.
      go('sent')
      return
    }

    const { error: failure } = await supabase.auth.signInWithPassword({ email: address, password })
    if (failure) {
      setError(signInError(failure))
      setPassword('')
      setBusy(false)
      passwordRef.current?.focus()
      return
    }
    // Stay in the busy state until the console has loaded, so the button never flickers back.
    router.replace('/admin')
    router.refresh()
  }

  if (mode === 'sent') {
    return (
      <AuthShell>
        <div className="adm-auth-step" key="sent">
          <span className="adm-auth-badge" aria-hidden="true">
            <MailCheck size={26} />
          </span>
          <AuthHeading
            title="Check your email"
            subtitle={
              <>
                If <strong>{email.trim()}</strong> belongs to a staff account, a secure reset link is on its way. It can take a minute to arrive.
              </>
            }
          />
          <button type="button" className="adm-submit secondary" onClick={() => go('signin')}>
            <ArrowLeft size={18} aria-hidden="true" /> Back to sign in
          </button>
        </div>
      </AuthShell>
    )
  }

  const signin = mode === 'signin'
  return (
    <AuthShell>
      <div className="adm-auth-step" key={mode}>
        <AuthHeading
          title={signin ? 'Welcome back' : 'Reset your password'}
          subtitle={signin ? 'Sign in with the work account your administrator created for you.' : 'Enter your work email and we will send you a secure link to set a new password.'}
        />
        <form onSubmit={submit} className="adm-auth-form">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Field
            label="Email address"
            name="email"
            type="email"
            autoComplete="username"
            placeholder="name@company.com"
            value={email}
            onChange={setEmail}
            invalid={Boolean(error) && signin}
            autoFocus
          />
          {signin ? (
            <PasswordField
              label="Password"
              name="password"
              autoComplete="current-password"
              inputRef={passwordRef}
              value={password}
              onChange={setPassword}
              invalid={Boolean(error)}
              below={
                <button type="button" className="adm-link" onClick={() => go('forgot')}>
                  Forgot password?
                </button>
              }
            />
          ) : null}
          <SubmitButton busy={busy} busyLabel={signin ? 'Signing in…' : 'Sending link…'}>
            {signin ? 'Sign in' : 'Send reset link'}
          </SubmitButton>
        </form>
        {signin ? null : (
          <button type="button" className="adm-back" onClick={() => go('signin')}>
            <ArrowLeft size={16} aria-hidden="true" /> Back to sign in
          </button>
        )}
      </div>
    </AuthShell>
  )
}
