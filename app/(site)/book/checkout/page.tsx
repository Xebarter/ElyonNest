import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createPublicClient } from '@/lib/supabase/public'
import { formatMoney, formatTime, getBranch, getRatePlans, getUnitType } from '@/lib/public/data'
import { messageFor, parseCheckout } from '@/lib/booking/params'
import { getQuote } from '@/lib/booking/quote'
import { CheckoutForm } from './checkout-form'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Checkout | Elyon Nest', robots: { index: false, follow: false } }

type Raw = Record<string, string | string[] | undefined>

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<Raw> }) {
  const params = parseCheckout(await searchParams)
  if (!params) notFound()
  const branch = await getBranch(params.branch)
  if (!branch) notFound()
  const type = await getUnitType(branch.id, params.type)
  if (!type) notFound()
  const plans = await getRatePlans(type.id)
  const plan = plans.find((p) => p.id === params.plan)
  if (!plan) notFound()

  const guests = params.adults + params.children
  const supabase = createPublicClient()
  const { data: serviceRows } = await supabase
    .from('branch_services')
    .select('service_id, price, pricing_unit, service:services(name)')
    .eq('branch_id', branch.id)
    .eq('confirmed', true)
    .eq('bookable', true)
  const extras = ((serviceRows ?? []) as unknown as { service_id: string; price: number | null; pricing_unit: string; service: { name: string } | { name: string }[] | null }[])
    .map((r) => ({ id: r.service_id, price: r.price, unit: r.pricing_unit, name: (Array.isArray(r.service) ? r.service[0]?.name : r.service?.name) ?? '' }))
    .filter((e) => e.name && e.price !== null)

  const result = await getQuote({ planId: plan.id, checkIn: params.in, checkOut: params.out, guests, promo: params.promo, services: params.svc })

  const backParams = new URLSearchParams({ branch: branch.slug, in: params.in, out: params.out, adults: String(params.adults), children: String(params.children), type: type.slug })
  if (params.promo) backParams.set('promo', params.promo)

  const hidden: Record<string, string> = {
    plan: plan.id,
    in: params.in,
    out: params.out,
    adults: String(params.adults),
    children: String(params.children),
    promo: params.promo ?? '',
    svc: params.svc.join(','),
  }

  return (
    <>
      <section className="site-wrap site-plain-hero">
        <Link href={`/book?${backParams}`} className="site-kicker">
          ← Back to results
        </Link>
        <h1 className="site-title">Your reservation</h1>
      </section>

      <section className="site-wrap site-section">
        <div className="site-two">
          <div>
            <h2 className="site-h2">Guest details</h2>
            {result.error ? (
              <p className="site-error">{messageFor(result.error)}</p>
            ) : (
              <CheckoutForm hidden={hidden} holdMinutes={branch.hold_minutes} />
            )}
          </div>

          <aside className="site-panel">
            <h3>{type.name}</h3>
            <p className="site-muted">{branch.name}</p>
            <dl className="site-dl">
              <dt>Check-in</dt>
              <dd>
                {params.in} · from {formatTime(branch.check_in_time)}
              </dd>
              <dt>Check-out</dt>
              <dd>
                {params.out} · by {formatTime(branch.check_out_time)}
              </dd>
              <dt>Guests</dt>
              <dd>
                {params.adults} adult{params.adults === 1 ? '' : 's'}
                {params.children ? `, ${params.children} child${params.children === 1 ? '' : 'ren'}` : ''}
              </dd>
              <dt>Rate</dt>
              <dd>{plan.name}</dd>
            </dl>

            <form method="get" className="site-form" style={{ borderTop: '1px solid #D9CFC3', paddingTop: 14 }}>
              {Object.entries({ branch: branch.slug, type: type.slug, plan: plan.id, in: params.in, out: params.out, adults: String(params.adults), children: String(params.children) }).map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              <label>
                Promo code
                <input name="promo" defaultValue={params.promo ?? ''} maxLength={40} autoComplete="off" />
              </label>
              {extras.length ? (
                <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                  <legend className="site-kicker" style={{ marginBottom: 6 }}>Optional extras</legend>
                  {extras.map((e) => (
                    <label key={e.id} className="site-check">
                      <input type="checkbox" name="svcs" value={e.id} defaultChecked={params.svc.includes(e.id)} />
                      <span>
                        {e.name} · {formatMoney(e.price ?? 0, branch.currency)} {e.unit.replace('per_', 'per ')}
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
              <button className="site-btn ghost">Update total</button>
            </form>

            {result.quote ? (
              <>
                <table className="site-summary-lines">
                  <tbody>
                    <tr>
                      <td>
                        {result.quote.nights} night{result.quote.nights === 1 ? '' : 's'}
                      </td>
                      <td>{formatMoney(result.quote.room_total, result.quote.currency)}</td>
                    </tr>
                    {result.quote.long_stay_discount > 0 ? (
                      <tr>
                        <td>Long-stay discount</td>
                        <td>−{formatMoney(result.quote.long_stay_discount, result.quote.currency)}</td>
                      </tr>
                    ) : null}
                    {result.quote.promotion_discount > 0 ? (
                      <tr>
                        <td>Promotion</td>
                        <td>−{formatMoney(result.quote.promotion_discount, result.quote.currency)}</td>
                      </tr>
                    ) : null}
                    {result.quote.services_total > 0 ? (
                      <tr>
                        <td>Extras</td>
                        <td>{formatMoney(result.quote.services_total, result.quote.currency)}</td>
                      </tr>
                    ) : null}
                    {result.quote.service_charge > 0 ? (
                      <tr>
                        <td>Service charge</td>
                        <td>{formatMoney(result.quote.service_charge, result.quote.currency)}</td>
                      </tr>
                    ) : null}
                    {result.quote.tax > 0 ? (
                      <tr>
                        <td>Tax</td>
                        <td>{formatMoney(result.quote.tax, result.quote.currency)}</td>
                      </tr>
                    ) : null}
                    <tr className="total">
                      <td>Total</td>
                      <td>{formatMoney(result.quote.total, result.quote.currency)}</td>
                    </tr>
                  </tbody>
                </table>
                {result.quote.due_now < result.quote.total ? (
                  <p className="site-note">
                    Due now: <strong>{formatMoney(result.quote.due_now, result.quote.currency)}</strong>. The balance is paid at the property.
                  </p>
                ) : null}
                {result.quote.security_deposit > 0 ? (
                  <p className="site-muted" style={{ fontSize: 13 }}>
                    A refundable security deposit of {formatMoney(result.quote.security_deposit, result.quote.currency)} is collected at check-in.
                  </p>
                ) : null}
                <p className="site-muted" style={{ fontSize: 13 }}>
                  {plan.refundable ? 'Refundable.' : 'Non-refundable.'} {plan.cancellation_policy}
                </p>
              </>
            ) : null}
          </aside>
        </div>
      </section>
    </>
  )
}
