import { createClient } from '@/lib/supabase/server'
import { BrandMark } from '@/components/brand-mark'
import { TourExperience } from '@/components/tour-experience'
import type { TourSection as Section } from '@/lib/tour'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tour_sections')
    .select('*')
    .eq('published', true)
    .is('branch_id', null)
    .order('sort_order')
    .order('id')
  const sections = (data ?? []) as Section[]

  if (error) {
    return (
      <main className="tour-page" id="top">
        <section className="tour-empty" id="welcome">
          <span className="tour-eyebrow">ELYON NEST · KAMPALA</span>
          <h1>Something went wrong.</h1>
          <p>We couldn&apos;t load the tour right now. Please try again shortly.</p>
        </section>
      </main>
    )
  }

  if (!sections.length) {
    return (
      <main className="tour-page" id="top">
        <header className="tour-header">
          <a href="#top" className="tour-brand" aria-label="Elyon Nest home">
            <BrandMark size={40} priority />
            ELYON <span>NEST</span>
            <small>SERVICED APARTMENTS</small>
          </a>
        </header>
        <section className="tour-empty" id="welcome">
          <span className="tour-eyebrow">ELYON NEST · KAMPALA</span>
          <h1>
            A stay worth
            <br />
            <em>discovering.</em>
          </h1>
          <p>Our virtual tour is being prepared. Publish sections from management to begin the experience.</p>
        </section>
      </main>
    )
  }

  return <TourExperience sections={sections} />
}
