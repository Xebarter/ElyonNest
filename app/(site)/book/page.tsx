import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { createPublicClient } from '@/lib/supabase/public'
import { formatMoney, getBranches, getRatePlans, getUnitTypes, type PublicBranch, type PublicUnitType } from '@/lib/public/data'
import { addDays, messageFor, nightsBetween, parseSearch, todayKampala, type SearchParams } from '@/lib/booking/params'
import { getQuote, type Quote } from '@/lib/booking/quote'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Book a stay | Elyon Nest',
  description: 'Check live availability and book your Elyon Nest apartment in Kampala.',
  alternates: { canonical: '/book' },
}

type Raw = Record<string, string | string[] | undefined>

export default async function BookPage({ searchParams }: { searchParams: Promise<Raw> }) {
  const raw = await searchParams
  const branches = await getBranches()
  const today = todayKampala()
  const search = parseSearch(raw)
  const branch = branches.find((b) => b.slug === (typeof raw.branch === 'string' ? raw.branch : search?.branch)) ?? null
  const rawDatesGiven = typeof raw.in === 'string' && typeof raw.out === 'string'

  return (
    <>
      <section className="site-wrap site-plain-hero">
        <span className="site-kicker">Reservations</span>
        <h1 className="site-title">Book your stay</h1>
        <p className="site-lede">Choose your dates to see what is available right now, with the full price shown before you pay.</p>
      </section>

      <section className="site-wrap">
        <form method="get" className="site-search">
          <label>
            Location
            <select name="branch" defaultValue={branch?.slug ?? ''} required>
              <option value="" disabled>
                Choose a location
              </option>
              {branches.map((b) => (
                <option key={b.id} value={b.slug}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Check-in
            <input type="date" name="in" min={today} defaultValue={search?.in ?? (typeof raw.in === 'string' ? raw.in : '')} required />
          </label>
          <label>
            Check-out
            <input type="date" name="out" min={addDays(today, 1)} defaultValue={search?.out ?? (typeof raw.out === 'string' ? raw.out : '')} required />
          </label>
          <label>
            Adults
            <input type="number" name="adults" min={1} max={6} defaultValue={search?.adults ?? 2} required />
          </label>
          <label>
            Children
            <input type="number" name="children" min={0} max={5} defaultValue={search?.children ?? 0} />
          </label>
          <label>
            Promo code
            <input type="text" name="promo" maxLength={40} defaultValue={search?.promo ?? ''} autoComplete="off" />
          </label>
          {typeof raw.type === 'string' ? <input type="hidden" name="type" value={raw.type} /> : null}
          <button className="site-btn">Check availability</button>
        </form>
      </section>

      <section className="site-wrap site-section">
        {branches.length === 0 ? (
          <p className="site-muted">Online booking will open soon. Please contact us to reserve.</p>
        ) : !search || !branch ? (
          rawDatesGiven ? (
            <p className="site-note">Please check your dates: check-in cannot be in the past, check-out must be after check-in and the party must fit within 6 guests.</p>
          ) : (
            <p className="site-muted">Select a location and your dates above.</p>
          )
        ) : (
          <Results branch={branch} search={search} />
        )}
      </section>
    </>
  )
}

async function Results({ branch, search }: { branch: PublicBranch; search: SearchParams }) {
  const guests = search.adults + search.children
  const supabase = createPublicClient()
  const { data, error } = await supabase.rpc('search_availability', {
    p_branch: branch.id,
    p_check_in: search.in,
    p_check_out: search.out,
    p_guests: guests,
  })
  if (error) return <p className="site-note">We could not check availability just now. Please try again in a moment.</p>

  const free = new Map(((data ?? []) as { unit_type_id: string; available: number }[]).map((r) => [r.unit_type_id, r.available]))
  const allTypes = await getUnitTypes(branch.id)
  const types = allTypes.filter((t) => free.has(t.id) && (!search.type || t.slug === search.type))
  const nights = nightsBetween(search.in, search.out)

  if (types.length === 0) {
    return (
      <div>
        <p className="site-note">
          Nothing is available at {branch.name} for {search.in} to {search.out} for {guests} {guests === 1 ? 'guest' : 'guests'}. Try different dates
          {search.type ? (
            <>
              {' '}
              or{' '}
              <Link href={`/book?${new URLSearchParams({ branch: branch.slug, in: search.in, out: search.out, adults: String(search.adults), children: String(search.children) })}`}>
                see every apartment type
              </Link>
            </>
          ) : null}
          , or <Link href="/contact">contact us</Link>.
        </p>
      </div>
    )
  }

  return (
    <div className="site-results">
      <p className="site-muted">
        {nights} {nights === 1 ? 'night' : 'nights'} · {guests} {guests === 1 ? 'guest' : 'guests'} · {branch.name}
      </p>
      {types.map((type) => (
        <TypeResult key={type.id} branch={branch} type={type} search={search} left={free.get(type.id) ?? 0} />
      ))}
    </div>
  )
}

async function TypeResult({ branch, type, search, left }: { branch: PublicBranch; type: PublicUnitType; search: SearchParams; left: number }) {
  const plans = await getRatePlans(type.id)
  const guests = search.adults + search.children
  const priced = await Promise.all(
    plans.map(async (plan) => ({
      plan,
      result: await getQuote({ planId: plan.id, checkIn: search.in, checkOut: search.out, guests, promo: search.promo }),
    })),
  )

  return (
    <article className="site-result">
      <div className="site-result-media">
        {type.cover_url ? <Image src={type.cover_url} alt={type.cover_alt || type.name} fill sizes="(max-width: 860px) 100vw, 280px" /> : null}
      </div>
      <div className="site-result-body">
        <h2>
          <Link href={`/stay/${branch.slug}/${type.slug}`}>{type.name}</Link>
        </h2>
        <div className="site-facts">
          <span>Up to {type.max_guests} guests</span>
          <span>{type.bedrooms} bedroom{type.bedrooms === 1 ? '' : 's'}</span>
          {left <= 2 ? <span style={{ color: '#671E29', fontWeight: 700 }}>Only {left} left for your dates</span> : null}
        </div>
        {type.summary ? <p className="site-muted">{type.summary}</p> : null}

        <div className="site-offers">
          {priced.map(({ plan, result }) => (
            <OfferRow key={plan.id} branch={branch} type={type} planId={plan.id} planName={plan.name} refundable={plan.refundable} search={search} result={result} />
          ))}
        </div>
      </div>
    </article>
  )
}

function OfferRow({
  branch,
  type,
  planId,
  planName,
  refundable,
  search,
  result,
}: {
  branch: PublicBranch
  type: PublicUnitType
  planId: string
  planName: string
  refundable: boolean
  search: SearchParams
  result: { quote: Quote; error?: undefined } | { error: string; quote?: undefined }
}) {
  if (!result.quote) {
    return (
      <div className="site-offer unavailable">
        <div>
          <strong>{planName}</strong>
          <div className="site-muted">{messageFor(result.error ?? 'unavailable')}</div>
        </div>
      </div>
    )
  }
  const q = result.quote
  const params = new URLSearchParams({
    branch: branch.slug,
    type: type.slug,
    plan: planId,
    in: search.in,
    out: search.out,
    adults: String(search.adults),
    children: String(search.children),
  })
  if (search.promo) params.set('promo', search.promo)
  return (
    <div className="site-offer">
      <div>
        <strong>{planName}</strong>
        <div className="site-muted">{refundable ? 'Refundable' : 'Non-refundable'}</div>
        {q.promotion_discount > 0 ? <div className="site-muted">Includes promotion: −{formatMoney(q.promotion_discount, q.currency)}</div> : null}
      </div>
      <div className="site-offer-price">
        <strong className="amount">{formatMoney(q.total, q.currency)}</strong>
        <span className="site-muted">total for {q.nights} {q.nights === 1 ? 'night' : 'nights'}</span>
      </div>
      <Link href={`/book/checkout?${params}`} className="site-btn">
        Reserve
      </Link>
    </div>
  )
}
