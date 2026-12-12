import type { TourSection } from '@/lib/tour'

export type TourFrameId =
  | 'dockLeft'
  | 'dockRight'
  | 'cinema'
  | 'pillar'
  | 'folio'
  | 'float'
  | 'sweep'

export type FrameGeom = {
  top: number
  bottom: number
  left: number
  width: number
  clipPath: string
  copy: 'left' | 'right' | 'below' | 'overlay'
}

export type FrameRecipe = {
  id: TourFrameId
  label: string
  desktop: FrameGeom
  compact: FrameGeom
}

const FULL: FrameGeom = {
  top: 0,
  bottom: 0,
  left: 0,
  width: 100,
  clipPath: 'none',
  copy: 'overlay',
}

/** Modern crop recipes — geometry only, no decorative chrome */
export const TOUR_FRAMES: Record<TourFrameId, FrameRecipe> = {
  dockLeft: {
    id: 'dockLeft',
    label: 'Dock left',
    desktop: { top: 7, bottom: 7, left: 0, width: 54, clipPath: 'none', copy: 'right' },
    compact: { top: 5, bottom: 36, left: 0, width: 100, clipPath: 'none', copy: 'below' },
  },
  dockRight: {
    id: 'dockRight',
    label: 'Dock right',
    desktop: { top: 7, bottom: 7, left: 46, width: 54, clipPath: 'none', copy: 'left' },
    compact: { top: 5, bottom: 36, left: 0, width: 100, clipPath: 'none', copy: 'below' },
  },
  cinema: {
    id: 'cinema',
    label: 'Cinema',
    desktop: { top: 16, bottom: 16, left: 0, width: 100, clipPath: 'none', copy: 'below' },
    compact: { top: 12, bottom: 38, left: 0, width: 100, clipPath: 'none', copy: 'below' },
  },
  pillar: {
    id: 'pillar',
    label: 'Pillar',
    desktop: { top: 5, bottom: 5, left: 30, width: 40, clipPath: 'none', copy: 'left' },
    compact: { top: 4, bottom: 40, left: 10, width: 80, clipPath: 'none', copy: 'below' },
  },
  folio: {
    id: 'folio',
    label: 'Folio',
    desktop: { top: 10, bottom: 18, left: 6, width: 50, clipPath: 'none', copy: 'right' },
    compact: { top: 6, bottom: 40, left: 4, width: 92, clipPath: 'none', copy: 'below' },
  },
  float: {
    id: 'float',
    label: 'Float',
    desktop: { top: 11, bottom: 11, left: 8, width: 48, clipPath: 'none', copy: 'right' },
    compact: { top: 8, bottom: 38, left: 5, width: 90, clipPath: 'none', copy: 'below' },
  },
  sweep: {
    id: 'sweep',
    label: 'Sweep',
    desktop: {
      top: 0,
      bottom: 0,
      left: 0,
      width: 62,
      clipPath: 'polygon(0 0, 92% 0, 100% 100%, 0 100%)',
      copy: 'right',
    },
    compact: {
      top: 0,
      bottom: 32,
      left: 0,
      width: 100,
      clipPath: 'polygon(0 0, 100% 0, 100% 86%, 0 100%)',
      copy: 'below',
    },
  },
}

const CATEGORY_FRAMES: Record<TourSection['category'], TourFrameId[]> = {
  hero: ['cinema', 'dockLeft'],
  apartment: ['dockLeft', 'dockRight', 'float'],
  facility: ['cinema', 'sweep', 'folio'],
  service: ['float', 'dockRight', 'pillar'],
  gallery: ['folio', 'pillar', 'sweep'],
  promotion: ['pillar', 'cinema', 'float'],
}

export function frameForSection(section: TourSection, index: number): FrameRecipe {
  const pool = CATEGORY_FRAMES[section.category] ?? ['dockLeft']
  const id = pool[index % pool.length] ?? 'dockLeft'
  return TOUR_FRAMES[id]
}

export function lerpFrame(from: FrameGeom, to: FrameGeom, t: number): FrameGeom {
  const k = Math.min(1, Math.max(0, t))
  const mix = (a: number, b: number) => a + (b - a) * k
  return {
    top: mix(from.top, to.top),
    bottom: mix(from.bottom, to.bottom),
    left: mix(from.left, to.left),
    width: mix(from.width, to.width),
    clipPath: k < 0.45 ? from.clipPath : to.clipPath,
    copy: k < 0.4 ? from.copy : to.copy,
  }
}

export const BLEED_FRAME = FULL
