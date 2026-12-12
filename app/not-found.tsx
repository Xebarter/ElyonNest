import Link from 'next/link'
import { BrandMark } from '@/components/brand-mark'

export default function NotFound() {
  return (
    <main style={{ minHeight: '100svh', display: 'grid', placeItems: 'center', background: '#F6F0E9', color: '#292124', padding: '48px 6%' }}>
      <div style={{ maxWidth: 520 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: 11, letterSpacing: '.18em', fontWeight: 700, color: '#671E29' }}>
          <BrandMark size={32} />
          ELYON NEST
        </span>
        <h1 style={{ fontSize: 'clamp(48px, 8vw, 88px)', lineHeight: 0.95, margin: '14px 0' }}>Page not found.</h1>
        <p style={{ color: '#6F625C', lineHeight: 1.7 }}>The page you are looking for may have moved, or is not available yet.</p>
        <p style={{ marginTop: 24 }}>
          <Link href="/" style={{ color: '#671E29', fontWeight: 700 }}>
            Back to the home page
          </Link>{' '}
          ·{' '}
          <Link href="/stay" style={{ color: '#671E29', fontWeight: 700 }}>
            Browse apartments
          </Link>
        </p>
      </div>
    </main>
  )
}
