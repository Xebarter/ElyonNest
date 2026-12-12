'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AuthShell } from '../../admin/admin-brand'
import { Alert, AuthHeading, PasswordField, SubmitButton } from '../../admin/auth-ui'
import { createClient } from '@/lib/supabase/client'
import '../../admin/admin.css'

const MIN_LENGTH = 10
const LEVELS = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'] as const

/** 0 = below the minimum length, 1-4 = increasing strength. Guidance only; the length rule is what is enforced. */
function strength(value: string) {
  if (value.length < MIN_LENGTH) return 0
  let score = 1
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++
  if (/\d/.test(value)) score++
  if (/[^A-Za-z0-9]/.test(value) || value.length >= 16) score++
  return score
}

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const router = useRouter()

  const level = strength(password)
  const mismatch = confirm.length > 0 && password !== confirm

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (password.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`)
    if (password !== confirm) return setError('The passwords do not match.')
    setBusy(true)
    setError('')
    const { error: failure } = await createClient().auth.updateUser({ password })
    if (failure) {
      setError('Could not update the password. Request a new reset link and try again.')
      setBusy(false)
      return
    }
    router.replace('/admin')
    router.refresh()
  }

  return (
    <AuthShell>
      <div className="adm-auth-step">
        <AuthHeading title="Choose a new password" subtitle={`Use at least ${MIN_LENGTH} characters. You will be signed in as soon as it is saved.`} />
        <form onSubmit={submit} className="adm-auth-form">
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="adm-stack">
            <PasswordField label="New password" name="password" autoComplete="new-password" minLength={MIN_LENGTH} value={password} onChange={setPassword} autoFocus />
            {password ? (
              <div className="adm-meter" data-level={level} aria-live="polite">
                <span className="adm-meter-bars" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <span className="adm-meter-label">{LEVELS[level]}</span>
              </div>
            ) : null}
          </div>
          <PasswordField
            label="Confirm password"
            name="confirm"
            autoComplete="new-password"
            minLength={MIN_LENGTH}
            value={confirm}
            onChange={setConfirm}
            invalid={mismatch}
            hint={mismatch ? <span className="adm-bad">The passwords do not match.</span> : undefined}
          />
          <SubmitButton busy={busy} busyLabel="Saving…">
            Update password
          </SubmitButton>
        </form>
        <Link href="/admin/login" className="adm-back">
          Back to sign in
        </Link>
      </div>
    </AuthShell>
  )
}
