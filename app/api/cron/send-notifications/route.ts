import { NextResponse } from 'next/server'
import { isCronAuthorised } from '@/lib/cron'
import { processOutbox } from '@/lib/notifications/send'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!isCronAuthorised(request)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 })
  return NextResponse.json({ ok: true, ...(await processOutbox(25)) })
}
