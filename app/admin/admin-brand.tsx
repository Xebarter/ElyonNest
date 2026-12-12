import Link from 'next/link'
import { ShieldCheck } from 'lucide-react'
import { BrandMark } from '@/components/brand-mark'

export function AdminBrand({ size = 34, subtitle = 'Management console' }: { size?: number; subtitle?: string }) {
  return (
    <Link href="/" className="adm-brand" aria-label="Elyon Nest home">
      <BrandMark size={size} />
      <span className="adm-brand-text">
        <strong>Elyon Nest</strong>
        {subtitle ? <small>{subtitle}</small> : null}
      </span>
    </Link>
  )
}

/** Single centred card shared by sign in, password reset and access-denied screens. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="adm-auth">
      <AdminBrand size={44} subtitle="Staff portal" />
      <div className="adm-auth-panel">{children}</div>
      <p className="adm-auth-foot">
        <ShieldCheck size={14} aria-hidden="true" /> Authorised staff only. Activity is monitored and recorded.
      </p>
    </main>
  )
}
