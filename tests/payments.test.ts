import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, assign, branchId, createDb, createUser, rejects, type Db } from './helpers/db'

let db: Db
let kansanga: string
let munyonyo: string
let typeId: string
let planId: string
let cashier: string
let manager: string
let otherBranchStaff: string

const day = (offset: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}

type Json = Record<string, unknown>
const service = { userId: null, role: 'service_role' as const }

async function newHold(inOff: number, n: number): Promise<{ id: string; total: number; due: number }> {
  const res = await as(db, { userId: null }, (tx) =>
    tx.query<{ r: { ok: boolean; reservation_id: string; quote: { total: number; due_now: number } } }>(
      "select public.create_booking_hold($1, $2, $3, $4, 2, 0, $5::jsonb) as r",
      [typeId, planId, day(inOff), day(inOff + 2), JSON.stringify({ full_name: `Guest ${n}`, email: `g${n}@example.test`, phone: '+256700000000' })],
    ),
  )
  const r = res.rows[0]!.r
  expect(r.ok).toBe(true)
  return { id: r.reservation_id, total: r.quote.total, due: r.quote.due_now }
}

async function startOnline(reservation: string, ref: string): Promise<{ paymentId: string; amount: number }> {
  const created = await as(db, service, (tx) => tx.query<{ r: Json }>("select public.create_online_payment($1, 'paytota') as r", [reservation]))
  const r = created.rows[0]!.r
  expect(r.ok).toBe(true)
  await as(db, service, (tx) => tx.query("select public.attach_provider_reference($1, $2, 'https://pay.example/checkout')", [r.payment_id, ref]))
  return { paymentId: r.payment_id as string, amount: Number(r.amount) }
}

const complete = (eventId: string, ref: string, status: string, amount: number) =>
  as(db, service, (tx) =>
    tx.query<{ r: Json }>("select public.complete_online_payment('paytota', $1, $2, $3, $4, 'UGX', '{}'::jsonb) as r", [eventId, ref, status, amount]),
  ).then((x) => x.rows[0]!.r)

const statusOf = async (id: string) => (await db.query<{ status: string }>('select status from public.reservations where id = $1', [id])).rows[0]!.status

beforeAll(async () => {
  db = await createDb({ upTo: '0005_payments.sql' })
  kansanga = await branchId(db, 'kansanga')
  munyonyo = await branchId(db, 'munyonyo')
  await db.query('update public.branches set published = true, tax_rate = 0, service_charge_rate = 0 where id = $1', [kansanga])
  const t = await db.query<{ id: string }>(
    "insert into public.unit_types (branch_id, slug, name, max_guests, published) values ($1, 'one-bed', 'One bedroom', 3, true) returning id",
    [kansanga],
  )
  typeId = t.rows[0]!.id
  const p = await db.query<{ id: string }>(
    "insert into public.rate_plans (branch_id, unit_type_id, code, name, nightly_rate, prepayment_percent, published) values ($1, $2, 'BAR', 'Standard', 100000, 50, true) returning id",
    [kansanga, typeId],
  )
  planId = p.rows[0]!.id
  for (const code of ['A1', 'A2', 'A3']) await db.query('insert into public.units (branch_id, unit_type_id, code) values ($1, $2, $3)', [kansanga, typeId, code])

  cashier = await createUser(db, 'cashier@example.test')
  manager = await createUser(db, 'manager@example.test')
  otherBranchStaff = await createUser(db, 'other@example.test')
  await assign(db, cashier, 'cashier', kansanga)
  await assign(db, manager, 'branch_manager', kansanga)
  await assign(db, otherBranchStaff, 'receptionist', munyonyo)
})

afterAll(async () => {
  await db.close()
})

describe('online payments (Paytota webhook path)', () => {
  it('confirms the booking once the deposit portion is paid, and issues one receipt', async () => {
    const h = await newHold(10, 1)
    expect(h.due).toBe(100000) // 50% of 200000
    const pay = await startOnline(h.id, 'purchase-1')
    expect(pay.amount).toBe(100000)

    const first = await complete('evt-1', 'purchase-1', 'succeeded', 100000)
    expect(first.outcome).toBe('succeeded')
    expect(first.confirmed).toBe(true)
    expect(await statusOf(h.id)).toBe('confirmed')

    const receipts = await db.query<{ number: string }>('select number from public.receipts where payment_id = $1', [pay.paymentId])
    expect(receipts.rows).toHaveLength(1)
    expect(receipts.rows[0]!.number).toMatch(/^KAN-\d{4}-000001$/)
  })

  it('is idempotent: replays and duplicates change nothing', async () => {
    const h = await newHold(20, 2)
    await startOnline(h.id, 'purchase-2')
    await complete('evt-2', 'purchase-2', 'succeeded', 100000)
    expect((await complete('evt-2', 'purchase-2', 'succeeded', 100000)).outcome).toBe('duplicate')
    expect((await complete('evt-2b', 'purchase-2', 'succeeded', 100000)).outcome).toBe('already_succeeded')
    const count = await db.query<{ n: string }>("select count(*) as n from public.payments where reservation_id = $1 and status = 'succeeded'", [h.id])
    expect(Number(count.rows[0]!.n)).toBe(1)
    const receipts = await db.query<{ n: string }>('select count(*) as n from public.receipts r join public.payments p on p.id = r.payment_id where p.reservation_id = $1', [h.id])
    expect(Number(receipts.rows[0]!.n)).toBe(1)
  })

  it('does not confirm when the provider reports a smaller amount', async () => {
    const h = await newHold(30, 3)
    await startOnline(h.id, 'purchase-3')
    const r = await complete('evt-3', 'purchase-3', 'succeeded', 5000)
    expect(r.outcome).toBe('mismatch')
    expect(await statusOf(h.id)).toBe('hold')
  })

  it('marks failed payments and leaves the hold open', async () => {
    const h = await newHold(40, 4)
    await startOnline(h.id, 'purchase-4')
    expect((await complete('evt-4', 'purchase-4', 'failed', 0)).outcome).toBe('failed')
    expect(await statusOf(h.id)).toBe('hold')
  })

  it('ignores notifications for payments it does not know', async () => {
    expect((await complete('evt-x', 'no-such-purchase', 'succeeded', 1)).outcome).toBe('unknown_payment')
  })

  it('keeps money received after the dates were re-sold and flags it for refund', async () => {
    const h = await newHold(50, 5)
    await startOnline(h.id, 'purchase-5')
    await db.query("update public.reservations set hold_expires_at = now() - interval '1 minute' where id = $1", [h.id])
    await db.query('select public.release_expired_holds($1)', [kansanga])
    // Fill every unit for those dates so the late payment cannot revive the hold.
    for (let i = 0; i < 3; i++) await newHold(50, 100 + i)
    const r = await complete('evt-5', 'purchase-5', 'succeeded', 100000)
    expect(r.outcome).toBe('paid_but_unavailable')
    const pay = await db.query<{ status: string; flag: string }>("select status, flag from public.payments where provider_reference = 'purchase-5'")
    expect(pay.rows[0]).toEqual({ status: 'succeeded', flag: 'paid_but_dates_unavailable' })
    expect(await statusOf(h.id)).toBe('expired')
  })

  it('reuses a recent identical checkout instead of creating another', async () => {
    const h = await newHold(60, 6)
    const first = await startOnline(h.id, 'purchase-6')
    const again = await as(db, service, (tx) => tx.query<{ r: Json }>("select public.create_online_payment($1, 'paytota') as r", [h.id]))
    expect(again.rows[0]!.r.reused).toBe(true)
    expect(again.rows[0]!.r.payment_id).toBe(first.paymentId)
  })

  it('cannot be called by the public or by signed-in staff', async () => {
    expect(await rejects(as(db, { userId: null }, (tx) => tx.query("select public.complete_online_payment('paytota', 'e', 'r', 'succeeded', 1, 'UGX')")))).toBe(true)
    expect(await rejects(as(db, { userId: manager }, (tx) => tx.query("select public.complete_online_payment('paytota', 'e', 'r', 'succeeded', 1, 'UGX')")))).toBe(true)
    expect(await rejects(as(db, { userId: manager }, (tx) => tx.query("select public.create_online_payment($1)", [crypto.randomUUID()])))).toBe(true)
  })
})

describe('front desk payments, shifts and refunds', () => {
  let res: { id: string; total: number }

  it('requires an open shift for cash and a verified reference for mobile money', async () => {
    const h = await newHold(70, 7)
    res = h
    const noShift = as(db, { userId: cashier }, (tx) => tx.query("select public.record_payment($1, 'cash', 50000)", [h.id]))
    expect(await rejects(noShift)).toBe(true)
    const noRef = as(db, { userId: cashier }, (tx) => tx.query("select public.record_payment($1, 'mobile_money', 50000)", [h.id]))
    expect(await rejects(noRef)).toBe(true)
  })

  it('takes cash during a shift, confirms the booking and closes with the right variance', async () => {
    const shift = await as(db, { userId: cashier }, (tx) => tx.query<{ id: string }>('select public.open_shift($1, 20000) as id', [kansanga]))
    const shiftId = shift.rows[0]!.id
    expect(await rejects(as(db, { userId: cashier }, (tx) => tx.query('select public.open_shift($1, 0)', [kansanga])))).toBe(true)

    const paid = await as(db, { userId: cashier }, (tx) =>
      tx.query<{ r: { confirmed: boolean; receipt: string } }>("select public.record_payment($1, 'cash', 100000, '', 'at desk') as r", [res.id]),
    )
    expect(paid.rows[0]!.r.confirmed).toBe(true)
    expect(paid.rows[0]!.r.receipt).toMatch(/^KAN-/)
    expect(await statusOf(res.id)).toBe('confirmed')

    const closed = await as(db, { userId: cashier }, (tx) => tx.query<{ r: { expected: number; variance: number } }>('select public.close_shift($1, 119000) as r', [shiftId]))
    expect(closed.rows[0]!.r).toMatchObject({ expected: 120000, variance: -1000 })
    expect(await rejects(as(db, { userId: cashier }, (tx) => tx.query('select public.close_shift($1, 1)', [shiftId])))).toBe(true)
  })

  it('rejects payments above the balance and duplicate transaction references', async () => {
    const tooMuch = as(db, { userId: manager }, (tx) => tx.query("select public.record_payment($1, 'bank_transfer', 999999999, 'BANK-REF-1')", [res.id]))
    expect(await rejects(tooMuch)).toBe(true)

    await as(db, { userId: manager }, (tx) => tx.query("select public.record_payment($1, 'mobile_money', 40000, 'MTN-12345')", [res.id]))
    const dup = as(db, { userId: manager }, (tx) => tx.query("select public.record_payment($1, 'mobile_money', 10000, 'mtn-12345')", [res.id]))
    expect(await rejects(dup)).toBe(true)
  })

  it('tracks the balance with the balances view', async () => {
    const b = await db.query<{ total: string; paid: string; balance: string }>('select total, paid, balance from public.reservation_balances where reservation_id = $1', [res.id])
    expect(Number(b.rows[0]!.paid)).toBe(140000)
    expect(Number(b.rows[0]!.balance)).toBe(Number(b.rows[0]!.total) - 140000)
  })

  it('lets only refund-authorised staff refund, never above what was paid', async () => {
    const original = await db.query<{ id: string }>("select id from public.payments where reservation_id = $1 and method = 'mobile_money'", [res.id])
    const paymentId = original.rows[0]!.id
    expect(await rejects(as(db, { userId: cashier }, (tx) => tx.query("select public.record_refund($1, 1000, 'customer request')", [paymentId])))).toBe(true)
    expect(await rejects(as(db, { userId: manager }, (tx) => tx.query("select public.record_refund($1, 40001, 'too much')", [paymentId])))).toBe(true)
    expect(await rejects(as(db, { userId: manager }, (tx) => tx.query("select public.record_refund($1, 1000, '')", [paymentId])))).toBe(true)

    await as(db, { userId: manager }, (tx) => tx.query("select public.record_refund($1, 30000, 'guest shortened stay')", [paymentId]))
    // Only 10,000 of the original 40,000 is still refundable.
    expect(await rejects(as(db, { userId: manager }, (tx) => tx.query("select public.record_refund($1, 10001, 'again')", [paymentId])))).toBe(true)
    const b = await db.query<{ refunded: string }>('select refunded from public.reservation_balances where reservation_id = $1', [res.id])
    expect(Number(b.rows[0]!.refunded)).toBe(30000)
  })

  it('never lets a recorded payment be changed or deleted', async () => {
    expect(await rejects(db.query('update public.payments set amount = 1'))).toBe(true)
    expect(await rejects(db.query('delete from public.payments'))).toBe(true)
    expect(await rejects(db.query("update public.payments set status = 'failed' where status = 'succeeded'"))).toBe(true)
    expect(await rejects(db.query('delete from public.receipts'))).toBe(true)
  })

  it('isolates payments by branch and role', async () => {
    const otherBranch = await as(db, { userId: otherBranchStaff }, (tx) => tx.query('select id from public.payments'))
    expect(otherBranch.rows).toHaveLength(0)
    const cashierSees = await as(db, { userId: cashier }, (tx) => tx.query('select id from public.payments'))
    expect(cashierSees.rows.length).toBeGreaterThan(0)
    expect(await rejects(as(db, { userId: null }, (tx) => tx.query('select id from public.payments')))).toBe(true)
    // Inserting directly through the API is not possible.
    expect(await rejects(as(db, { userId: manager }, (tx) => tx.query("insert into public.payments (branch_id, reservation_id, kind, method, amount, currency) values ($1, $2, 'payment', 'other', 1, 'UGX')", [kansanga, res.id])))).toBe(true)
  })

  it('rejects payments for another branch’s reservation', async () => {
    expect(await rejects(as(db, { userId: otherBranchStaff }, (tx) => tx.query("select public.record_payment($1, 'other', 1000, '', '')", [res.id])))).toBe(true)
  })
})
