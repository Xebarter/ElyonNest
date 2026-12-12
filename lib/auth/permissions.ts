/**
 * Role and permission model. This file drives UI gating only.
 * Row Level Security in Postgres (`public.role_permissions` + `public.has_permission`)
 * is the enforcement layer; supabase/0002_identity.sql seeds the same matrix and
 * tests/permissions-sync.test.ts fails if the two drift apart.
 */

export const ROLES = [
  'super_admin',
  'owner',
  'branch_manager',
  'receptionist',
  'accountant',
  'cashier',
  'housekeeping',
  'maintenance',
  'reservations_officer',
] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super administrator',
  owner: 'Owner',
  branch_manager: 'Branch manager',
  receptionist: 'Receptionist',
  accountant: 'Accountant',
  cashier: 'Cashier',
  housekeeping: 'Housekeeping',
  maintenance: 'Maintenance',
  reservations_officer: 'Reservations officer',
}

export const PERMISSIONS = [
  'dashboard.view',
  'property.manage',
  'amenities.manage',
  'rates.manage',
  'content.manage',
  'staff.manage',
  'settings.manage',
  'audit.view',
  'reservations.view',
  'reservations.manage',
  'checkin.manage',
  'guests.manage',
  'payments.view',
  'payments.record',
  'payments.refund',
  'pos.use',
  'shifts.manage',
  'reports.view',
  'housekeeping.manage',
  'maintenance.manage',
] as const
export type Permission = (typeof PERMISSIONS)[number]

const ALL: readonly Permission[] = PERMISSIONS

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  super_admin: ALL,
  owner: ALL,
  branch_manager: [
    'dashboard.view',
    'property.manage',
    'amenities.manage',
    'rates.manage',
    'content.manage',
    'audit.view',
    'reservations.view',
    'reservations.manage',
    'checkin.manage',
    'guests.manage',
    'payments.view',
    'payments.record',
    'payments.refund',
    'pos.use',
    'shifts.manage',
    'reports.view',
    'housekeeping.manage',
    'maintenance.manage',
  ],
  receptionist: [
    'dashboard.view',
    'reservations.view',
    'reservations.manage',
    'checkin.manage',
    'guests.manage',
    'payments.view',
    'payments.record',
    'pos.use',
    'housekeeping.manage',
  ],
  accountant: [
    'dashboard.view',
    'reservations.view',
    'guests.manage',
    'payments.view',
    'payments.record',
    'payments.refund',
    'shifts.manage',
    'reports.view',
    'audit.view',
  ],
  cashier: ['dashboard.view', 'reservations.view', 'payments.view', 'payments.record', 'pos.use'],
  housekeeping: ['dashboard.view', 'housekeeping.manage'],
  maintenance: ['dashboard.view', 'maintenance.manage'],
  reservations_officer: [
    'dashboard.view',
    'reservations.view',
    'reservations.manage',
    'checkin.manage',
    'guests.manage',
    'payments.view',
  ],
}

export type Assignment = {
  id: string
  user_id: string
  branch_id: string | null
  role: Role
  active: boolean
}

/** True when the role grants the permission (ignores branch scope). */
export function roleHas(role: Role, permission: Permission) {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false
}

/**
 * Branch-aware check. A head-office assignment (branch_id null) applies to every branch.
 * With no branch given, any assignment that grants the permission is enough
 * (used for navigation); data access is still re-checked per branch by RLS.
 */
export function can(assignments: readonly Assignment[], permission: Permission, branchId?: string | null) {
  return assignments.some((a) => {
    if (!a.active || !roleHas(a.role, permission)) return false
    if (a.branch_id === null) return true
    return branchId ? a.branch_id === branchId : true
  })
}

/** Branch ids the user may use for a permission; null means every branch (head office). */
export function branchScope(assignments: readonly Assignment[], permission: Permission): string[] | null {
  const granting = assignments.filter((a) => a.active && roleHas(a.role, permission))
  if (granting.some((a) => a.branch_id === null)) return null
  return [...new Set(granting.map((a) => a.branch_id as string))]
}
