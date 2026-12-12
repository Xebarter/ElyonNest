import Link from 'next/link'
import { BrandMark } from '@/components/brand-mark'
import { getActiveBanner, getBranches } from '@/lib/public/data'
import './site.css'

export const revalidate = 300

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [branches, banner] = await Promise.all([getBranches(), getActiveBanner()])

  return (
    <div className="site">
      {banner ? (
        <div className="site-banner">
          <span>{banner.message}</span>
          {banner.link_url && banner.link_label ? <Link href={banner.link_url}>{banner.link_label} →</Link> : null}
        </div>
      ) : null}
      <header className="site-header">
        <Link href="/" className="site-brand" aria-label="Elyon Nest home">
          <BrandMark size={38} priority />
          ELYON <span>NEST</span>
        </Link>
        <nav className="site-nav" aria-label="Main">
          <Link href="/stay">Apartments</Link>
          <Link href="/faq">FAQs</Link>
          <Link href="/contact">Contact</Link>
          <Link href="/book" className="site-cta">
            Book a stay
          </Link>
        </nav>
      </header>
      <main id="content">{children}</main>
      <footer className="site-footer">
        <div className="site-footer-grid">
          <div>
            <p className="site-brand">
              <BrandMark size={38} />
              ELYON <span>NEST</span>
            </p>
            <p className="site-muted">Serviced apartments in Kampala, Uganda.</p>
          </div>
          <div>
            <h2>Our locations</h2>
            <ul>
              {branches.map((b) => (
                <li key={b.id}>
                  <Link href={`/stay/${b.slug}`}>{b.name}</Link>
                </li>
              ))}
              {branches.length === 0 ? <li className="site-muted">Opening soon</li> : null}
            </ul>
          </div>
          <div>
            <h2>Guests</h2>
            <ul>
              <li>
                <Link href="/stay">All apartments</Link>
              </li>
              <li>
                <Link href="/book">Book a stay</Link>
              </li>
              <li>
                <Link href="/faq">FAQs</Link>
              </li>
              <li>
                <Link href="/contact">Contact us</Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="site-footer-base">
          <span>© {new Date().getFullYear()} Elyon Nest</span>
          <Link href="/admin">Staff login</Link>
        </div>
      </footer>
    </div>
  )
}
