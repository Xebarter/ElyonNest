import { NextResponse } from 'next/server'
import { isCronAuthorised } from '@/lib/cron'
import { createAdminClient } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

/** Releases unpaid holds whose time ran out so the dates return to sale. */
export async function GET(request: Request) {
  if (!isCronAuthorised(request)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 })
  const { data, error } = await createAdminClient().rpc('release_expired_holds', { p_branch: null })
  if (error) return NextResponse.json({ error: 'failed' }, { status: 500 })
  return NextResponse.json({ ok: true, released: data ?? 0 })
}
