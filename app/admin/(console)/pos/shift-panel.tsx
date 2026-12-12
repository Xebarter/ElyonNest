'use client'

import { useState, useTransition } from 'react'
import { closeShift, openShift, type SimpleResult } from './actions'

export function OpenShift({ branchId, branchName }: { branchId: string; branchName: string }) {
  const [amount, setAmount] = useState('0')
  const [result, setResult] = useState<SimpleResult | null>(null)
  const [pending, start] = useTransition()
  return (
    <div className="adm-card adm-form">
      <div className="adm-card-head">
        <h2>Open your shift</h2>
      </div>
      <p className="adm-muted">Cash can only be taken during an open shift at {branchName}. Count the drawer and enter the opening cash.</p>
      <label>
        Opening cash (UGX)
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" />
      </label>
      <div>
        <button className="adm-button" disabled={pending} onClick={() => start(async () => setResult(await openShift(branchId, Number(amount || '0'))))}>
          {pending ? 'Opening…' : 'Open shift'}
        </button>
      </div>
      {result ? <p className={`adm-message ${result.error ? 'error' : 'ok'}`}>{result.error ?? result.message}</p> : null}
    </div>
  )
}

export function CloseShift({ shiftId, expected, blind }: { shiftId: string; expected: number; blind: boolean }) {
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')
  const [result, setResult] = useState<SimpleResult | null>(null)
  const [pending, start] = useTransition()
  return (
    <div className="adm-form">
      {!blind ? <p className="adm-muted">Expected in the drawer: {new Intl.NumberFormat('en-UG').format(expected)}</p> : null}
      <label>
        Cash counted (UGX)
        <input value={counted} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ''))} inputMode="numeric" />
      </label>
      <label>
        Note (explain any difference)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </label>
      <div>
        <button
          className="adm-button"
          disabled={pending || counted === ''}
          onClick={() => {
            if (!window.confirm('Close this shift? You will not be able to take cash on it afterwards.')) return
            start(async () => setResult(await closeShift(shiftId, Number(counted), note)))
          }}
        >
          {pending ? 'Closing…' : 'Close shift'}
        </button>
      </div>
      {result ? <p className={`adm-message ${result.error ? 'error' : 'ok'}`}>{result.error ?? result.message}</p> : null}
    </div>
  )
}
