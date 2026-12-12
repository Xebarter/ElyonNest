import Image from 'next/image'

/** Elyon Nest house mark. Source asset is a full-bleed square, so it is rounded here. */
export function BrandMark({ size = 36, priority = false }: { size?: number; priority?: boolean }) {
  return (
    <Image
      src="/web-app-manifest-192x192.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      priority={priority}
      className="brand-mark"
      style={{ width: size, height: size }}
    />
  )
}
