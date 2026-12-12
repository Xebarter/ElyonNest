import type { Permission } from '@/lib/auth/permissions'

export type NavItem = { href: string; label: string; permission: Permission }
export type NavGroup = { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ href: '/admin', label: 'Dashboard', permission: 'dashboard.view' }],
  },
  {
    label: 'Front desk',
    items: [
      { href: '/admin/reservations', label: 'Reservations', permission: 'reservations.view' },
      { href: '/admin/board', label: 'Allocation board', permission: 'reservations.view' },
      { href: '/admin/front-desk', label: 'Arrivals & departures', permission: 'checkin.manage' },
      { href: '/admin/guests', label: 'Guests', permission: 'guests.manage' },
      { href: '/admin/corporate-accounts', label: 'Corporate accounts', permission: 'guests.manage' },
      { href: '/admin/unit-blocks', label: 'Unit blocks', permission: 'maintenance.manage' },
    ],
  },
  {
    label: 'Money',
    items: [
      { href: '/admin/pos', label: 'Point of sale', permission: 'pos.use' },
      { href: '/admin/shifts', label: 'Cashier shifts', permission: 'pos.use' },
      { href: '/admin/payments', label: 'Payments & refunds', permission: 'payments.view' },
      { href: '/admin/reports', label: 'Reports', permission: 'reports.view' },
    ],
  },
  {
    label: 'Property',
    items: [
      { href: '/admin/branches', label: 'Branches', permission: 'property.manage' },
      { href: '/admin/buildings', label: 'Buildings', permission: 'property.manage' },
      { href: '/admin/floors', label: 'Floors', permission: 'property.manage' },
      { href: '/admin/unit-types', label: 'Apartment types', permission: 'property.manage' },
      { href: '/admin/units', label: 'Units', permission: 'property.manage' },
      { href: '/admin/photos', label: 'Photos', permission: 'property.manage' },
      { href: '/admin/amenities', label: 'Amenity catalogue', permission: 'amenities.manage' },
      { href: '/admin/branch-amenities', label: 'Branch amenities', permission: 'amenities.manage' },
      { href: '/admin/type-amenities', label: 'Apartment amenities', permission: 'amenities.manage' },
      { href: '/admin/services', label: 'Service catalogue', permission: 'amenities.manage' },
      { href: '/admin/branch-services', label: 'Branch services', permission: 'amenities.manage' },
    ],
  },
  {
    label: 'Pricing',
    items: [
      { href: '/admin/rate-plans', label: 'Rate plans', permission: 'rates.manage' },
      { href: '/admin/seasonal-rates', label: 'Seasonal rates', permission: 'rates.manage' },
      { href: '/admin/promotions', label: 'Promotions', permission: 'rates.manage' },
      { href: '/admin/packages', label: 'Packages', permission: 'rates.manage' },
    ],
  },
  {
    label: 'Website',
    items: [
      { href: '/admin/website/tour', label: 'Homepage stories', permission: 'content.manage' },
      { href: '/admin/faqs', label: 'FAQs', permission: 'content.manage' },
      { href: '/admin/testimonials', label: 'Testimonials', permission: 'content.manage' },
      { href: '/admin/banners', label: 'Promo banners', permission: 'content.manage' },
    ],
  },
  {
    label: 'System',
    items: [
      { href: '/admin/staff', label: 'Staff & roles', permission: 'staff.manage' },
      { href: '/admin/audit', label: 'Audit trail', permission: 'audit.view' },
    ],
  },
]
