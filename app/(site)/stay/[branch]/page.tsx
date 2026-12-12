import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TourExperience } from '@/components/tour-experience'
import { JsonLd } from '@/components/site/json-ld'
import { UnitTypeCard } from '@/components/site/unit-type-card'
import {
  formatMoney,
  formatTime,
  getBranch,
  getBranchAmenities,
  getBranchServices,
  getBranchStories,
  getFaqs,
  getPhotos,
  getTestimonials,
  getUnitTypes,
  siteUrl,
} from '@/lib/public/data'

export const revalidate = 300

type Params = Promise<{ branch: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { branch: slug } = await params
  const branch = await getBranch(slug)
  if (!branch) return { title: 'Not found | Elyon Nest' }
  const title = `${branch.name} | Serviced apartments in ${branch.area || branch.city}`
  const description = branch.description.slice(0, 160) || `Serviced apartments at ${branch.name}, ${branch.address || branch.city}.`
  return { title, description, alternates: { canonical: `/stay/${branch.slug}` }, openGraph: { title, description, type: 'website' } }
}

function mapLink(lat: number | null, lng: number | null, address: string) {
  if (lat !== null && lng !== null) return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(address)}`
}

export default async function BranchPage({ params }: { params: Params }) {
  const { branch: slug } = await params
  const branch = await getBranch(slug)
  if (!branch) notFound()

  const [types, photos, amenities, services, faqs, testimonials, stories] = await Promise.all([
    getUnitTypes(branch.id),
    getPhotos(branch.id),
    getBranchAmenities(branch.id),
    getBranchServices(branch.id),
    getFaqs(branch.id),
    getTestimonials(branch.id),
    getBranchStories(branch.id),
  ])
  const hero = photos[0]

  const lodging: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    name: branch.name,
    url: `${siteUrl()}/stay/${branch.slug}`,
    address: { '@type': 'PostalAddress', streetAddress: branch.address, addressLocality: branch.city, addressCountry: 'UG' },
    ...(branch.phone ? { telephone: branch.phone } : {}),
    ...(branch.email ? { email: branch.email } : {}),
    ...(branch.latitude !== null && branch.longitude !== null
      ? { geo: { '@type': 'GeoCoordinates', latitude: branch.latitude, longitude: branch.longitude } }
      : {}),
    ...(hero ? { image: hero.url } : {}),
    ...(amenities.length ? { amenityFeature: amenities.map((a) => ({ '@type': 'LocationFeatureSpecification', name: a.name, value: true })) } : {}),
  }

  return (
    <>
      <JsonLd data={lodging} />
      <section className="site-hero">
        {hero ? <Image src={hero.url} alt={hero.alt} fill priority sizes="100vw" /> : null}
        <div className="site-hero-shade" />
        <div className="site-hero-copy">
          <span className="site-kicker">{branch.area || branch.city}</span>
          <h1 className="site-title">{branch.name}</h1>
          {branch.description ? <p className="site-lede">{branch.description}</p> : null}
          <div className="site-actions">
            <Link href={`/book?branch=${branch.slug}`} className="site-btn">
              Check availability
            </Link>
          </div>
        </div>
      </section>

      {stories.length > 0 ? <TourExperience sections={stories} embedded /> : null}

      <section className="site-wrap site-section">
        <span className="site-kicker">Apartments</span>
        <h2 className="site-h2">Choose your apartment</h2>
        {types.length ? (
          <div className="site-grid">
            {types.map((type) => (
              <UnitTypeCard key={type.id} branch={branch} type={type} />
            ))}
          </div>
        ) : (
          <p className="site-muted">Apartments at this location will be listed soon.</p>
        )}
      </section>

      <section className="site-section alt">
        <div className="site-wrap site-two">
          <div>
            {amenities.length ? (
              <>
                <span className="site-kicker">At this location</span>
                <h2 className="site-h2">Amenities</h2>
                <ul className="site-list">
                  {amenities.map((a) => (
                    <li key={a.name}>{a.name}</li>
                  ))}
                </ul>
              </>
            ) : null}
            {services.length ? (
              <>
                <span className="site-kicker" style={{ display: 'block', marginTop: amenities.length ? 40 : 0 }}>
                  Services
                </span>
                <h2 className="site-h2">Guest services</h2>
                <ul className="site-list">
                  {services.map((s) => (
                    <li key={s.name}>
                      <strong>{s.name}</strong>
                      {s.price !== null ? (
                        <span className="site-muted">
                          {' '}
                          · {formatMoney(s.price, branch.currency)} {s.pricing_unit.replace('per_', 'per ').replace('_', ' ')}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {!amenities.length && !services.length ? <p className="site-muted">Amenity details for this location will be added soon.</p> : null}
          </div>
          <aside className="site-panel">
            <h3>Find us</h3>
            <dl className="site-dl">
              {branch.address ? (
                <>
                  <dt>Address</dt>
                  <dd>{branch.address}</dd>
                </>
              ) : null}
              <dt>Check-in</dt>
              <dd>from {formatTime(branch.check_in_time)}</dd>
              <dt>Check-out</dt>
              <dd>by {formatTime(branch.check_out_time)}</dd>
              {branch.phone ? (
                <>
                  <dt>Phone</dt>
                  <dd>
                    <a href={`tel:${branch.phone.replace(/\s/g, '')}`}>{branch.phone}</a>
                  </dd>
                </>
              ) : null}
              {branch.email ? (
                <>
                  <dt>Email</dt>
                  <dd>
                    <a href={`mailto:${branch.email}`}>{branch.email}</a>
                  </dd>
                </>
              ) : null}
            </dl>
            <a className="site-btn ghost" href={mapLink(branch.latitude, branch.longitude, branch.address)} target="_blank" rel="noreferrer">
              View on map
            </a>
          </aside>
        </div>
      </section>

      {photos.length > 1 ? (
        <section className="site-wrap site-section">
          <span className="site-kicker">Gallery</span>
          <h2 className="site-h2">A look around</h2>
          <div className="site-gallery">
            {photos.map((p) => (
              <figure key={p.id}>
                <Image src={p.url} alt={p.alt} fill sizes="(max-width: 700px) 100vw, 25vw" />
              </figure>
            ))}
          </div>
        </section>
      ) : null}

      {testimonials.length ? (
        <section className="site-section alt">
          <div className="site-wrap">
            <span className="site-kicker">Guests say</span>
            <h2 className="site-h2">In their words</h2>
            <div className="site-grid">
              {testimonials.map((t) => (
                <figure key={t.id} className="site-quote" style={{ margin: 0 }}>
                  <blockquote>“{t.quote}”</blockquote>
                  <figcaption>
                    <strong>{t.guest_name}</strong>
                    {t.stay_label ? <span className="site-muted"> · {t.stay_label}</span> : null}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {faqs.length ? (
        <section className="site-wrap site-section">
          <span className="site-kicker">Good to know</span>
          <h2 className="site-h2">Questions</h2>
          <div className="site-faq">
            {faqs.map((f) => (
              <details key={f.id}>
                <summary>{f.question}</summary>
                <p>{f.answer}</p>
              </details>
            ))}
          </div>
        </section>
      ) : null}
    </>
  )
}
