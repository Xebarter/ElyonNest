'use client'

import { useActionState, useState } from 'react'
import { takePayment, type PaymentState } from './actions'

export function PosForm({
  reservationId,
  currency,
  balance,
  dueNow,
  depositRequired,
  depositHeld,
  hasOpenShift,
  canTakeDeposit,
}: {
  reservationId: string
  currency: string
  balance: number
  dueNow: number
  depositRequired: number
  depositHeld: number
  hasOpenShift: boolean
  canTakeDeposit: boolean
}) {
  const [state, action, pending] = useActionState<PaymentState, FormData>(takePayment, {})
  const [kind, setKind] = useState<'payment' | 'deposit'>('payment')
  const [method, setMethod] = useState('mobile_money')
  // The amount box is re-created (and prefilled) whenever the suggestion changes, e.g. after a payment lands.
  const suggested = String((kind === 'deposit' ? Math.max(0, depositRequired - depositHeld) : dueNow > 0 ? dueNow : balance) || '')
  const needsRef = method === 'mobile_money' || method === 'card' || method === 'bank_transfer'
  const fmt = (n: number) => `${currency} ${new Intl.NumberFormat('en-UG').format(n)}`

  return (
    <form action={action} className="adm-card adm-form">
      <input type="hidden" name="reservation_id" value={reservationId} />
      <div className="adm-card-head">
        <h2>Take payment</h2>
      </div>
      <div className="adm-grid-2">
        <label>
          What is it for
          <select
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as 'payment' | 'deposit')}
          >
            <option value="payment">Stay payment</option>
            {canTakeDeposit ? <option value="deposit">Security deposit</option> : null}
          </select>
        </label>
        <label>
          Method
          <select name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="mobile_money">Mobile money</option>
            <option value="cash" disabled={!hasOpenShift}>
              Cash {hasOpenShift ? '' : '(open a shift first)'}
            </option>
            <option value="card">Card terminal</option>
            <option value="bank_transfer">Bank transfer</option>
            <option value="other">Other</option>
          </select>
        </label>
      </div>
      <label>
        Amount ({currency})
        <input key={`${kind}-${suggested}`} name="amount" defaultValue={suggested} pattern="[0-9]+" inputMode="numeric" required />
        <small>
          {kind === 'payment' ? `Balance ${fmt(balance)}${dueNow > 0 ? ` · due now to confirm ${fmt(dueNow)}` : ''}` : `Deposit required ${fmt(depositRequired)} · held ${fmt(depositHeld)}`}
        </small>
      </label>
      {method !== 'cash' ? (
        <label>
          Transaction reference{needsRef ? '' : ' (optional)'}
          <input name="reference" required={needsRef} minLength={needsRef ? 4 : 0} maxLength={120} autoComplete="off" />
          <small>Only enter this after you have verified the money in your mobile money, card or bank account. Each reference can be used once.</small>
        </label>
      ) : (
        <input type="hidden" name="reference" value="" />
      )}
      <label>
        Note (optional)
        <input name="note" maxLength={500} />
      </label>
      {state.error ? (
        <p className="adm-message error" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.ok ? (
        <p className="adm-message ok" role="status">
          Payment recorded{state.ok.receipt ? ` · receipt ${state.ok.receipt}` : ''}.{state.ok.confirmed ? ' The booking is now confirmed.' : ''}{' '}
          <a href={`/admin/receipts/payment/${state.ok.paymentId}`} target="_blank" rel="noreferrer">
            Open receipt
          </a>
        </p>
      ) : null}
      <button className="adm-button" disabled={pending}>
        {pending ? 'Recording…' : 'Record payment'}
      </button>
    </form>
  )
}
