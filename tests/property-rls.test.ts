import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { as, assign, branchId, createDb, createUser, rejects, type Db } from './helpers/db'

let db: Db
let kansanga: string
let munyonyo: string
let superAdmin: string
let kansangaManager: string
let kansangaReceptionist: string
let typeK: string
let typeM: string

beforeAll(async () => {
  db = await createDb({ upTo: '0003_property.sql' })
  kansanga = await branchId(db, 'kansanga')
  munyonyo = await branchId(db, 'munyonyo')
  superAdmin = await createUser(db, 'root@example.test')
  kansangaManager = await createUser(db, 'km@example.test')
  kansangaReceptionist = await createUser(db, 'kr@example.test')
  await assign(db, superAdmin, 'super_admin', null)
  await assign(db, kansangaManager, 'branch_manager', kansanga)
  await assign(db, kansangaReceptionist, 'receptionist', kansanga)

  const k = await db.query<{ id: string }>(
    "insert into public.unit_types (branch_id, slug, name, max_guests, published) values ($1, 'one-bed', 'One bedroom', 3, true) returning id",
    [kansanga],
  )
  typeK = k.rows[0]!.id
  const m = await db.query<{ id: string }>(
    "insert into public.unit_types (branch_id, slug, name, max_guests, published) values ($1, 'studio', 'Studio', 2, true) returning id",
    [munyonyo],
  )
  typeM = m.rows[0]!.id
})

afterAll(async () => {
  await db.close()
})

describe('seed data', () => {
  it('seeds only the two branches, unpublished, with no invented catalogue data', async () => {
    const branches = await db.query<{ slug: string; published: boolean }>('select slug, published from public.branches order by slug')
    expect(branches.rows).toEqual([
      { slug: 'kansanga', published: false },
      { slug: 'munyonyo', published: false },
    ])
    for (const table of ['amenities', 'services', 'rate_plans', 'testimonials', 'faqs', 'promotions']) {
      const res = await db.query<{ n: string }>(`select count(*) as n from public.${table}`)
      expect(Number(res.rows[0]!.n)).toBe(0)
    }
  })
})

describe('branch isolation', () => {
  it('branch managers write only to their own branch', async () => {
    const ok = as(db, { userId: kansangaManager }, (tx) =>
      tx.query("insert into public.buildings (branch_id, name) values ($1, 'Block A')", [kansanga]),
    )
    expect(await rejects(ok)).toBe(false)

    const crossBranch = as(db, { userId: kansangaManager }, (tx) =>
      tx.query("insert into public.buildings (branch_id, name) values ($1, 'Intruder')", [munyonyo]),
    )
    expect(await rejects(crossBranch)).toBe(true)
  })

  it('staff cannot read another branch', async () => {
    await db.query("insert into public.buildings (branch_id, name) values ($1, 'Lake Wing')", [munyonyo])
    const rows = await as(db, { userId: kansangaManager }, (tx) => tx.query<{ name: string }>('select name from public.buildings'))
    expect(rows.rows.map((r) => r.name)).toEqual(['Block A'])
  })

  it('head office sees every branch', async () => {
    const rows = await as(db, { userId: superAdmin }, (tx) => tx.query('select 1 from public.buildings'))
    expect(rows.rows.length).toBeGreaterThanOrEqual(2)
  })

  it('a receptionist can read but not change rates', async () => {
    await db.query(
      "insert into public.rate_plans (branch_id, unit_type_id, code, name, nightly_rate) values ($1, $2, 'BAR', 'Standard', 100000)",
      [kansanga, typeK],
    )
    const read = await as(db, { userId: kansangaReceptionist }, (tx) => tx.query('select id from public.rate_plans'))
    expect(read.rows).toHaveLength(1)
    // RLS filters the row out of an UPDATE rather than raising, so verify nothing changed.
    await as(db, { userId: kansangaReceptionist }, (tx) => tx.query('update public.rate_plans set nightly_rate = 1'))
    const after = await db.query<{ nightly_rate: string }>('select nightly_rate from public.rate_plans')
    expect(Number(after.rows[0]!.nightly_rate)).toBe(100000)
  })

  it('anonymous visitors cannot write anything', async () => {
    const attempt = as(db, { userId: null }, (tx) => tx.query("insert into public.faqs (question, answer) values ('q', 'a')"))
    expect(await rejects(attempt)).toBe(true)
  })
})

describe('public visibility', () => {
  it('hides unpublished branches and their content from the public', async () => {
    const types = await as(db, { userId: null }, (tx) => tx.query('select id from public.unit_types'))
    expect(types.rows).toHaveLength(0)
    const rates = await as(db, { userId: null }, (tx) => tx.query('select id from public.rate_plans'))
    expect(rates.rows).toHaveLength(0)
  })

  it('shows published content only for published branches', async () => {
    await db.query('update public.branches set published = true where id = $1', [kansanga])
    await db.query('update public.rate_plans set published = true')
    const types = await as(db, { userId: null }, (tx) => tx.query<{ id: string }>('select id from public.unit_types'))
    expect(types.rows.map((r) => r.id)).toEqual([typeK])
    const rates = await as(db, { userId: null }, (tx) => tx.query('select id from public.rate_plans'))
    expect(rates.rows).toHaveLength(1)
  })

  it('never exposes unconfirmed amenities or services', async () => {
    const amenity = await db.query<{ id: string }>("insert into public.amenities (name) values ('Rooftop pool') returning id")
    const service = await db.query<{ id: string }>("insert into public.services (name) values ('Airport pickup') returning id")
    await db.query('insert into public.branch_amenities (branch_id, amenity_id, confirmed) values ($1, $2, false)', [kansanga, amenity.rows[0]!.id])
    await db.query('insert into public.branch_services (branch_id, service_id, confirmed) values ($1, $2, false)', [kansanga, service.rows[0]!.id])

    const count = async (table: string) => (await as(db, { userId: null }, (tx) => tx.query(`select id from public.${table}`))).rows.length
    expect([await count('amenities'), await count('branch_amenities'), await count('services')]).toEqual([0, 0, 0])

    await db.query('update public.branch_amenities set confirmed = true')
    await db.query('update public.branch_services set confirmed = true')
    expect([await count('amenities'), await count('services')]).toEqual([1, 1])
  })
})

describe('integrity', () => {
  it('rejects a unit whose type belongs to another branch', async () => {
    const bad = db.query("insert into public.units (branch_id, unit_type_id, code) values ($1, $2, 'X1')", [kansanga, typeM])
    expect(await rejects(bad)).toBe(true)
  })

  it('caps unit types at six guests', async () => {
    const bad = db.query("insert into public.unit_types (branch_id, slug, name, max_guests) values ($1, 'big', 'Big', 7)", [kansanga])
    expect(await rejects(bad)).toBe(true)
  })

  it('only allows a service to be bookable when it has a price', async () => {
    const service = await db.query<{ id: string }>("insert into public.services (name) values ('Laundry') returning id")
    const bad = db.query('insert into public.branch_services (branch_id, service_id, bookable) values ($1, $2, true)', [munyonyo, service.rows[0]!.id])
    expect(await rejects(bad)).toBe(true)
  })

  it('writes an audit trail for changes', async () => {
    const res = await db.query<{ n: string }>("select count(*) as n from public.audit_log where table_name = 'buildings'")
    expect(Number(res.rows[0]!.n)).toBeGreaterThan(0)
  })

  it('does not allow removing the last super administrator', async () => {
    const bad = db.query('delete from public.staff_assignments where user_id = $1', [superAdmin])
    expect(await rejects(bad)).toBe(true)
  })
})
