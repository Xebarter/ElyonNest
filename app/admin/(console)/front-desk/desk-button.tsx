'use client'

import { useState, useTransition } from 'react'
import { checkIn, checkOut } from '../reservations/actions'

export function DeskButton({ id, kind }: { id: string; kind: 'in' | 'out' }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  return (
    <span>
      <button
        className="adm-button small"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await (kind === 'in' ? checkIn(id) : checkOut(id))
            setError(r.error ?? '')
          })
        }
      >
        {pending ? '…' : kind === 'in' ? 'Check in' : 'Check out'}
      </button>
      {error ? <div className="adm-muted" style={{ color: '#B42318', maxWidth: 240 }}>{error}</div> : null}
    </span>
  )
}
