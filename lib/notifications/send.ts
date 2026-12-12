import { createAdminClient } from '@/lib/supabase/admin'
import { siteUrl } from '@/lib/public/data'

type Outbox = {
  id: string
  reservation_id: string
  to_email: string
  subject: string
  body: string
  attempts: number
  kind: string
  branch: { email: string } | null
  reservation: { public_token: string } | null
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function notificationsConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.NOTIFY_EMAIL_FROM)
}

/**
 * Delivers queued guest emails through Resend. Safe to call from anywhere, any number of times:
 * rows are claimed by status, each is sent at most once, and failures are retried up to five times.
 * Nothing is sent unless both RESEND_API_KEY and NOTIFY_EMAIL_FROM are set for this property.
 */
export async function processOutbox(limit = 10): Promise<{ sent: number; failed: number; skipped?: string }> {
  if (!notificationsConfigured()) return { sent: 0, failed: 0, skipped: 'not_configured' }
  const admin = createAdminClient()
  const { data } = await admin
    .from('notifications')
    .select('id, reservation_id, to_email, subject, body, attempts, kind, branch:branches(email), reservation:reservations(public_token)')
    .eq('status', 'pending')
    .lt('attempts', 5)
    .order('created_at')
    .limit(limit)
  const rows = (data ?? []) as unknown as Outbox[]
  let sent = 0
  let failed = 0

  for (const row of rows) {
    const link = row.reservation?.public_token ? `${siteUrl()}/book/${row.reservation.public_token}` : ''
    const text = link ? `${row.body}\n\nView your booking and receipt: ${link}` : row.body
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#292124">${escapeHtml(row.body).replace(/\n/g, '<br>')}${
      link ? `<p><a href="${link}" style="color:#671E29">View your booking and receipt</a></p>` : ''
    }</div>`
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.NOTIFY_EMAIL_FROM,
          to: [row.to_email],
          subject: row.subject,
          text,
          html,
          ...(row.branch?.email ? { reply_to: row.branch.email } : {}),
        }),
        signal: AbortSignal.timeout(15_000),
      })
      if (!res.ok) throw new Error(`Resend responded ${res.status}`)
      await admin.from('notifications').update({ status: 'sent', sent_at: new Date().toISOString(), attempts: row.attempts + 1, last_error: '' }).eq('id', row.id)
      sent += 1
    } catch (error) {
      const attempts = row.attempts + 1
      await admin
        .from('notifications')
        .update({ attempts, status: attempts >= 5 ? 'failed' : 'pending', last_error: String((error as Error).message).slice(0, 300) })
        .eq('id', row.id)
      failed += 1
    }
  }
  return { sent, failed }
}
