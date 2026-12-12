'use client'

import { useId, useState, type Ref } from 'react'
import { CircleAlert, CircleCheck, Eye, EyeOff, LoaderCircle } from 'lucide-react'

/** Small building blocks shared by sign in, password reset and access-denied screens. */

export function AuthHeading({ title, subtitle }: { title: string; subtitle?: React.ReactNode }) {
  return (
    <header className="adm-auth-heading">
      <h1>{title}</h1>
      {subtitle ? <p>{subtitle}</p> : null}
    </header>
  )
}

export function Alert({ tone, children }: { tone: 'error' | 'success'; children: React.ReactNode }) {
  const Icon = tone === 'error' ? CircleAlert : CircleCheck
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`adm-alert ${tone}`}>
      <Icon size={18} aria-hidden="true" />
      <p>{children}</p>
    </div>
  )
}

type FieldProps = {
  label: string
  name: string
  type?: string
  autoComplete?: string
  placeholder?: string
  value?: string
  onChange?: (value: string) => void
  autoFocus?: boolean
  minLength?: number
  invalid?: boolean
  hint?: React.ReactNode
}

export function Field({ label, name, type = 'text', value, onChange, invalid, hint, ...rest }: FieldProps) {
  const id = useId()
  return (
    <div className="adm-field-group">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        type={type}
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        aria-invalid={invalid || undefined}
        required
        {...rest}
      />
      {hint ? <small>{hint}</small> : null}
    </div>
  )
}

export function PasswordField({ label, name, value, onChange, invalid, hint, below, inputRef, ...rest }: Omit<FieldProps, 'type' | 'placeholder'> & { below?: React.ReactNode; inputRef?: Ref<HTMLInputElement> }) {
  const id = useId()
  const [reveal, setReveal] = useState(false)
  const [caps, setCaps] = useState(false)
  return (
    <div className="adm-field-group">
      <label htmlFor={id}>{label}</label>
      <div className="adm-input-wrap">
        <input
          ref={inputRef}
          id={id}
          name={name}
          type={reveal ? 'text' : 'password'}
          value={value}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
          onKeyUp={(e) => setCaps(e.getModifierState('CapsLock'))}
          onBlur={() => setCaps(false)}
          aria-invalid={invalid || undefined}
          required
          {...rest}
        />
        <button
          type="button"
          className="adm-reveal"
          onClick={() => setReveal((v) => !v)}
          aria-label={reveal ? 'Hide password' : 'Show password'}
          aria-pressed={reveal}
          title={reveal ? 'Hide password' : 'Show password'}
        >
          {reveal ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {caps ? <small className="adm-caps">Caps Lock is on</small> : null}
      {hint ? <small>{hint}</small> : null}
      {below}
    </div>
  )
}

export function SubmitButton({ busy, children, busyLabel }: { busy: boolean; children: React.ReactNode; busyLabel: string }) {
  return (
    <button type="submit" className="adm-submit" disabled={busy} aria-busy={busy}>
      {busy ? (
        <>
          <LoaderCircle size={18} className="adm-spin" aria-hidden="true" />
          {busyLabel}
        </>
      ) : (
        children
      )}
    </button>
  )
}
