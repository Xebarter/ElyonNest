'use client'

import { useState, useTransition } from 'react'
import { refundPayment } from '../pos/actions'

export function RefundForm({ paymentId, max, currency }: { paymentId: string; max: number; currency: string }) {
  const [amount, setAmount] = useState(String(max))
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [result, setResult] = useState<{ error?: string; message?: string } | null>(null)
  const [pending, start] = useTransition()
  return (
    <details>
      <summary className="adm-link">Refund</summary>
      <div className="adm-form" style={{ marginTop: 10, minWidth: 260 }}>
        <label>
          Amount ({currency}) — up to {new Intl.NumberFormat('en-UG').format(max)}
          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" />
        </label>
        <label>
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </label>
        <label>
          Refund reference (optional)
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} />
        </label>
        <div>
          <button
            className="adm-button danger small"
            disabled={pending || !amount || reason.trim().length < 3}
            onClick={() => {
              if (!window.confirm(`Record a refund of ${currency} ${new Intl.NumberFormat('en-UG').format(Number(amount))}? This cannot be undone.`)) return
              start(async () => setResult(await refundPayment(paymentId, Number(amount), reason, reference)))
            }}
          >
            {pending ? 'Recording…' : 'Record refund'}
          </button>
        </div>
        {result ? <p className={`adm-message ${result.error ? 'error' : 'ok'}`}>{result.error ?? result.message}</p> : null}
      </div>
    </details>
  )
}
