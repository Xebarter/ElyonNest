import { NextResponse } from 'next/server'
import { isCronAuthorised } from '@/lib/cron'
import { createAdminClient } from '@/lib/supabase/admin'
import { getPurchase, normaliseEvent, paytotaConfigured } from '@/lib/payments/paytota'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Safety net for missed webhooks: asks Paytota about checkouts that are still pending after a few minutes
 * and applies the answer through the same idempotent function the webhook uses.
 */
export async function GET(request: Request) {
  if (!isCronAuthorised(request)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 })
  if (!paytotaConfigured()) return NextResponse.json({ ok: true, checked: 0, skipped: 'not_configured' })

  const admin = createAdminClient()
  const minutes = Math.max(5, Number(process.env.PAYTOTA_RECONCILE_INTERVAL_MINUTES ?? 10) || 10)
  const { data: stale, error } = await admin.rpc('stale_pending_payments', { p_older_than_minutes: minutes })
  if (error) return NextResponse.json({ error: 'failed' }, { status: 500 })

  const rows = (stale ?? []) as { payment_id: string; provider: string; provider_reference: string }[]
  let applied = 0
  for (const row of rows) {
    if (row.provider !== 'paytota') continue
    try {
      const purchase = await getPurchase(row.provider_reference)
      const event = normaliseEvent(purchase)
      if (!event || event.status === 'ignored') continue
      const { data: pay } = await admin.from('payments').select('currency').eq('id', row.payment_id).maybeSingle()
      await admin.rpc('complete_online_payment', {
        p_provider: 'paytota',
        // Same id shape as the webhook so a late webhook is recognised as a duplicate.
        p_event_id: event.eventId,
        p_provider_reference: event.providerReference,
        p_status: event.status,
        p_amount: event.amount,
        p_currency: event.currency || (pay as { currency: string } | null)?.currency || '',
        p_payload: { source: 'reconcile', purchase } as unknown as Record<string, unknown>,
      })
      applied += 1
    } catch {
      // Leave it pending; the next run retries.
    }
  }
  return NextResponse.json({ ok: true, checked: rows.length, applied })
}
