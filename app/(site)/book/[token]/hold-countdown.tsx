'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

export function HoldCountdown({ expiresAt }: { expiresAt: string }) {
  const router = useRouter()
  const target = new Date(expiresAt).getTime()
  const [left, setLeft] = useState<number | null>(null)

  useEffect(() => {
    const tick = () => {
      const remaining = Math.max(0, Math.round((target - Date.now()) / 1000))
      setLeft(remaining)
      if (remaining === 0) router.refresh()
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [target, router])

  if (left === null) return null
  const m = Math.floor(left / 60)
  const s = String(left % 60).padStart(2, '0')
  return (
    <p className="site-note" role="timer" aria-live="off">
      Your apartment is held for <strong>{m}:{s}</strong>. Complete payment before the time runs out.
    </p>
  )
}
