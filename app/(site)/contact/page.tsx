import type { Metadata } from 'next'
import { getBranches } from '@/lib/public/data'

export const revalidate = 300

export const metadata: Metadata = {
  title: 'Contact | Elyon Nest',
  description: 'Contact Elyon Nest by phone, WhatsApp or email.',
  alternates: { canonical: '/contact' },
}

export default async function ContactPage() {
  const branches = await getBranches()
  const anyDetails = branches.some((b) => b.phone || b.whatsapp || b.email || b.address)

  return (
    <>
      <section className="site-wrap site-plain-hero">
        <span className="site-kicker">Get in touch</span>
        <h1 className="site-title">Contact us</h1>
        <p className="site-lede">Speak to the team at the location you are interested in.</p>
      </section>
      <section className="site-wrap site-section">
        {branches.length === 0 || !anyDetails ? (
          <p className="site-muted">Contact details will be published here shortly.</p>
        ) : (
          <div className="site-grid">
            {branches.map((b) => (
              <div key={b.id} className="site-panel">
                <h3>{b.name}</h3>
                <dl className="site-dl">
                  {b.address ? (
                    <>
                      <dt>Address</dt>
                      <dd>{b.address}</dd>
                    </>
                  ) : null}
                  {b.phone ? (
                    <>
                      <dt>Phone</dt>
                      <dd>
                        <a href={`tel:${b.phone.replace(/\s/g, '')}`}>{b.phone}</a>
                      </dd>
                    </>
                  ) : null}
                  {b.whatsapp ? (
                    <>
                      <dt>WhatsApp</dt>
                      <dd>
                        <a href={`https://wa.me/${b.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">
                          {b.whatsapp}
                        </a>
                      </dd>
                    </>
                  ) : null}
                  {b.email ? (
                    <>
                      <dt>Email</dt>
                      <dd>
                        <a href={`mailto:${b.email}`}>{b.email}</a>
                      </dd>
                    </>
                  ) : null}
                </dl>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  )
}
