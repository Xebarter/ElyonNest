import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { formatMoney, formatTime } from '@/lib/public/data'
import { getReservationByToken } from '@/lib/booking/public-reservation'
import { getPaymentSummary } from '@/lib/payments/summary'
import { HoldCountdown } from './hold-countdown'
import { PayPanel } from './pay-panel'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Your reservation | Elyon Nest', robots: { index: false, follow: false } }

export default async function ReservationPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams: Promise<{ payment?: string }>
}) {
  const { token } = await params
  const { payment } = await searchParams
  const r = await getReservationByToken(token)
  if (!r) notFound()
  const summary = await getPaymentSummary(r.id)
  const balance = Math.max(0, r.total - summary.paid)
  const dueNow = Math.max(0, Math.min(balance, r.due_now - summary.paid))
  const money = (n: number) => formatMoney(n, r.currency)

  const heading =
    r.status === 'confirmed' || r.status === 'checked_in'
      ? 'You’re booked.'
      : r.status === 'hold'
        ? 'Complete your booking'
        : r.status === 'expired'
          ? 'This hold has expired'
          : r.status === 'cancelled'
            ? 'This reservation was cancelled'
            : 'Reservation'

  return (
    <>
      <section className="site-wrap site-plain-hero">
        <span className="site-kicker">Reference {r.reference}</span>
        <h1 className="site-title">{heading}</h1>
      </section>

      <section className="site-wrap site-section">
        <div className="site-two">
          <div>
            {r.status === 'hold' && r.hold_expires_at ? <HoldCountdown expiresAt={r.hold_expires_at} /> : null}
            {payment === 'return' && r.status === 'hold' ? (
              <p className="site-note">
                We are confirming your payment. This page updates automatically; if it does not, refresh in a few seconds.
              </p>
            ) : null}
            {payment === 'failed' ? <p className="site-error">Your payment was not completed. You can try again below while your apartment is still held.</p> : null}
            {payment === 'cancelled' ? <p className="site-note">You cancelled the payment. You can try again below while your apartment is still held.</p> : null}

            {r.status === 'hold' ? <PayPanel token={token} amount={dueNow} money={money(dueNow)} /> : null}

            {r.status === 'confirmed' || r.status === 'checked_in' ? (
              <div className="site-panel">
                <h3>Thank you, {r.guest.full_name.split(' ')[0]}.</h3>
                <p>
                  Your stay is confirmed. A receipt and confirmation will be sent to <strong>{r.guest.email}</strong>.
                </p>
                <p className="site-muted">
                  Bring your reference <strong>{r.reference}</strong> and a valid ID to check-in.
                </p>
                {summary.paid > 0 ? (
                  <div className="site-actions" style={{ marginTop: 0 }}>
                    <Link className="site-btn ghost" href={`/book/${token}/receipt`} target="_blank">
                      View receipt
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : null}

            {r.status === 'expired' ? (
              <div className="site-panel">
                <p>The time to pay ran out and the apartment was released.</p>
                <Link className="site-btn" href={`/book?branch=${r.branch.slug}&in=${r.check_in}&out=${r.check_out}&adults=${r.adults}&children=${r.children}`}>
                  Check availability again
                </Link>
              </div>
            ) : null}

            {r.status === 'cancelled' ? (
              <div className="site-panel">
                <p>If you think this is a mistake, please contact {r.branch.name}.</p>
              </div>
            ) : null}
          </div>

          <aside className="site-panel">
            <h3>{r.unit_type.name}</h3>
            <p className="site-muted">{r.branch.name}</p>
            <dl className="site-dl">
              <dt>Check-in</dt>
              <dd>
                {r.check_in} · from {formatTime(r.branch.check_in_time)}
              </dd>
              <dt>Check-out</dt>
              <dd>
                {r.check_out} · by {formatTime(r.branch.check_out_time)}
              </dd>
              <dt>Guests</dt>
              <dd>{r.adults + r.children}</dd>
              {r.branch.address ? (
                <>
                  <dt>Address</dt>
                  <dd>{r.branch.address}</dd>
                </>
              ) : null}
            </dl>
            <table className="site-summary-lines">
              <tbody>
                {r.lines
                  .filter((l) => l.kind !== 'room')
                  .map((l) => (
                    <tr key={l.id}>
                      <td>{l.description}</td>
                      <td>{l.amount < 0 ? `−${money(-l.amount)}` : money(l.amount)}</td>
                    </tr>
                  ))}
                <tr>
                  <td>
                    {r.nights} night{r.nights === 1 ? '' : 's'}
                  </td>
                  <td>{money(r.lines.filter((l) => l.kind === 'room').reduce((s, l) => s + l.amount, 0))}</td>
                </tr>
                <tr className="total">
                  <td>Total</td>
                  <td>{money(r.total)}</td>
                </tr>
                {summary.paid > 0 ? (
                  <tr>
                    <td>Paid</td>
                    <td>{money(summary.paid)}</td>
                  </tr>
                ) : null}
                {summary.paid > 0 ? (
                  <tr>
                    <td>Balance at the property</td>
                    <td>{money(balance)}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
            {r.security_deposit > 0 ? (
              <p className="site-muted" style={{ fontSize: 13 }}>
                A refundable security deposit of {money(r.security_deposit)} is collected at check-in.
              </p>
            ) : null}
            {r.branch.phone ? (
              <p className="site-muted" style={{ fontSize: 13 }}>
                Questions? Call {r.branch.phone}.
              </p>
            ) : null}
          </aside>
        </div>
      </section>
    </>
  )
}
