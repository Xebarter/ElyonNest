'use client'

import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { BLEED_FRAME, frameForSection, lerpFrame } from '@/lib/tour-frames'
import { safeLink, type TourSection as Section } from '@/lib/tour'

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value))
}

function ramp(value: number, from: number, to: number) {
  if (to === from) return value >= to ? 1 : 0
  return clamp((value - from) / (to - from))
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * clamp(t)
}

function MediaLayer({
  section,
  opacity,
  scale,
}: {
  section: Section
  opacity: number
  scale: number
}) {
  return (
    <div className="tour-media-layer" style={{ opacity, transform: `scale(${scale})` }}>
      {section.media_url ? (
        section.media_type === 'video' ? (
          <video
            src={section.media_url}
            autoPlay
            muted
            playsInline
            loop
            aria-label={section.media_alt || section.title}
          />
        ) : (
          <img src={section.media_url} alt={section.media_alt || section.title} />
        )
      ) : (
        <div className="tour-media-fallback" aria-hidden="true" />
      )}
    </div>
  )
}

export function TourStage({
  sections,
  activeIndex,
  localProgress,
  reducedMotion,
}: {
  sections: Section[]
  activeIndex: number
  localProgress: number
  reducedMotion: boolean
}) {
  const [compact, setCompact] = useState(false)
  const section = sections[activeIndex]
  const next = sections[activeIndex + 1]

  useEffect(() => {
    const media = window.matchMedia('(max-width: 700px)')
    const sync = () => setCompact(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  if (!section) return null

  const total = sections.length
  const isApartment = section.category === 'apartment'
  const href = safeLink(section.cta_url)
  const rise = section.animation === 'rise'
  const recipe = frameForSection(section, activeIndex)
  const target = compact ? recipe.compact : recipe.desktop

  const local = reducedMotion ? 0.58 : localProgress
  const morph = reducedMotion
    ? 1
    : local < 0.18
      ? 0
      : local < 0.42
        ? ramp(local, 0.18, 0.42)
        : local > 0.84
          ? 1 - ramp(local, 0.84, 1) * 0.65
          : 1

  const geom = lerpFrame(BLEED_FRAME, target, morph)
  const copySlot = geom.copy

  const copyOpacity = reducedMotion
    ? 1
    : local < 0.2
      ? ramp(local, 0.05, 0.2) * (morph < 0.15 ? 0.85 : 1)
      : local < 0.42
        ? lerp(0.7, 1, ramp(local, 0.2, 0.42))
        : local > 0.76
          ? 1 - ramp(local, 0.76, 0.92)
          : 1

  const slideDir = copySlot === 'left' ? -1 : copySlot === 'right' ? 1 : 0
  const copySlide = reducedMotion
    ? 0
    : (1 - ramp(local, 0.22, 0.42)) * 40 * slideDir + (rise ? (1 - copyOpacity) * 16 : 0)

  const detailsOpacity = reducedMotion
    ? 1
    : local < 0.4
      ? 0
      : local > 0.76
        ? 1 - ramp(local, 0.76, 0.9)
        : ramp(local, 0.4, 0.52)

  const ctaOpacity = reducedMotion
    ? 1
    : local < 0.48
      ? 0
      : local > 0.74
        ? 1 - ramp(local, 0.74, 0.88)
        : ramp(local, 0.48, 0.58)

  const currentScale = reducedMotion ? 1 : lerp(1.1, 1, ramp(local, 0, 0.4))
  const currentOpacity = reducedMotion ? 1 : local > 0.8 && next ? 1 - ramp(local, 0.8, 1) * 0.92 : 1
  const nextOpacity = reducedMotion || !next ? 0 : ramp(local, 0.8, 1)
  const nextScale = reducedMotion || !next ? 1.06 : lerp(1.12, 1.03, ramp(local, 0.8, 1))

  const cueOpacity =
    activeIndex === 0 && next
      ? reducedMotion
        ? 0.65
        : local < 0.1
          ? ramp(local, 0.02, 0.1)
          : local > 0.24
            ? 1 - ramp(local, 0.24, 0.36)
            : 1
      : 0

  const fieldOpen = morph
  const copyMode = morph > 0.35 ? `tour-copy-${copySlot}` : 'tour-copy-overlay'
  const washOpacity = morph * 0.5

  return (
    <div
      className={[
        'tour-stage-inner',
        'tour-cinematic',
        `tour-frame-${recipe.id}`,
        isApartment ? 'tour-apartment' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        background: `color-mix(in srgb, #F6F0E9 ${fieldOpen * 100}%, #1a1214)`,
      }}
      data-frame={recipe.id}
    >
      <div className="tour-wash" aria-hidden="true" style={{ opacity: washOpacity }}>
        {section.media_url && section.media_type !== 'video' ? (
          <img src={section.media_url} alt="" />
        ) : (
          <div className="tour-media-fallback" />
        )}
      </div>

      <div
        className="tour-panel"
        style={{
          top: `${geom.top}vh`,
          bottom: `${geom.bottom}vh`,
          left: `${geom.left}%`,
          width: `${geom.width}%`,
          clipPath: geom.clipPath === 'none' ? undefined : geom.clipPath,
        }}
      >
        <div className="tour-media" aria-hidden={!section.media_url}>
          <MediaLayer section={section} opacity={currentOpacity} scale={currentScale} />
          {next ? <MediaLayer section={next} opacity={nextOpacity} scale={nextScale} /> : null}
          <div className="tour-media-veil" style={{ opacity: lerp(0.45, 0.08, morph) }} />
        </div>
      </div>

      <div className={`tour-copy ${copyMode}`}>
        <div
          className="tour-copy-inner"
          style={{
            opacity: copyOpacity,
            transform: `translate3d(${copySlide}px, ${
              rise && !reducedMotion && copySlot === 'below' ? (1 - copyOpacity) * 24 : 0
            }px, 0)`,
          }}
        >
          <div className="tour-meta">
            <span className="tour-eyebrow">{section.eyebrow || section.category}</span>
            <span className="tour-chapter" aria-hidden="true">
              {String(activeIndex + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
            </span>
          </div>

          {activeIndex === 0 ? <h1>{section.title}</h1> : <h2>{section.title}</h2>}

          {section.description ? <p>{section.description}</p> : null}

          {isApartment && (section.occupancy || section.price) ? (
            <div className="tour-details" style={{ opacity: detailsOpacity }}>
              {section.occupancy ? (
                <span>
                  <small>OCCUPANCY</small>
                  {section.occupancy}
                </span>
              ) : null}
              {section.price ? (
                <span>
                  <small>FROM</small>
                  {section.price}
                </span>
              ) : null}
            </div>
          ) : null}

          {href && section.cta_label ? (
            <a
              className={`tour-cta ${isApartment ? 'tour-cta-book' : ''}`}
              href={href}
              style={{
                opacity: ctaOpacity,
                pointerEvents: ctaOpacity < 0.2 ? 'none' : 'auto',
              }}
            >
              {section.cta_label}
              <ArrowUpRight size={17} aria-hidden="true" />
            </a>
          ) : null}

          {activeIndex === 0 && next ? (
            <a
              className="tour-scroll-cue"
              href={`#tour-${next.id}`}
              style={{
                opacity: cueOpacity,
                pointerEvents: cueOpacity < 0.2 ? 'none' : 'auto',
              }}
            >
              Scroll to continue the tour
            </a>
          ) : null}
        </div>
      </div>
    </div>
  )
}
