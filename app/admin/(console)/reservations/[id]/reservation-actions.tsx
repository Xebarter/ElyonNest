'use client'

import { useState, useTransition } from 'react'
import {
  addCharge,
  cancelReservation,
  checkIn,
  checkOut,
  confirmReservation,
  markNoShow,
  moveToUnit,
  saveInternalNotes,
  type ActionResult,
} from '../actions'

type UnitChoice = { id: string; code: string; free: boolean; current: boolean }

export function ReservationActions({
  id,
  status,
  canManage,
  canCheck,
  arrivalReached,
  units,
  notes,
}: {
  id: string
  status: string
  canManage: boolean
  canCheck: boolean
  arrivalReached: boolean
  units: UnitChoice[]
  notes: string
}) {
  const [result, setResult] = useState<ActionResult | null>(null)
  const [pending, start] = useTransition()
  const [unit, setUnit] = useState(units.find((u) => u.current)?.id ?? '')
  const [noteText, setNoteText] = useState(notes)
  const [chargeText, setChargeText] = useState('')
  const [chargeAmount, setChargeAmount] = useState('')

  const run = (fn: () => Promise<ActionResult>) => start(async () => setResult(await fn()))
  const live = ['hold', 'confirmed', 'checked_in'].includes(status)

  return (
    <div className="adm-card" style={{ display: 'grid', gap: 18 }}>
      <div className="adm-card-head">
        <h2>Actions</h2>
      </div>

      <div className="adm-actions" style={{ marginTop: 0 }}>
        {canManage && status === 'hold' ? (
          <button className="adm-button" disabled={pending} onClick={() => run(() => confirmReservation(id))}>
            Confirm without payment
          </button>
        ) : null}
        {canCheck && status === 'confirmed' ? (
          <button className="adm-button" disabled={pending || !arrivalReached} onClick={() => run(() => checkIn(id))} title={arrivalReached ? '' : 'Arrival date has not been reached'}>
            Check in
          </button>
        ) : null}
        {canCheck && status === 'checked_in' ? (
          <button className="adm-button" disabled={pending} onClick={() => run(() => checkOut(id))}>
            Check out
          </button>
        ) : null}
        {canManage && status === 'confirmed' ? (
          <button className="adm-button secondary" disabled={pending} onClick={() => run(() => markNoShow(id))}>
            Mark no-show
          </button>
        ) : null}
        {canManage && (status === 'hold' || status === 'confirmed') ? (
          <button
            className="adm-button danger"
            disabled={pending}
            onClick={() => {
              const reason = window.prompt('Reason for cancelling this reservation?')
              if (reason) run(() => cancelReservation(id, reason))
            }}
          >
            Cancel reservation
          </button>
        ) : null}
      </div>

      {canManage && live ? (
        <div className="adm-form">
          <label>
            Move to another unit of the same type
            <select value={unit} onChange={(e) => setUnit(e.target.value)}>
              {units.map((u) => (
                <option key={u.id} value={u.id} disabled={!u.free && !u.current}>
                  {u.code}
                  {u.current ? ' (current)' : u.free ? '' : ' (taken)'}
                </option>
              ))}
            </select>
          </label>
          <div>
            <button className="adm-button secondary small" disabled={pending || units.find((u) => u.current)?.id === unit} onClick={() => run(() => moveToUnit(id, unit))}>
              Move
            </button>
          </div>
        </div>
      ) : null}

      {canManage && ['confirmed', 'checked_in', 'checked_out'].includes(status) ? (
        <div className="adm-form">
          <div className="adm-grid-2">
            <label>
              Add a charge to the folio
              <input value={chargeText} onChange={(e) => setChargeText(e.target.value)} maxLength={200} placeholder="e.g. Laundry, extra night’s breakfast" />
            </label>
            <label>
              Amount (UGX)
              <input value={chargeAmount} onChange={(e) => setChargeAmount(e.target.value.replace(/[^\d-]/g, ''))} inputMode="numeric" placeholder="25000" />
            </label>
          </div>
          <div>
            <button
              className="adm-button secondary small"
              disabled={pending || !chargeText.trim() || !chargeAmount}
              onClick={() =>
                run(async () => {
                  const r = await addCharge(id, chargeText, Number(chargeAmount))
                  if (!r.error) {
                    setChargeText('')
                    setChargeAmount('')
                  }
                  return r
                })
              }
            >
              Add charge
            </button>
          </div>
        </div>
      ) : null}

      {canManage ? (
        <div className="adm-form">
          <label>
            Internal notes (never shown to the guest)
            <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} maxLength={4000} />
          </label>
          <div>
            <button className="adm-button secondary small" disabled={pending || noteText === notes} onClick={() => run(() => saveInternalNotes(id, noteText))}>
              Save notes
            </button>
          </div>
        </div>
      ) : null}

      {result ? (
        <p className={`adm-message ${result.error ? 'error' : 'ok'}`} role="status">
          {result.error ?? result.message}
        </p>
      ) : null}
    </div>
  )
}
