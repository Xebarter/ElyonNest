import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { JsonLd } from '@/components/site/json-ld'
import {
  formatMoney,
  getBranch,
  getPhotos,
  getRatePlans,
  getUnitType,
  getUnitTypeAmenities,
  siteUrl,
} from '@/lib/public/data'
import { AvailabilityCalendar } from '@/components/site/availability-calendar'

export const revalidate = 300

type Params = Promise<{ branch: string; type: string }>

async function load(params: Params) {
  const { branch: branchSlug, type: typeSlug } = await params
  const branch = await getBranch(branchSlug)
  if (!branch) return null
  const type = await getUnitType(branch.id, typeSlug)
  if (!type) return null
  return { branch, type }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = await load(params)
  if (!found) return { title: 'Not found | Elyon Nest' }
  const { branch, type } = found
  const title = `${type.name} at ${branch.name}`
  const description = (type.summary || type.description).slice(0, 160) || `${type.name}, sleeps up to ${type.max_guests}, at ${branch.name}.`
  return {
    title,
    description,
    alternates: { canonical: `/stay/${branch.slug}/${type.slug}` },
    openGraph: { title, description, type: 'website', images: type.cover_url ? [{ url: type.cover_url, alt: type.cover_alt || type.name }] : undefined },
  }
}

export default async function UnitTypePage({ params }: { params: Params }) {
  const found = await load(params)
  if (!found) notFound()
  const { branch, type } = found

  const [rates, amenities, photos] = await Promise.all([getRatePlans(type.id), getUnitTypeAmenities(type.id), getPhotos(branch.id, type.id)])
  const gallery = [...(type.cover_url ? [{ id: 'cover', url: type.cover_url, alt: type.cover_alt || type.name }] : []), ...photos.filter((p) => p.url !== type.cover_url)]
  const lowest = rates.length ? Math.min(...rates.map((r) => r.nightly_rate)) : null

  const accommodation: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Accommodation',
    name: `${type.name} at ${branch.name}`,
    url: `${siteUrl()}/stay/${branch.slug}/${type.slug}`,
    description: type.description || type.summary || undefined,
    numberOfBedrooms: type.bedrooms,
    numberOfBathroomsTotal: Number(type.bathrooms),
    occupancy: { '@type': 'QuantitativeValue', maxValue: type.max_guests },
    ...(type.size_sqm ? { floorSize: { '@type': 'QuantitativeValue', value: Number(type.size_sqm), unitCode: 'MTK' } } : {}),
    ...(type.cover_url ? { image: type.cover_url } : {}),
    ...(lowest !== null ? { offers: { '@type': 'Offer', priceCurrency: branch.currency, price: lowest } } : {}),
  }

  return (
    <>
      <JsonLd data={accommodation} />
      <section className="site-wrap site-plain-hero">
        <Link href={`/stay/${branch.slug}`} className="site-kicker">
          ← {branch.name}
        </Link>
        <h1 className="site-title">{type.name}</h1>
        {type.summary ? <p className="site-lede">{type.summary}</p> : null}
      </section>

      {gallery.length ? (
        <section className="site-wrap">
          <div className="site-gallery">
            {gallery.map((p, i) => (
              <figure key={p.id}>
                <Image src={p.url} alt={p.alt} fill priority={i === 0} sizes="(max-width: 700px) 100vw, 33vw" />
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      <section className="site-wrap site-section">
        <div className="site-two">
          <div>
            {type.description ? (
              <>
                <h2 className="site-h2">About this apartment</h2>
                <p className="site-lede" style={{ whiteSpace: 'pre-line' }}>
                  {type.description}
                </p>
              </>
            ) : null}
            {amenities.length ? (
              <>
                <h2 className="site-h2" style={{ marginTop: 48 }}>
                  What&apos;s inside
                </h2>
                <ul className="site-list">
                  {amenities.map((a) => (
                    <li key={a.name}>{a.name}</li>
                  ))}
                </ul>
              </>
            ) : null}
            <h2 className="site-h2" style={{ marginTop: 48 }}>
              Availability
            </h2>
            <AvailabilityCalendar branchSlug={branch.slug} typeSlug={type.slug} />
          </div>

          <aside className="site-panel">
            <h3>Details</h3>
            <dl className="site-dl">
              <dt>Guests</dt>
              <dd>Up to {type.max_guests}</dd>
              <dt>Bedrooms</dt>
              <dd>{type.bedrooms}</dd>
              <dt>Bathrooms</dt>
              <dd>{type.bathrooms}</dd>
              {type.size_sqm ? (
                <>
                  <dt>Size</dt>
                  <dd>{type.size_sqm} m²</dd>
                </>
              ) : null}
              {type.bed_configuration ? (
                <>
                  <dt>Beds</dt>
                  <dd>{type.bed_configuration}</dd>
                </>
              ) : null}
            </dl>

            {rates.length ? (
              <div>
                {rates.map((r) => (
                  <div key={r.id} className="site-rate">
                    <strong>{r.name}</strong>
                    <div>
                      <strong className="amount">{formatMoney(r.nightly_rate, branch.currency)}</strong> <span className="site-muted">/ night</span>
                    </div>
                    {r.weekend_rate !== null ? <div className="site-muted">Fri &amp; Sat: {formatMoney(r.weekend_rate, branch.currency)}</div> : null}
                    {r.weekly_discount_percent > 0 ? <div className="site-muted">{Number(r.weekly_discount_percent)}% off 7+ nights</div> : null}
                    {r.monthly_discount_percent > 0 ? <div className="site-muted">{Number(r.monthly_discount_percent)}% off 28+ nights</div> : null}
                    {r.min_nights > 1 ? <div className="site-muted">Minimum {r.min_nights} nights</div> : null}
                    {r.cancellation_policy ? <p className="site-muted" style={{ fontSize: 13 }}>{r.cancellation_policy}</p> : null}
                  </div>
                ))}
              </div>
            ) : (
              <p className="site-note">Rates for this apartment will be published soon. Contact us to enquire.</p>
            )}

            <Link href={`/book?branch=${branch.slug}&type=${type.slug}`} className="site-btn">
              Book this apartment
            </Link>
          </aside>
        </div>
      </section>
    </>
  )
}
