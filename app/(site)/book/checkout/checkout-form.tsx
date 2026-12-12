'use client'

import { useActionState } from 'react'
import { createHold, type HoldState } from '../actions'

export function CheckoutForm({
  hidden,
  holdMinutes,
}: {
  hidden: Record<string, string>
  holdMinutes: number
}) {
  const [state, action, pending] = useActionState<HoldState, FormData>(createHold, {})
  return (
    <form action={action} className="site-form">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {/* Honeypot for bots */}
      <div aria-hidden="true" style={{ position: 'absolute', left: '-9999px', height: 0, overflow: 'hidden' }}>
        <label>
          Company
          <input type="text" name="company" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <label>
        Full name
        <input name="full_name" required minLength={2} maxLength={120} autoComplete="name" />
      </label>
      <div className="grid2">
        <label>
          Email
          <input type="email" name="email" required autoComplete="email" />
        </label>
        <label>
          Phone (with country code)
          <input type="tel" name="phone" required minLength={6} maxLength={40} autoComplete="tel" placeholder="+256…" />
        </label>
      </div>
      <label>
        Nationality (optional)
        <input name="nationality" maxLength={80} autoComplete="country-name" />
      </label>
      <label>
        Special requests (optional)
        <textarea name="special" rows={3} maxLength={1000} />
      </label>
      <label className="site-check">
        <input type="checkbox" name="terms" required />
        <span>I have reviewed the price, cancellation terms and stay details above.</span>
      </label>
      {state.error ? (
        <p className="site-error" role="alert">
          {state.error}
        </p>
      ) : null}
      <button className="site-btn" disabled={pending}>
        {pending ? 'Reserving…' : 'Reserve and continue to payment'}
      </button>
      <p className="site-muted" style={{ fontSize: 12 }}>
        We hold your apartment for {holdMinutes} minutes while you pay. If payment is not completed, the dates are released.
      </p>
    </form>
  )
}
