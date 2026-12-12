import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { RESOURCES, buildSchema, normaliseInput } from '@/lib/admin/resources'
import { createDb, type Db } from './helpers/db'

let db: Db

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co'
  db = await createDb()
})
afterAll(async () => {
  await db.close()
})

describe('admin resource definitions', () => {
  it('have unique keys and paths', () => {
    expect(new Set(RESOURCES.map((r) => r.key)).size).toBe(RESOURCES.length)
    expect(new Set(RESOURCES.map((r) => r.path)).size).toBe(RESOURCES.length)
    for (const r of RESOURCES) expect(r.path).toBe(`/admin/${r.key}`)
  })

  it('only reference real columns', async () => {
    for (const r of RESOURCES) {
      const cols = await db.query<{ column_name: string }>(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1",
        [r.table],
      )
      const names = new Set(cols.rows.map((c) => c.column_name))
      expect(names.size, `${r.table} exists`).toBeGreaterThan(0)
      for (const f of r.fields) expect(names.has(f.name), `${r.table}.${f.name}`).toBe(true)
      if (r.branch === 'required' || r.branch === 'optional') expect(names.has('branch_id')).toBe(true)
      for (const o of r.order) expect(names.has(o.column), `${r.table} order ${o.column}`).toBe(true)
      for (const f of r.fields) {
        if (f.type === 'ref') {
          const ref = await db.query<{ column_name: string }>(
            "select column_name from information_schema.columns where table_schema = 'public' and table_name = $1",
            [f.ref!.table],
          )
          const refNames = new Set(ref.rows.map((c) => c.column_name))
          expect(refNames.has(f.ref!.label), `${f.ref!.table}.${f.ref!.label}`).toBe(true)
          if (f.ref!.branchScoped) expect(refNames.has('branch_id')).toBe(true)
        }
      }
    }
  })

  it('accept a valid new unit type and reject more than six guests', () => {
    const r = RESOURCES.find((x) => x.key === 'unit-types')!
    const base = {
      name: 'Two bedroom',
      slug: 'two-bedroom',
      summary: '',
      description: '',
      bedrooms: 2,
      bathrooms: 2,
      max_guests: 4,
      size_sqm: null,
      bed_configuration: '',
      cover_url: '',
      cover_alt: '',
      sort_order: 0,
      published: false,
      active: true,
      branch_id: '3f0f3f6a-1f2b-4c4d-8f6e-2a7d7d0b9c11',
    }
    expect(buildSchema(r).safeParse(normaliseInput(r, base)).success).toBe(true)
    expect(buildSchema(r).safeParse(normaliseInput(r, { ...base, max_guests: 7 })).success).toBe(false)
  })

  it('treat empty optional inputs as null and reject unknown keys', () => {
    const r = RESOURCES.find((x) => x.key === 'promotions')!
    const out = normaliseInput(r, { code: '', max_uses: '' })
    expect(out.code).toBeNull()
    expect(out.max_uses).toBeNull()
    expect(buildSchema(r).safeParse({ ...out, evil: 1 }).success).toBe(false)
  })

  it('only accept photos uploaded to our own storage', () => {
    const r = RESOURCES.find((x) => x.key === 'photos')!
    const schema = buildSchema(r)
    const base = { alt: 'Living room', unit_type_id: null, sort_order: 0, published: true, branch_id: '3f0f3f6a-1f2b-4c4d-8f6e-2a7d7d0b9c11' }
    expect(schema.safeParse({ ...base, url: 'https://evil.example/x.jpg' }).success).toBe(false)
    expect(schema.safeParse({ ...base, url: 'https://example.supabase.co/storage/v1/object/public/tour-media/a.jpg' }).success).toBe(true)
  })
})
