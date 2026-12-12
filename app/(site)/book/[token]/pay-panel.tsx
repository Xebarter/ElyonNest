'use client'

import { useActionState } from 'react'
import { confirmWithoutPayment, startCheckout, type PayState } from './actions'

export function PayPanel({ token, amount, money }: { token: string; amount: number; money: string }) {
  const [payState, pay, paying] = useActionState<PayState, FormData>(startCheckout.bind(null, token), {})
  const [confirmState, confirm, confirming] = useActionState<PayState, FormData>(confirmWithoutPayment.bind(null, token), {})
  const error = payState.error ?? confirmState.error

  return (
    <div className="site-panel">
      {amount > 0 ? (
        <>
          <h3>Pay {money} to confirm</h3>
          <p className="site-muted">
            You will be taken to our secure payment partner. Mobile money and cards are accepted. Your apartment is confirmed as soon as the payment clears.
          </p>
          <form action={pay}>
            <button className="site-btn" disabled={paying}>
              {paying ? 'Opening checkout…' : `Pay ${money} securely`}
            </button>
          </form>
        </>
      ) : (
        <>
          <h3>No payment needed now</h3>
          <p className="site-muted">This booking can be confirmed now and settled at the property.</p>
          <form action={confirm}>
            <button className="site-btn" disabled={confirming}>
              {confirming ? 'Confirming…' : 'Confirm my booking'}
            </button>
          </form>
        </>
      )}
      {error ? (
        <p className="site-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
