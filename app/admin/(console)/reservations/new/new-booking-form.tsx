'use client'

import { useActionState } from 'react'
import { createStaffBooking, type BookingState } from '../actions'

export function NewBookingForm({
  branchId,
  typeId,
  planId,
  checkIn,
  checkOut,
  adults,
  childCount,
  promo,
  summary,
  units,
  corporate,
}: {
  branchId: string
  typeId: string
  planId: string
  checkIn: string
  checkOut: string
  adults: number
  childCount: number
  promo: string
  summary: string
  units: { id: string; code: string }[]
  corporate: { id: string; name: string }[]
}) {
  const [state, action, pending] = useActionState<BookingState, FormData>(createStaffBooking, {})
  return (
    <form action={action} className="adm-card adm-form">
      <div className="adm-card-head">
        <h2>Guest</h2>
      </div>
      <p className="adm-message">{summary}</p>
      <input type="hidden" name="branch_id" value={branchId} />
      <input type="hidden" name="type" value={typeId} />
      <input type="hidden" name="plan" value={planId} />
      <input type="hidden" name="in" value={checkIn} />
      <input type="hidden" name="out" value={checkOut} />
      <input type="hidden" name="adults" value={adults} />
      <input type="hidden" name="children" value={childCount} />
      <input type="hidden" name="promo" value={promo} />
      <label>
        Full name
        <input name="full_name" required minLength={2} maxLength={120} />
      </label>
      <div className="adm-grid-2">
        <label>
          Phone
          <input name="phone" required minLength={6} maxLength={40} placeholder="+256…" />
        </label>
        <label>
          Email (optional)
          <input type="email" name="email" maxLength={200} />
        </label>
      </div>
      <div className="adm-grid-2">
        <label>
          Nationality (optional)
          <input name="nationality" maxLength={80} />
        </label>
        <label>
          Booked via
          <select name="source" defaultValue="front_desk">
            <option value="front_desk">Front desk</option>
            <option value="walk_in">Walk-in</option>
            <option value="phone">Phone</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="corporate">Corporate</option>
          </select>
        </label>
      </div>
      <div className="adm-grid-2">
        <label>
          Specific unit
          <select name="unit" defaultValue="">
            <option value="">Any free unit</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.code}
              </option>
            ))}
          </select>
        </label>
        <label>
          Corporate account
          <select name="corporate" defaultValue="">
            <option value="">None</option>
            {corporate.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Hold the apartment for (minutes)
        <input type="number" name="hold_minutes" min={5} max={10080} defaultValue={60} />
        <small>If nothing is paid or confirmed in this time, the dates are released automatically.</small>
      </label>
      <label>
        Special requests
        <textarea name="special" maxLength={1000} />
      </label>
      {state.error ? (
        <p className="adm-message error" role="alert">
          {state.error}
        </p>
      ) : null}
      <button className="adm-button" disabled={pending}>
        {pending ? 'Holding…' : 'Hold apartment and continue'}
      </button>
    </form>
  )
}
