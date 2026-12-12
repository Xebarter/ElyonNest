import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, assign, branchId, createDb, createUser, rejects, type Db } from './helpers/db'

let db: Db
let branch: string
let typeId: string
let planId: string
let units: string[]
let receptionist: string

const day = (offset: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
/** First date at least `from` days away that falls on the given weekday (0=Sun). */
const nextDow = (from: number, dow: number) => {
  for (let i = from; i < from + 7; i++) if (new Date(`${day(i)}T00:00:00Z`).getUTCDay() === dow) return i
  throw new Error('unreachable')
}

const guest = (n: number) => ({ full_name: `Guest ${n}`, email: `guest${n}@example.test`, phone: '+256700000000' })

type Hold = { ok: boolean; error?: string; reservation_id?: string; reference?: string; quote?: Record<string, number> }

async function hold(inOff: number, outOff: number, n = 1, opts: { adults?: number; promo?: string | null } = {}): Promise<Hold> {
  const res = await as(db, { userId: null }, (tx) =>
    tx.query<{ r: Hold }>(
      'select public.create_booking_hold($1, $2, $3, $4, $5, 0, $6::jsonb, $7, $8) as r',
      [typeId, planId, day(inOff), day(outOff), opts.adults ?? 2, JSON.stringify(guest(n)), 'website', opts.promo ?? null],
    ),
  )
  return res.rows[0]!.r
}

beforeAll(async () => {
  db = await createDb({ upTo: '0004_booking.sql' })
  branch = await branchId(db, 'kansanga')
  await db.query('update public.branches set published = true, tax_rate = 18, service_charge_rate = 5, hold_minutes = 15 where id = $1', [branch])
  const t = await db.query<{ id: string }>(
    "insert into public.unit_types (branch_id, slug, name, max_guests, published) values ($1, 'one-bed', 'One bedroom', 3, true) returning id",
    [branch],
  )
  typeId = t.rows[0]!.id
  const p = await db.query<{ id: string }>(
    `insert into public.rate_plans (branch_id, unit_type_id, code, name, nightly_rate, weekend_rate, weekly_discount_percent, monthly_discount_percent, published)
     values ($1, $2, 'BAR', 'Standard', 100000, 150000, 10, 20, true) returning id`,
    [branch, typeId],
  )
  planId = p.rows[0]!.id
  units = []
  for (const code of ['A1', 'A2']) {
    const u = await db.query<{ id: string }>('insert into public.units (branch_id, unit_type_id, code) values ($1, $2, $3) returning id', [branch, typeId, code])
    units.push(u.rows[0]!.id)
  }
  receptionist = await createUser(db, 'rec@example.test')
  await assign(db, receptionist, 'receptionist', branch)
})

afterAll(async () => {
  await db.close()
})

describe('pricing', () => {
  it('prices weekday and weekend nights, then applies service charge and tax', async () => {
    const mon = nextDow(20, 1) // Mon, Tue nights -> 2 weekday nights
    const q = await db.query<{ q: Record<string, number> }>('select public.quote_stay($1, $2, $3, 2) as q', [planId, day(mon), day(mon + 2)])
    const quote = q.rows[0]!.q
    expect(quote.room_total).toBe(200000)
    expect(quote.service_charge).toBe(10000) // 5%
    expect(quote.tax).toBe(37800) // 18% of (200000 + 10000)
    expect(quote.total).toBe(247800)
  })

  it('uses the weekend rate for Friday and Saturday nights', async () => {
    const fri = nextDow(20, 5)
    const q = await db.query<{ q: Record<string, number> }>('select public.quote_stay($1, $2, $3, 2) as q', [planId, day(fri), day(fri + 2)])
    expect(q.rows[0]!.q.room_total).toBe(300000)
  })

  it('applies a seasonal percentage rule by priority', async () => {
    const mon = nextDow(40, 1)
    await db.query(
      "insert into public.seasonal_rates (branch_id, name, starts_on, ends_on, mode, percent_adjust, priority) values ($1, 'Peak', $2, $3, 'percent', 20, 1)",
      [branch, day(mon), day(mon + 1)],
    )
    await db.query(
      "insert into public.seasonal_rates (branch_id, name, starts_on, ends_on, mode, fixed_rate, priority) values ($1, 'Event', $2, $3, 'fixed', 500000, 5)",
      [branch, day(mon), day(mon)],
    )
    const q = await db.query<{ q: Record<string, number> }>('select public.quote_stay($1, $2, $3, 2) as q', [planId, day(mon), day(mon + 2)])
    // night 1: fixed 500000 (higher priority wins), night 2: 100000 + 20% peak = 120000
    expect(q.rows[0]!.q.room_total).toBe(500000 + 120000)
  })

  it('gives long-stay discounts', async () => {
    const q = await db.query<{ q: Record<string, number> }>('select public.quote_stay($1, $2, $3, 2) as q', [planId, day(100), day(107)])
    expect(q.rows[0]!.q.long_stay_discount).toBeGreaterThan(0)
  })

  it('rejects bad dates, too many guests and an unknown promo code', async () => {
    const bad = await db.query<{ q: { error: string } }>('select public.quote_stay($1, $2, $2, 2) as q', [planId, day(30)])
    expect(bad.rows[0]!.q.error).toBe('invalid_dates')
    const many = await db.query<{ q: { error: string } }>('select public.quote_stay($1, $2, $3, 9) as q', [planId, day(30), day(32)])
    expect(many.rows[0]!.q.error).toBe('too_many_guests')
    const promo = await db.query<{ q: { error: string } }>("select public.quote_stay($1, $2, $3, 2, 'NOPE') as q", [planId, day(30), day(32)])
    expect(promo.rows[0]!.q.error).toBe('promo_invalid')
  })

  it('applies a valid promo code', async () => {
    await db.query(
      "insert into public.promotions (branch_id, name, code, discount_type, discount_value, active) values ($1, 'Welcome', 'WELCOME10', 'percent', 10, true)",
      [branch],
    )
    const mon = nextDow(60, 1)
    const q = await db.query<{ q: Record<string, number> }>("select public.quote_stay($1, $2, $3, 2, 'welcome10') as q", [planId, day(mon), day(mon + 2)])
    expect(q.rows[0]!.q.promotion_discount).toBe(20000)
  })
})

describe('availability and holds', () => {
  it('lists the apartment type as available', async () => {
    const r = await as(db, { userId: null }, (tx) =>
      tx.query<{ unit_type_id: string; available: number }>('select * from public.search_availability($1, $2, $3, 2)', [branch, day(200), day(203)]),
    )
    expect(r.rows).toEqual([{ unit_type_id: typeId, available: 2 }])
  })

  it('assigns distinct units and then reports sold out', async () => {
    const a = await hold(200, 203, 1)
    const b = await hold(201, 204, 2)
    expect(a.ok && b.ok).toBe(true)
    const c = await hold(202, 205, 3)
    expect(c).toMatchObject({ ok: false, error: 'sold_out' })

    const assigned = await db.query<{ unit_id: string }>(
      'select unit_id from public.reservations where id = any($1::uuid[])',
      [[a.reservation_id, b.reservation_id]],
    )
    expect(new Set(assigned.rows.map((r) => r.unit_id)).size).toBe(2)

    const r = await as(db, { userId: null }, (tx) =>
      tx.query<{ available: number }>('select * from public.search_availability($1, $2, $3, 2)', [branch, day(202), day(203)]),
    )
    expect(r.rows).toHaveLength(0)
  })

  it('allows a new booking to start on the day another one checks out', async () => {
    const adjacent = await hold(203, 205, 4)
    expect(adjacent.ok).toBe(true)
  })

  it('database constraint rejects overlapping reservations even when bypassing the function', async () => {
    const existing = await db.query<{ unit_id: string; guest_id: string }>(
      "select unit_id, guest_id from public.reservations where check_in = $1 limit 1",
      [day(200)],
    )
    const row = existing.rows[0]!
    const attempt = db.query(
      `insert into public.reservations (branch_id, reference, status, guest_id, unit_type_id, unit_id, check_in, check_out, hold_expires_at)
       values ($1, 'EN-RAW0001', 'hold', $2, $3, $4, $5, $6, now() + interval '10 minutes')`,
      [branch, row.guest_id, typeId, row.unit_id, day(201), day(202)],
    )
    expect(await rejects(attempt)).toBe(true)
  })

  it('frees dates when a hold expires', async () => {
    const mon = 300
    const h = await hold(mon, mon + 2, 5)
    const h2 = await hold(mon, mon + 2, 6)
    expect(h.ok && h2.ok).toBe(true)
    expect((await hold(mon, mon + 2, 7)).error).toBe('sold_out')

    await db.query("update public.reservations set hold_expires_at = now() - interval '1 minute' where id = $1", [h.reservation_id])
    const retry = await hold(mon, mon + 2, 8)
    expect(retry.ok).toBe(true)
    const status = await db.query<{ status: string }>('select status from public.reservations where id = $1', [h.reservation_id])
    expect(status.rows[0]!.status).toBe('expired')
  })

  it('stores an itemised quote and totals on the reservation', async () => {
    const h = await hold(400, 402, 9)
    expect(h.ok).toBe(true)
    const lines = await db.query<{ n: string; sum: string }>(
      'select count(*) as n, sum(amount) as sum from public.reservation_lines where reservation_id = $1',
      [h.reservation_id],
    )
    const res = await db.query<{ total: string }>('select total from public.reservations where id = $1', [h.reservation_id])
    expect(Number(lines.rows[0]!.n)).toBeGreaterThanOrEqual(3)
    expect(Number(lines.rows[0]!.sum)).toBe(Number(res.rows[0]!.total))
  })

  it('rejects a party larger than the apartment allows', async () => {
    const res = await hold(500, 502, 10, { adults: 4 })
    expect(res).toMatchObject({ ok: false, error: 'too_many_guests' })
  })

  it('blocks dates for maintenance', async () => {
    await db.query("insert into public.unit_blocks (branch_id, unit_id, starts_on, ends_on, reason) values ($1, $2, $3, $4, 'Repairs')", [
      branch, units[0], day(600), day(603),
    ])
    const r = await as(db, { userId: null }, (tx) =>
      tx.query<{ available: number }>('select * from public.search_availability($1, $2, $3, 2)', [branch, day(601), day(602)]),
    )
    expect(r.rows[0]!.available).toBe(1)
  })
})

describe('confirmation and permissions', () => {
  it('confirms a hold and is idempotent', async () => {
    const h = await hold(700, 702, 11)
    const first = await as(db, { userId: null, role: 'service_role' }, (tx) => tx.query<{ r: { status: string } }>('select public.internal_confirm_reservation($1) as r', [h.reservation_id]))
    expect(first.rows[0]!.r.status).toBe('confirmed')
    const again = await as(db, { userId: null, role: 'service_role' }, (tx) => tx.query<{ r: { already?: boolean } }>('select public.internal_confirm_reservation($1) as r', [h.reservation_id]))
    expect(again.rows[0]!.r.already).toBe(true)
  })

  it('revives an expired hold when the unit is still free, and fails when it was re-sold', async () => {
    const free = await hold(710, 712, 12)
    await db.query("update public.reservations set hold_expires_at = now() - interval '1 minute' where id = $1", [free.reservation_id])
    await db.query('select public.release_expired_holds($1)', [branch])
    const revived = await as(db, { userId: null, role: 'service_role' }, (tx) => tx.query<{ r: { status: string } }>('select public.internal_confirm_reservation($1) as r', [free.reservation_id]))
    expect(revived.rows[0]!.r.status).toBe('confirmed')

    // Expire two holds on different units, re-sell the first, then try to revive it.
    const a = await hold(720, 722, 13)
    const b = await hold(720, 722, 14)
    expect(a.ok && b.ok).toBe(true)
    await db.query("update public.reservations set hold_expires_at = now() - interval '1 minute' where id = any($1::uuid[])", [[a.reservation_id, b.reservation_id]])
    await db.query('select public.release_expired_holds($1)', [branch])
    expect((await hold(720, 722, 15)).ok).toBe(true)
    expect((await hold(720, 722, 16)).ok).toBe(true)
    const late = as(db, { userId: null, role: 'service_role' }, (tx) => tx.query('select public.internal_confirm_reservation($1)', [a.reservation_id]))
    expect(await rejects(late)).toBe(true)
  })

  it('does not let the public read reservations, guests or confirm bookings', async () => {
    expect(await rejects(as(db, { userId: null }, (tx) => tx.query('select id from public.reservations')))).toBe(true)
    expect(await rejects(as(db, { userId: null }, (tx) => tx.query('select id from public.guests')))).toBe(true)
    const h = await hold(725, 727, 17)
    const confirm = as(db, { userId: null }, (tx) => tx.query('select public.confirm_reservation($1)', [h.reservation_id]))
    expect(await rejects(confirm)).toBe(true)
  })

  it('does not let anonymous callers use staff-only options', async () => {
    const staffSource = as(db, { userId: null }, (tx) =>
      tx.query("select public.create_booking_hold($1, $2, $3, $4, 1, 0, $5::jsonb, 'front_desk')", [typeId, planId, day(650), day(652), JSON.stringify(guest(18))]),
    )
    expect(await rejects(staffSource)).toBe(true)
    const pickUnit = as(db, { userId: null }, (tx) =>
      tx.query("select public.create_booking_hold($1, $2, $3, $4, 1, 0, $5::jsonb, 'website', null, '[]'::jsonb, '', $6)", [typeId, planId, day(650), day(652), JSON.stringify(guest(19)), units[0]]),
    )
    expect(await rejects(pickUnit)).toBe(true)
  })

  it('lets a receptionist create a front-desk booking and see reservations in their branch', async () => {
    const r = await as(db, { userId: receptionist }, (tx) =>
      tx.query<{ r: Hold }>("select public.create_booking_hold($1, $2, $3, $4, 1, 0, $5::jsonb, 'walk_in', null, '[]'::jsonb, '', null, 120) as r", [
        typeId, planId, day(660), day(661), JSON.stringify({ full_name: 'Walk In', phone: '0700000000' }),
      ]),
    )
    expect(r.rows[0]!.r.ok).toBe(true)
    const visible = await as(db, { userId: receptionist }, (tx) => tx.query('select id from public.reservations'))
    expect(visible.rows.length).toBeGreaterThan(0)
  })

  it('enforces valid status transitions', async () => {
    const h = await hold(670, 672, 20)
    const skip = db.query("update public.reservations set status = 'checked_in' where id = $1", [h.reservation_id])
    expect(await rejects(skip)).toBe(true)
  })
})
