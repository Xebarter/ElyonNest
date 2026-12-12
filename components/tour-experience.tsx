'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BrandMark } from '@/components/brand-mark'
import { TourStage } from '@/components/tour-stage'
import type { TourSection as Section } from '@/lib/tour'

const CHAPTER_VH = 180

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value))
}

export function TourExperience({ sections, embedded = false }: { sections: Section[]; embedded?: boolean }) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const [localProgress, setLocalProgress] = useState(0)
  const [progress, setProgress] = useState(0)
  const [reducedMotion, setReducedMotion] = useState(false)
  const ids = useMemo(() => sections.map((section) => section.id), [sections])
  const count = sections.length

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const syncMotion = () => setReducedMotion(media.matches)
    syncMotion()
    media.addEventListener('change', syncMotion)
    return () => media.removeEventListener('change', syncMotion)
  }, [])

  useEffect(() => {
    function onScroll() {
      const track = trackRef.current
      if (!track || count === 0) return

      const trackTop = track.offsetTop
      const scrollable = Math.max(1, track.offsetHeight - window.innerHeight)
      const raw = (window.scrollY - trackTop) / scrollable
      const globalProgress = clamp(raw)

      const scaled = globalProgress * count
      const index = Math.min(count - 1, Math.floor(scaled))
      const local = clamp(scaled - index)

      setProgress(globalProgress)
      setActive(index)
      setLocalProgress(reducedMotion ? 0.5 : local)
    }

    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [count, reducedMotion, ids])

  return (
    <Shell embedded={embedded}>
      {embedded ? null : (
        <div className="tour-progress" aria-hidden="true">
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
      )}

      {sections.length > 1 && !embedded ? (
        <nav className="tour-rail" aria-label="Tour chapters">
          {sections.map((section, index) => (
            <a
              key={section.id}
              href={`#tour-${section.id}`}
              className={index === active ? 'active' : undefined}
              title={section.title}
              aria-label={`Go to ${section.title}`}
            >
              <span />
            </a>
          ))}
        </nav>
      ) : null}

      <div
        ref={trackRef}
        className="tour-track"
        style={{ height: `${Math.max(1, count) * CHAPTER_VH}svh` }}
      >
        <div className="tour-markers">
          {sections.map((section, index) => (
            <div
              key={section.id}
              id={`tour-${section.id}`}
              className="tour-marker"
              style={{ top: `${(index / Math.max(1, count)) * 100}%` }}
              aria-hidden="true"
            />
          ))}
        </div>

        <div className="tour-stage">
          {embedded ? null : (
            <header className="tour-header">
              <a href="#top" className="tour-brand" aria-label="Elyon Nest home">
                <BrandMark size={40} priority />
                ELYON <span>NEST</span>
                <small>SERVICED APARTMENTS</small>
              </a>
              <nav className="tour-header-nav" aria-label="Main">
                <Link href="/stay">APARTMENTS</Link>
                <Link href="/contact">CONTACT</Link>
                <Link className="tour-header-link" href="/book">
                  BOOK A STAY <span aria-hidden="true">↗</span>
                </Link>
              </nav>
            </header>
          )}

          <TourStage
            sections={sections}
            activeIndex={active}
            localProgress={localProgress}
            reducedMotion={reducedMotion}
          />
        </div>
      </div>

      {embedded ? null : (
        <footer className="tour-footer">
          <span>
            ELYON NEST <small> · KAMPALA, UGANDA</small>
          </span>
          <Link href="/admin">STAFF LOGIN</Link>
          <span>© {new Date().getFullYear()} ELYON NEST</span>
        </footer>
      )}
    </Shell>
  )
}

function Shell({ embedded, children }: { embedded: boolean; children: React.ReactNode }) {
  return embedded ? (
    <div className="tour-page tour-embedded">{children}</div>
  ) : (
    <main className="tour-page" id="top">
      {children}
    </main>
  )
}
