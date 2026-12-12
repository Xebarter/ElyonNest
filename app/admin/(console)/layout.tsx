import type { Metadata } from 'next'
import { requireStaffPage } from '@/lib/auth/session'
import { can, ROLE_LABELS } from '@/lib/auth/permissions'
import { NAV } from '@/lib/admin/nav'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { signOut } from '@/lib/auth/actions'
import { AdminBrand } from '../admin-brand'
import { NavLinks } from './nav-links'
import { BranchSwitcher } from './branch-switcher'
import '../admin.css'

export const metadata: Metadata = { title: 'Console | Elyon Nest', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireStaffPage()
  const branches = await listAccessibleBranches()
  const activeId = await getActiveBranchId(ctx, branches)
  const headOffice = ctx.assignments.some((a) => a.branch_id === null)

  const groups = NAV.map((group) => ({
    ...group,
    items: group.items.filter((item) => can(ctx.assignments, item.permission)),
  })).filter((group) => group.items.length > 0)

  const roles = [...new Set(ctx.assignments.map((a) => ROLE_LABELS[a.role]))].join(', ')

  const initials =
    ctx.fullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'U'

  return (
    <div className="adm-shell">
      <aside className="adm-sidebar">
        <AdminBrand />
        <NavLinks groups={groups} />
        <div className="adm-side-foot">
          <div className="adm-user">
            <span className="adm-avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="adm-user-text">
              <strong>{ctx.fullName}</strong>
              <small>{roles}</small>
            </span>
          </div>
          <div className="adm-side-links">
            <a href="/" target="_blank" rel="noreferrer">
              View public site ↗
            </a>
            <form action={signOut}>
              <button type="submit">Sign out</button>
            </form>
          </div>
        </div>
      </aside>
      <div className="adm-main">
        <header className="adm-topbar">
          <BranchSwitcher branches={branches} activeId={activeId} allowAll={headOffice} />
          <span className="adm-muted">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Kampala' })}</span>
        </header>
        {children}
      </div>
    </div>
  )
}
