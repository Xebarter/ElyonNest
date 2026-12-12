import { requirePermissionPage } from '@/lib/auth/session'
import { Dashboard } from './dashboard'

export const dynamic = 'force-dynamic'

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const ctx = await requirePermissionPage('dashboard.view')
  const { denied } = await searchParams
  return <Dashboard ctx={ctx} denied={denied === '1'} />
}
