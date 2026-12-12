import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, assign, branchId, createDb, createUser, type Db } from './helpers/db'

let db: Db
let kansanga: string
let munyonyo: string
let kanManager: string
let munManager: string
let owner: string
let reservationId: string

const day = (offset: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
const service = { userId: null, role: 'service_role' as const }

beforeAll(async () => {
  db = await createDb()
  kansanga = await branchId(db, 'kansanga')
  munyonyo = await branchId(db, 'munyonyo')
  await db.query('update public.branches set published = true, tax_rate = 0, service_charge_rate = 0 where id in ($1, $2)', [kansanga, munyonyo])

  for (const [branch, slug] of [[kansanga, 'kan'], [munyonyo, 'mun']] as const) {
    const t = await db.query<{ id: string }>(
      "insert into public.unit_types (branch_id, slug, name, max_guests, published) values ($1, $2, 'Studio', 2, true) returning id",
      [branch, `studio-${slug}`],
    )
    await db.query(
      "insert into public.rate_plans (branch_id, unit_type_id, code, name, nightly_rate, prepayment_percent, published) values ($1, $2, 'BAR', 'Standard', 100000, 0, true)",
      [branch, t.rows[0]!.id],
    )
    for (const code of ['1', '2']) await db.query('insert into public.units (branch_id, unit_type_id, code) values ($1, $2, $3)', [branch, t.rows[0]!.id, code])
  }

  kanManager = await createUser(db, 'kan-manager@example.test')
  munManager = await createUser(db, 'mun-manager@example.test')
  owner = await createUser(db, 'owner@example.test')
  await assign(db, kanManager, 'branch_manager', kansanga)
  await assign(db, munManager, 'branch_manager', munyonyo)
  await assign(db, owner, 'owner', null)

  // One two-night booking at Kansanga, fully paid by cash recorded by the manager.
  const type = await db.query<{ id: string }>("select id from public.unit_types where branch_id = $1", [kansanga])
  const plan = await db.query<{ id: string }>('select id from public.rate_plans where branch_id = $1', [kansanga])
  const held = await as(db, { userId: null }, (tx) =>
    tx.query<{ r: { reservation_id: string } }>('select public.create_booking_hold($1, $2, $3, $4, 2, 0, $5::jsonb) as r', [
      type.rows[0]!.id,
      plan.rows[0]!.id,
      day(1),
      day(3),
      JSON.stringify({ full_name: 'Ada Guest', email: 'ada@example.test', phone: '+256700000001' }),
    ]),
  )
  reservationId = held.rows[0]!.r.reservation_id
  await as(db, { userId: kanManager }, async (tx) => {
    await tx.query('select public.open_shift($1, 0)', [kansanga])
    await tx.query("select public.record_payment($1, 'cash', 200000)", [reservationId])
  })
})

afterAll(async () => {
  await db.close()
})

describe('report_daily', () => {
  it('reports occupancy, net room revenue and cash collected for the manager’s branch', async () => {
    const res = await as(db, { userId: kanManager }, (tx) =>
      tx.query<{ day: string; available: number; sold: number; room_revenue: string; collected: string }>(
        'select day::text as day, available, sold, room_revenue::text, collected::text from public.report_daily($1, $2, $3)',
        [kansanga, day(0), day(4)],
      ),
    )
    expect(res.rows).toHaveLength(5)
    expect(res.rows.every((r) => r.available === 2)).toBe(true)
    const sold = Object.fromEntries(res.rows.map((r) => [r.day, r.sold]))
    expect(sold[day(0)]).toBe(0)
    expect(sold[day(1)]).toBe(1)
    expect(sold[day(2)]).toBe(1)
    expect(sold[day(3)]).toBe(0) // check-out day is not a sold night
    expect(res.rows.filter((r) => r.sold > 0).reduce((s, r) => s + Number(r.room_revenue), 0)).toBe(200000)
    expect(res.rows.reduce((s, r) => s + Number(r.collected), 0)).toBe(200000)
  })

  it('never leaks another branch, even when the branch filter is omitted', async () => {
    const res = await as(db, { userId: munManager }, (tx) =>
      tx.query<{ available: number; sold: number; room_revenue: string; collected: string }>(
        'select available, sold, room_revenue::text, collected::text from public.report_daily(null, $1, $2)',
        [day(0), day(4)],
      ),
    )
    expect(res.rows.every((r) => r.available === 2)).toBe(true) // Munyonyo's two units only
    expect(res.rows.every((r) => r.sold === 0 && Number(r.room_revenue) === 0 && Number(r.collected) === 0)).toBe(true)
  })

  it('lets head office see every branch together', async () => {
    const res = await as(db, { userId: owner }, (tx) =>
      tx.query<{ available: number; sold: number }>('select available, sold from public.report_daily(null, $1, $2)', [day(0), day(0)]),
    )
    expect(res.rows[0]!.available).toBe(4)
  })

  it('returns nothing useful to anonymous callers', async () => {
    const denied = await as(db, { userId: null }, (tx) => tx.query('select * from public.report_daily(null, $1, $2)', [day(0), day(1)])).then(
      () => false,
      () => true,
    )
    expect(denied).toBe(true)
  })

  it('rejects absurd date ranges', async () => {
    const bad = await as(db, { userId: owner }, (tx) => tx.query('select * from public.report_daily(null, $1, $2)', [day(0), day(900)])).then(
      () => false,
      () => true,
    )
    expect(bad).toBe(true)
  })
})

describe('email outbox', () => {
  it('queued one confirmation when the booking was confirmed by payment', async () => {
    const rows = await db.query<{ kind: string; to_email: string; status: string; subject: string }>(
      'select kind, to_email, status, subject from public.notifications where reservation_id = $1',
      [reservationId],
    )
    expect(rows.rows).toHaveLength(1)
    expect(rows.rows[0]).toMatchObject({ kind: 'booking_confirmed', to_email: 'ada@example.test', status: 'pending' })
    expect(rows.rows[0]!.subject).toContain('confirmed')
  })

  it('queues a cancellation notice only for confirmed bookings, once', async () => {
    await as(db, { userId: kanManager }, (tx) => tx.query("update public.reservations set status = 'cancelled', cancel_reason = 'test' where id = $1", [reservationId]))
    const rows = await db.query<{ kind: string }>('select kind from public.notifications where reservation_id = $1 order by kind', [reservationId])
    expect(rows.rows.map((r) => r.kind)).toEqual(['booking_cancelled', 'booking_confirmed'])
  })

  it('is invisible to the public and to other branches', async () => {
    const anon = await as(db, { userId: null }, (tx) => tx.query('select * from public.notifications')).then(
      () => 'allowed',
      () => 'denied',
    )
    expect(anon).toBe('denied')
    const other = await as(db, { userId: munManager }, (tx) => tx.query('select * from public.notifications'))
    expect(other.rows).toHaveLength(0)
  })

  it('is writable only by the server', async () => {
    const attempt = await as(db, { userId: kanManager }, (tx) =>
      tx.query("update public.notifications set status = 'sent' where reservation_id = $1", [reservationId]),
    ).then(
      () => 'allowed',
      () => 'denied',
    )
    expect(attempt).toBe('denied')
    const ok = await as(db, service, (tx) => tx.query("update public.notifications set status = 'sent', sent_at = now() where reservation_id = $1", [reservationId]))
    expect(ok.affectedRows).toBeGreaterThan(0)
  })
})
