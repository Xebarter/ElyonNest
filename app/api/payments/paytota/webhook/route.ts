import { NextResponse, after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { processOutbox } from '@/lib/notifications/send'
import { normaliseEvent, verifyWebhook, type PaytotaPurchase } from '@/lib/payments/paytota'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Paytota success/failure callback. Authenticity comes only from the RSA signature over the raw body;
 * processing is idempotent through the unique (provider, event_id) row written by complete_online_payment.
 */
export async function POST(request: Request) {
  const raw = await request.text()
  if (raw.length > 200_000) return NextResponse.json({ error: 'too_large' }, { status: 413 })

  const signature = request.headers.get('x-signature')
  if (!(await verifyWebhook(raw, signature))) {
    return NextResponse.json({ error: 'invalid_signature' }, { status: 401 })
  }

  let payload: PaytotaPurchase
  try {
    payload = JSON.parse(raw) as PaytotaPurchase
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 })
  }
  const event = normaliseEvent(payload)
  if (!event) return NextResponse.json({ error: 'invalid_payload' }, { status: 400 })

  const admin = createAdminClient()
  let currency = event.currency
  if (!currency) {
    const { data } = await admin.from('payments').select('currency').eq('provider', 'paytota').eq('provider_reference', event.providerReference).maybeSingle()
    currency = (data as { currency: string } | null)?.currency ?? ''
  }

  const { data, error } = await admin.rpc('complete_online_payment', {
    p_provider: 'paytota',
    p_event_id: event.eventId,
    p_provider_reference: event.providerReference,
    p_status: event.status,
    p_amount: event.amount,
    p_currency: currency,
    p_payload: payload as unknown as Record<string, unknown>,
  })
  // A 5xx makes Paytota retry; duplicates and unknown payments are acknowledged so they stop retrying.
  if (error) return NextResponse.json({ error: 'processing_failed' }, { status: 500 })
  // Send the confirmation email after responding so Paytota is not kept waiting.
  after(() => processOutbox().catch(() => undefined))
  return NextResponse.json({ ok: true, outcome: (data as { outcome?: string } | null)?.outcome ?? 'processed' })
}
