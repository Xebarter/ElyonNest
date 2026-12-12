'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function iso(d: Date) {
  return d.toISOString().slice(0, 10)
}

export function AvailabilityCalendar({ branchSlug, typeSlug }: { branchSlug: string; typeSlug: string }) {
  const today = useMemo(() => {
    const now = new Date()
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
  }, [])
  const [cursor, setCursor] = useState(() => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)))
  const [days, setDays] = useState<Record<string, number> | null>(null)
  const [failed, setFailed] = useState(false)
  const [checkIn, setCheckIn] = useState<string | null>(null)
  const [checkOut, setCheckOut] = useState<string | null>(null)

  const monthKey = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`

  useEffect(() => {
    let cancelled = false
    fetch(`/api/availability?branch=${branchSlug}&type=${typeSlug}&month=${monthKey}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('failed'))))
      .then((json: { days: Record<string, number> }) => {
        if (!cancelled) {
          setDays(json.days)
          setFailed(false)
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [branchSlug, typeSlug, monthKey])

  const first = cursor
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const lead = (first.getUTCDay() + 6) % 7
  const cells: (Date | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), i + 1)))]

  function pick(date: string) {
    if (!checkIn || checkOut) {
      setCheckIn(date)
      setCheckOut(null)
    } else if (date > checkIn) {
      setCheckOut(date)
    } else {
      setCheckIn(date)
    }
  }

  const canPrev = cursor > new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
  const label = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

  return (
    <div className="avail">
      <div className="avail-head">
        <button type="button" onClick={() => setCursor(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1)))} disabled={!canPrev} aria-label="Previous month">
          ‹
        </button>
        <strong>{label}</strong>
        <button type="button" onClick={() => setCursor(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1)))} aria-label="Next month">
          ›
        </button>
      </div>
      <div className="avail-grid" role="grid" aria-label={`Availability for ${label}`}>
        {WEEKDAYS.map((w) => (
          <span key={w} className="avail-dow">
            {w}
          </span>
        ))}
        {cells.map((date, i) => {
          if (!date) return <span key={`b${i}`} />
          const key = iso(date)
          const past = date < today
          const count = days?.[key]
          const unavailable = past || (days !== null && (count ?? 0) <= 0)
          const inRange = checkIn && checkOut && key > checkIn && key < checkOut
          const selected = key === checkIn || key === checkOut
          return (
            <button
              key={key}
              type="button"
              disabled={unavailable && key !== checkOut}
              onClick={() => pick(key)}
              className={`avail-day${unavailable ? ' off' : ''}${selected ? ' sel' : ''}${inRange ? ' range' : ''}`}
              aria-label={`${key}${unavailable ? ', unavailable' : ', available'}`}
            >
              {date.getUTCDate()}
            </button>
          )
        })}
      </div>
      {failed ? <p className="site-muted">Availability could not be loaded right now. You can still go ahead and check your dates when booking.</p> : null}
      <p className="avail-legend site-muted">
        <span className="avail-key" /> Available <span className="avail-key off" /> Unavailable
      </p>
      <div className="site-actions" style={{ marginTop: 12 }}>
        <Link
          href={`/book?branch=${branchSlug}&type=${typeSlug}${checkIn ? `&in=${checkIn}` : ''}${checkOut ? `&out=${checkOut}` : ''}`}
          className="site-btn"
        >
          {checkIn && checkOut ? 'Continue with these dates' : 'Choose dates & book'}
        </Link>
      </div>
      <p className="site-muted" style={{ fontSize: 12 }}>
        {checkIn && !checkOut ? 'Now pick your check-out date. ' : ''}A day shown as available is the night starting that day.
      </p>
    </div>
  )
}
