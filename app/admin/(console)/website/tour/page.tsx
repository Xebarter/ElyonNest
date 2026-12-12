import type { Metadata } from 'next'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { TourEditor } from '@/components/tour-editor'
import type { TourSection } from '@/lib/tour'

export const metadata: Metadata = { title: 'Website stories | Elyon Nest', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default async function TourAdminPage() {
  await requirePermissionPage('content.manage')
  const supabase = await createClient()
  const [{ data: sections, error }, { data: branches }] = await Promise.all([
    supabase.from('tour_sections').select('*').order('sort_order').order('id'),
    supabase.from('branches').select('id, name').order('sort_order'),
  ])
  if (error) {
    return (
      <div className="adm-workspace">
        <p className="adm-message error">Unable to load stories: {error.message}</p>
      </div>
    )
  }
  return <TourEditor sections={(sections ?? []) as TourSection[]} branches={branches ?? []} />
}
