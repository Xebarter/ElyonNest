import type { Metadata } from 'next'
import { JsonLd } from '@/components/site/json-ld'
import { getFaqs } from '@/lib/public/data'

export const revalidate = 300

export const metadata: Metadata = {
  title: 'FAQs | Elyon Nest',
  description: 'Answers to common questions about staying at Elyon Nest.',
  alternates: { canonical: '/faq' },
}

export default async function FaqPage() {
  const faqs = await getFaqs()
  return (
    <>
      {faqs.length ? (
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
          }}
        />
      ) : null}
      <section className="site-wrap site-plain-hero">
        <span className="site-kicker">Good to know</span>
        <h1 className="site-title">Frequently asked questions</h1>
      </section>
      <section className="site-wrap site-section">
        {faqs.length ? (
          <div className="site-faq">
            {faqs.map((f) => (
              <details key={f.id}>
                <summary>{f.question}</summary>
                <p>{f.answer}</p>
              </details>
            ))}
          </div>
        ) : (
          <p className="site-muted">Answers to common questions will appear here soon.</p>
        )}
      </section>
    </>
  )
}
