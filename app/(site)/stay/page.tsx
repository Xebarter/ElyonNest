import type { Metadata } from 'next'
import Link from 'next/link'
import { getBranches, getUnitTypes } from '@/lib/public/data'
import { UnitTypeCard } from '@/components/site/unit-type-card'

export const revalidate = 300

export const metadata: Metadata = {
  title: 'Apartments in Kampala | Elyon Nest',
  description: 'Browse Elyon Nest serviced apartments at our Kampala locations and check availability for your dates.',
  alternates: { canonical: '/stay' },
}

export default async function StayPage() {
  const branches = await getBranches()
  const withTypes = await Promise.all(branches.map(async (branch) => ({ branch, types: await getUnitTypes(branch.id) })))
  const available = withTypes.filter((entry) => entry.types.length > 0)

  return (
    <>
      <section className="site-wrap site-plain-hero">
        <span className="site-kicker">Stay with us</span>
        <h1 className="site-title">Apartments in Kampala</h1>
        <p className="site-lede">Choose a location, then the apartment that suits your stay.</p>
      </section>

      {available.length === 0 ? (
        <section className="site-wrap site-empty">
          <p>Our apartments are being prepared. Please check back soon, or contact us to ask about availability.</p>
          <div className="site-actions">
            <Link href="/contact" className="site-btn">
              Contact us
            </Link>
          </div>
        </section>
      ) : (
        available.map(({ branch, types }) => (
          <section key={branch.id} className="site-wrap site-section">
            <span className="site-kicker">{branch.area || branch.city}</span>
            <h2 className="site-h2">
              <Link href={`/stay/${branch.slug}`}>{branch.name}</Link>
            </h2>
            <div className="site-grid">
              {types.map((type) => (
                <UnitTypeCard key={type.id} branch={branch} type={type} />
              ))}
            </div>
          </section>
        ))
      )}
    </>
  )
}
