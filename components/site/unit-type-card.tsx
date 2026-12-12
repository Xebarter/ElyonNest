import Image from 'next/image'
import Link from 'next/link'
import { formatMoney, type PublicBranch, type PublicUnitType } from '@/lib/public/data'

export function UnitTypeCard({ branch, type }: { branch: PublicBranch; type: PublicUnitType }) {
  return (
    <Link href={`/stay/${branch.slug}/${type.slug}`} className="site-card">
      <div className="site-card-media">
        {type.cover_url ? (
          <Image src={type.cover_url} alt={type.cover_alt || type.name} fill sizes="(max-width: 700px) 100vw, 33vw" />
        ) : null}
      </div>
      <div className="site-card-body">
        <span className="site-kicker">{branch.area || branch.name}</span>
        <h3>{type.name}</h3>
        {type.summary ? <p className="site-muted">{type.summary}</p> : null}
        <div className="site-facts">
          <span>Up to {type.max_guests} guests</span>
          <span>
            {type.bedrooms} {type.bedrooms === 1 ? 'bedroom' : 'bedrooms'}
          </span>
          <span>
            {type.bathrooms} {Number(type.bathrooms) === 1 ? 'bathroom' : 'bathrooms'}
          </span>
          {type.size_sqm ? <span>{type.size_sqm} m²</span> : null}
        </div>
        {type.from_rate !== null ? (
          <p className="site-price">
            From <strong>{formatMoney(type.from_rate, branch.currency)}</strong> / night
          </p>
        ) : null}
      </div>
    </Link>
  )
}
