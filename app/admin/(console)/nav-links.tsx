'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BedDouble,
  Briefcase,
  Building,
  Building2,
  CalendarCheck,
  CalendarRange,
  ChartColumn,
  Circle,
  ClipboardList,
  Clock,
  ConciergeBell,
  CreditCard,
  Gift,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  ListChecks,
  MapPin,
  Megaphone,
  MessageSquareQuote,
  Package,
  Percent,
  Receipt,
  ShieldCheck,
  Sparkles,
  Tag,
  UserCog,
  Users,
  Wrench,
  ArrowLeftRight,
  type LucideIcon,
} from 'lucide-react'
import type { NavGroup } from '@/lib/admin/nav'

const ICONS: Record<string, LucideIcon> = {
  '/admin': LayoutDashboard,
  '/admin/reservations': CalendarCheck,
  '/admin/board': CalendarRange,
  '/admin/front-desk': ArrowLeftRight,
  '/admin/guests': Users,
  '/admin/corporate-accounts': Briefcase,
  '/admin/unit-blocks': Wrench,
  '/admin/pos': Receipt,
  '/admin/shifts': Clock,
  '/admin/payments': CreditCard,
  '/admin/reports': ChartColumn,
  '/admin/branches': MapPin,
  '/admin/buildings': Building2,
  '/admin/floors': Layers,
  '/admin/unit-types': BedDouble,
  '/admin/units': Building,
  '/admin/photos': ImageIcon,
  '/admin/amenities': Sparkles,
  '/admin/branch-amenities': ListChecks,
  '/admin/type-amenities': ListChecks,
  '/admin/services': ConciergeBell,
  '/admin/branch-services': ConciergeBell,
  '/admin/rate-plans': Tag,
  '/admin/seasonal-rates': CalendarRange,
  '/admin/promotions': Percent,
  '/admin/packages': Package,
  '/admin/website/tour': Gift,
  '/admin/faqs': HelpCircle,
  '/admin/testimonials': MessageSquareQuote,
  '/admin/banners': Megaphone,
  '/admin/staff': UserCog,
  '/admin/audit': ShieldCheck,
}

export function NavLinks({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname()
  return (
    <nav className="adm-nav" aria-label="Console">
      {groups.map((group) => (
        <div key={group.label} className="adm-nav-section">
          <span className="adm-nav-group">{group.label}</span>
          {group.items.map((item) => {
            const active = item.href === '/admin' ? pathname === '/admin' : pathname === item.href || pathname.startsWith(`${item.href}/`)
            const Icon = ICONS[item.href] ?? (item.href.includes('log') ? ClipboardList : Circle)
            return (
              <Link key={item.href} href={item.href} className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined}>
                <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
