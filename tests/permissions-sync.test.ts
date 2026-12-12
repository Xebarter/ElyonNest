import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ROLE_PERMISSIONS, ROLES, PERMISSIONS, can, type Assignment, type Role } from '@/lib/auth/permissions'

function sqlPairs(): Set<string> {
  const sql = readFileSync(new URL('../supabase/0002_identity.sql', import.meta.url), 'utf8')
  const block = sql.slice(sql.indexOf('-- ROLE_PERMISSIONS_BEGIN'), sql.indexOf('-- ROLE_PERMISSIONS_END'))
  return new Set([...block.matchAll(/\('([a-z_]+)',\s*'([a-z_.]+)'\)/g)].map((m) => `${m[1]}:${m[2]}`))
}

const asg = (role: Role, branch_id: string | null): Assignment => ({ id: 'a', user_id: 'u', role, branch_id, active: true })

describe('role permission matrix', () => {
  it('SQL seed matches the TypeScript matrix exactly', () => {
    const ts = new Set(Object.entries(ROLE_PERMISSIONS).flatMap(([role, perms]) => perms.map((p) => `${role}:${p}`)))
    expect(sqlPairs()).toEqual(ts)
  })

  it('only references known roles and permissions', () => {
    for (const [role, perms] of Object.entries(ROLE_PERMISSIONS)) {
      expect(ROLES).toContain(role)
      for (const p of perms) expect(PERMISSIONS).toContain(p)
    }
  })

  it('branch-scoped assignments never grant access to another branch', () => {
    const a = [asg('receptionist', 'branch-a')]
    expect(can(a, 'reservations.manage', 'branch-a')).toBe(true)
    expect(can(a, 'reservations.manage', 'branch-b')).toBe(false)
  })

  it('cashiers cannot refund or manage staff', () => {
    const c = [asg('cashier', 'x')]
    expect(can(c, 'payments.refund', 'x')).toBe(false)
    expect(can(c, 'staff.manage', 'x')).toBe(false)
    expect(can(c, 'pos.use', 'x')).toBe(true)
  })

  it('head office super admin can act on every branch', () => {
    const s = [asg('super_admin', null)]
    expect(can(s, 'staff.manage', 'any-branch')).toBe(true)
  })
})
