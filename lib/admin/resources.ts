import { z } from 'zod'
import type { Permission } from '@/lib/auth/permissions'

/**
 * Declarative description of every plain "list + edit form" admin screen.
 * One generic server action and one generic UI serve all of them; the permission,
 * branch scoping and validation all come from here, so there is a single place to review.
 */

export type FieldType =
  | 'text'
  | 'textarea'
  | 'slug'
  | 'number'
  | 'money'
  | 'boolean'
  | 'select'
  | 'ref'
  | 'date'
  | 'datetime'
  | 'time'
  | 'image'

export type Option = { value: string; label: string }

export type Field = {
  name: string
  label: string
  type: FieldType
  required?: boolean
  help?: string
  min?: number
  max?: number
  options?: readonly Option[]
  /** ref: the table whose rows provide the choices, and which column is the label. */
  ref?: { table: string; label: string; branchScoped?: boolean }
  /** Empty input is stored as null instead of being rejected. */
  nullable?: boolean
  default?: string | number | boolean | null
  /** Shown as a column in the list. */
  column?: boolean
  /** Rendered next to the previous field (two-up layout). */
  half?: boolean
}

export type Resource = {
  key: string
  table: string
  title: string
  singular: string
  intro: string
  /** Where it lives in the console. */
  path: string
  permission: Permission
  /**
   * required: rows belong to one branch (branch_id not null)
   * optional: branch_id may be null (site-wide, head office only)
   * self:     the table is branches itself
   * none:     global catalogue (head office only)
   */
  branch: 'required' | 'optional' | 'self' | 'none'
  fields: Field[]
  order: { column: string; ascending?: boolean }[]
  /** Hide "new" for tables where rows are created elsewhere. */
  noCreate?: boolean
  noDelete?: boolean
}

const yesNo = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
] as const

const published: Field = { name: 'published', label: 'Published on the website', type: 'boolean', default: false, column: true }
const active: Field = { name: 'active', label: 'Active', type: 'boolean', default: true, column: true }
const sortOrder: Field = { name: 'sort_order', label: 'Display order', type: 'number', default: 0, half: true }

const unitTypeRef: Field = {
  name: 'unit_type_id',
  label: 'Apartment type',
  type: 'ref',
  ref: { table: 'unit_types', label: 'name', branchScoped: true },
}

export const RESOURCES: Resource[] = [
  {
    key: 'branches',
    table: 'branches',
    title: 'Branches',
    singular: 'branch',
    path: '/admin/branches',
    intro: 'Each branch is its own business unit with its own team, units, rates and cash. A branch stays hidden from guests until you publish it.',
    permission: 'property.manage',
    branch: 'self',
    order: [{ column: 'sort_order' }, { column: 'name' }],
    noDelete: true,
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'slug', label: 'Web address (slug)', type: 'slug', required: true, help: 'Used in the page address, e.g. /stay/kansanga.', column: true },
      { name: 'area', label: 'Area', type: 'text', half: true },
      { name: 'city', label: 'City', type: 'text', default: 'Kampala', half: true },
      { name: 'address', label: 'Street address', type: 'text' },
      { name: 'phone', label: 'Phone', type: 'text', half: true },
      { name: 'whatsapp', label: 'WhatsApp number', type: 'text', half: true },
      { name: 'email', label: 'Public email', type: 'text' },
      { name: 'latitude', label: 'Latitude', type: 'number', nullable: true, min: -90, max: 90, half: true },
      { name: 'longitude', label: 'Longitude', type: 'number', nullable: true, min: -180, max: 180, half: true },
      { name: 'description', label: 'Description', type: 'textarea' },
      { name: 'check_in_time', label: 'Check-in time', type: 'time', default: '14:00', half: true },
      { name: 'check_out_time', label: 'Check-out time', type: 'time', default: '11:00', half: true },
      { name: 'tax_rate', label: 'Tax rate (%)', type: 'number', default: 0, min: 0, max: 100, help: 'Applied to quotes. Enter only what the business is required to charge.', half: true },
      { name: 'service_charge_rate', label: 'Service charge (%)', type: 'number', default: 0, min: 0, max: 100, half: true },
      { name: 'hold_minutes', label: 'Booking hold (minutes)', type: 'number', default: 15, min: 5, max: 240, help: 'How long a guest has to pay before the dates are released.', half: true },
      { name: 'sort_order', label: 'Display order', type: 'number', default: 0, half: true },
      { name: 'published', label: 'Published on the website', type: 'boolean', default: false, column: true },
      { name: 'active', label: 'Active', type: 'boolean', default: true, column: true },
    ],
  },
  {
    key: 'buildings',
    table: 'buildings',
    title: 'Buildings',
    singular: 'building',
    path: '/admin/buildings',
    intro: 'Blocks or wings within a branch. Optional: use them only if a branch has more than one building.',
    permission: 'property.manage',
    branch: 'required',
    order: [{ column: 'sort_order' }, { column: 'name' }],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'description', label: 'Description', type: 'textarea' },
      sortOrder,
      active,
    ],
  },
  {
    key: 'floors',
    table: 'floors',
    title: 'Floors',
    singular: 'floor',
    path: '/admin/floors',
    intro: 'Floors inside a building, used for the allocation board and housekeeping rounds.',
    permission: 'property.manage',
    branch: 'required',
    order: [{ column: 'building_id' }, { column: 'level_number' }],
    fields: [
      {
        name: 'building_id',
        label: 'Building',
        type: 'ref',
        required: true,
        ref: { table: 'buildings', label: 'name', branchScoped: true },
        column: true,
      },
      { name: 'label', label: 'Label', type: 'text', required: true, column: true },
      { name: 'level_number', label: 'Level number', type: 'number', default: 0, half: true, column: true },
      sortOrder,
      active,
    ],
  },
  {
    key: 'unit-types',
    table: 'unit_types',
    title: 'Apartment types',
    singular: 'apartment type',
    path: '/admin/unit-types',
    intro: 'The categories guests browse and book. Each holds up to six guests. A type is bookable once it has a published rate plan and at least one unit.',
    permission: 'property.manage',
    branch: 'required',
    order: [{ column: 'sort_order' }, { column: 'name' }],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'slug', label: 'Web address (slug)', type: 'slug', required: true },
      { name: 'summary', label: 'One-line summary', type: 'text' },
      { name: 'description', label: 'Description', type: 'textarea' },
      { name: 'bedrooms', label: 'Bedrooms', type: 'number', required: true, default: 1, min: 0, max: 10, half: true, column: true },
      { name: 'bathrooms', label: 'Bathrooms', type: 'number', required: true, default: 1, min: 0, max: 10, half: true },
      { name: 'max_guests', label: 'Maximum guests', type: 'number', required: true, default: 2, min: 1, max: 6, half: true, column: true },
      { name: 'size_sqm', label: 'Size (m²)', type: 'number', nullable: true, min: 1, half: true },
      { name: 'bed_configuration', label: 'Beds', type: 'text', help: 'e.g. 1 king bed. Only what is actually installed.' },
      { name: 'cover_url', label: 'Cover photo', type: 'image', nullable: false },
      { name: 'cover_alt', label: 'Cover photo description', type: 'text', help: 'Describe the photo for accessibility.' },
      sortOrder,
      published,
      active,
    ],
  },
  {
    key: 'units',
    table: 'units',
    title: 'Units',
    singular: 'unit',
    path: '/admin/units',
    intro: 'The physical apartments you sell. Reservations are assigned to units, and a unit can never be double-booked.',
    permission: 'property.manage',
    branch: 'required',
    order: [{ column: 'code' }],
    fields: [
      { name: 'code', label: 'Unit number / code', type: 'text', required: true, column: true },
      { name: 'name', label: 'Display name', type: 'text' },
      { ...unitTypeRef, required: true, column: true },
      { name: 'building_id', label: 'Building', type: 'ref', nullable: true, ref: { table: 'buildings', label: 'name', branchScoped: true } },
      { name: 'floor_id', label: 'Floor', type: 'ref', nullable: true, ref: { table: 'floors', label: 'label', branchScoped: true } },
      { name: 'out_of_service', label: 'Out of service (cannot be sold)', type: 'boolean', default: false, column: true },
      { name: 'out_of_service_reason', label: 'Reason', type: 'text' },
      { name: 'notes', label: 'Internal notes', type: 'textarea' },
      sortOrder,
      active,
    ],
  },
  {
    key: 'photos',
    table: 'property_images',
    title: 'Photos',
    singular: 'photo',
    path: '/admin/photos',
    intro: 'Gallery photos for a branch or for one apartment type. Leave the apartment type empty for a branch-level photo.',
    permission: 'property.manage',
    branch: 'required',
    order: [{ column: 'unit_type_id' }, { column: 'sort_order' }],
    fields: [
      { name: 'url', label: 'Photo', type: 'image', required: true, column: true },
      { name: 'alt', label: 'Description', type: 'text', required: true, help: 'Describe the photo for accessibility.', column: true },
      { ...unitTypeRef, nullable: true, column: true },
      sortOrder,
      { name: 'published', label: 'Show on the website', type: 'boolean', default: true, column: true },
    ],
  },
  {
    key: 'amenities',
    table: 'amenities',
    title: 'Amenity catalogue',
    singular: 'amenity',
    path: '/admin/amenities',
    intro: 'The list of amenities that exist across the group. Adding one here does not advertise it: each branch and apartment type must confirm it separately.',
    permission: 'amenities.manage',
    branch: 'none',
    order: [{ column: 'category' }, { column: 'name' }],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'category', label: 'Category', type: 'text', default: 'general', column: true },
      { name: 'description', label: 'Description', type: 'text' },
      sortOrder,
    ],
  },
  {
    key: 'branch-amenities',
    table: 'branch_amenities',
    title: 'Branch amenities',
    singular: 'branch amenity',
    path: '/admin/branch-amenities',
    intro: 'Confirm what each branch really offers. Only confirmed amenities appear on the public website.',
    permission: 'amenities.manage',
    branch: 'required',
    order: [{ column: 'amenity_id' }],
    fields: [
      { name: 'amenity_id', label: 'Amenity', type: 'ref', required: true, ref: { table: 'amenities', label: 'name' }, column: true },
      { name: 'confirmed', label: 'Confirmed and available', type: 'boolean', default: false, column: true },
      { name: 'notes', label: 'Internal notes', type: 'textarea' },
    ],
  },
  {
    key: 'type-amenities',
    table: 'unit_type_amenities',
    title: 'Apartment amenities',
    singular: 'apartment amenity',
    path: '/admin/type-amenities',
    intro: 'Confirm what is actually inside each apartment type.',
    permission: 'amenities.manage',
    branch: 'required',
    order: [{ column: 'unit_type_id' }],
    fields: [
      { ...unitTypeRef, required: true, column: true },
      { name: 'amenity_id', label: 'Amenity', type: 'ref', required: true, ref: { table: 'amenities', label: 'name' }, column: true },
      { name: 'confirmed', label: 'Confirmed and available', type: 'boolean', default: false, column: true },
    ],
  },
  {
    key: 'services',
    table: 'services',
    title: 'Guest service catalogue',
    singular: 'service',
    path: '/admin/services',
    intro: 'Services the group may offer, such as transfers or laundry. Nothing is shown to guests until a branch confirms it.',
    permission: 'amenities.manage',
    branch: 'none',
    order: [{ column: 'category' }, { column: 'name' }],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'category', label: 'Category', type: 'text', default: 'general', column: true },
      { name: 'description', label: 'Description', type: 'text' },
      sortOrder,
    ],
  },
  {
    key: 'branch-services',
    table: 'branch_services',
    title: 'Branch services',
    singular: 'branch service',
    path: '/admin/branch-services',
    intro: 'Confirm which services a branch provides and, if guests can add them to a booking, what they cost. Leave the price empty for "on request".',
    permission: 'amenities.manage',
    branch: 'required',
    order: [{ column: 'service_id' }],
    fields: [
      { name: 'service_id', label: 'Service', type: 'ref', required: true, ref: { table: 'services', label: 'name' }, column: true },
      { name: 'confirmed', label: 'Confirmed and available', type: 'boolean', default: false, column: true },
      { name: 'price', label: 'Price', type: 'money', nullable: true, min: 0, half: true, column: true },
      {
        name: 'pricing_unit',
        label: 'Charged',
        type: 'select',
        default: 'per_stay',
        half: true,
        options: [
          { value: 'per_stay', label: 'Per stay' },
          { value: 'per_night', label: 'Per night' },
          { value: 'per_guest', label: 'Per guest' },
          { value: 'per_item', label: 'Per item' },
        ],
      },
      { name: 'bookable', label: 'Guests can add it when booking (needs a price)', type: 'boolean', default: false },
      { name: 'notes', label: 'Internal notes', type: 'textarea' },
    ],
  },
  {
    key: 'rate-plans',
    table: 'rate_plans',
    title: 'Rate plans',
    singular: 'rate plan',
    path: '/admin/rate-plans',
    intro: 'The nightly price for an apartment type and the rules around it. Amounts are in whole shillings.',
    permission: 'rates.manage',
    branch: 'required',
    order: [{ column: 'unit_type_id' }, { column: 'sort_order' }],
    fields: [
      { ...unitTypeRef, required: true, column: true },
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'code', label: 'Code', type: 'text', required: true, help: 'Short unique code, letters and numbers only.', half: true },
      { name: 'description', label: 'Description', type: 'text' },
      { name: 'nightly_rate', label: 'Nightly rate', type: 'money', required: true, min: 0, half: true, column: true },
      { name: 'weekend_rate', label: 'Weekend nightly rate (Fri & Sat)', type: 'money', nullable: true, min: 0, half: true },
      { name: 'weekly_discount_percent', label: 'Discount for 7+ nights (%)', type: 'number', default: 0, min: 0, max: 100, half: true },
      { name: 'monthly_discount_percent', label: 'Discount for 28+ nights (%)', type: 'number', default: 0, min: 0, max: 100, half: true },
      { name: 'min_nights', label: 'Minimum nights', type: 'number', default: 1, min: 1, half: true },
      { name: 'max_nights', label: 'Maximum nights', type: 'number', nullable: true, min: 1, half: true },
      { name: 'prepayment_percent', label: 'Paid online to confirm (%)', type: 'number', default: 100, min: 0, max: 100, help: '100 means the guest pays in full online.', half: true },
      { name: 'security_deposit', label: 'Security deposit', type: 'money', default: 0, min: 0, half: true },
      { name: 'refundable', label: 'Refundable', type: 'boolean', default: true },
      { name: 'cancellation_policy', label: 'Cancellation policy (shown to guests)', type: 'textarea' },
      { name: 'valid_from', label: 'Valid from', type: 'date', nullable: true, half: true },
      { name: 'valid_to', label: 'Valid until', type: 'date', nullable: true, half: true },
      sortOrder,
      published,
      active,
    ],
  },
  {
    key: 'seasonal-rates',
    table: 'seasonal_rates',
    title: 'Seasonal rates',
    singular: 'seasonal rule',
    path: '/admin/seasonal-rates',
    intro: 'Raise or lower prices for date ranges such as holidays or low season. When rules overlap, the higher priority wins.',
    permission: 'rates.manage',
    branch: 'required',
    order: [{ column: 'starts_on', ascending: false }],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'starts_on', label: 'From (first night)', type: 'date', required: true, half: true, column: true },
      { name: 'ends_on', label: 'To (last night)', type: 'date', required: true, half: true, column: true },
      {
        name: 'mode',
        label: 'How to price',
        type: 'select',
        required: true,
        default: 'percent',
        options: [
          { value: 'percent', label: 'Adjust the rate by a percentage' },
          { value: 'fixed', label: 'Use a fixed nightly rate' },
        ],
        column: true,
      },
      { name: 'percent_adjust', label: 'Percentage change', type: 'number', nullable: true, min: -100, max: 1000, help: 'Use 20 for +20% or -10 for -10%. Used when pricing by percentage.', half: true },
      { name: 'fixed_rate', label: 'Fixed nightly rate', type: 'money', nullable: true, min: 0, half: true },
      { ...unitTypeRef, nullable: true, help: 'Leave empty to apply to every apartment type in the branch.' },
      { name: 'rate_plan_id', label: 'Rate plan', type: 'ref', nullable: true, ref: { table: 'rate_plans', label: 'name', branchScoped: true }, help: 'Leave empty to apply to every rate plan.' },
      { name: 'min_nights', label: 'Minimum nights in this period', type: 'number', nullable: true, min: 1, half: true },
      { name: 'priority', label: 'Priority', type: 'number', default: 0, half: true },
      active,
    ],
  },
  {
    key: 'promotions',
    table: 'promotions',
    title: 'Promotions',
    singular: 'promotion',
    path: '/admin/promotions',
    intro: 'Discounts applied automatically, or by a promo code the guest enters.',
    permission: 'rates.manage',
    branch: 'required',
    order: [{ column: 'created_at', ascending: false }],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'description', label: 'Description', type: 'text' },
      { name: 'code', label: 'Promo code', type: 'text', nullable: true, help: 'Leave empty to apply automatically.', column: true },
      {
        name: 'discount_type',
        label: 'Discount type',
        type: 'select',
        required: true,
        default: 'percent',
        half: true,
        options: [
          { value: 'percent', label: 'Percentage off the room total' },
          { value: 'fixed', label: 'Fixed amount off the room total' },
        ],
      },
      { name: 'discount_value', label: 'Discount value', type: 'number', required: true, min: 0.01, half: true, column: true },
      { ...unitTypeRef, nullable: true, help: 'Leave empty to apply to every apartment type.' },
      { name: 'min_nights', label: 'Minimum nights', type: 'number', default: 1, min: 1, half: true },
      { name: 'max_uses', label: 'Maximum uses', type: 'number', nullable: true, min: 1, half: true },
      { name: 'stay_from', label: 'Stay from', type: 'date', nullable: true, half: true },
      { name: 'stay_to', label: 'Stay until', type: 'date', nullable: true, half: true },
      { name: 'bookable_from', label: 'Bookable from', type: 'datetime', nullable: true, half: true },
      { name: 'bookable_to', label: 'Bookable until', type: 'datetime', nullable: true, half: true },
      published,
      active,
    ],
  },
  {
    key: 'packages',
    table: 'packages',
    title: 'Packages',
    singular: 'package',
    path: '/admin/packages',
    intro: 'Fixed-price offers, such as a long-stay or celebration bundle. Describe only what is genuinely included.',
    permission: 'rates.manage',
    branch: 'required',
    order: [{ column: 'sort_order' }, { column: 'name' }],
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, column: true },
      { name: 'summary', label: 'Summary', type: 'text' },
      { name: 'inclusions', label: 'What is included', type: 'textarea' },
      { ...unitTypeRef, nullable: true },
      { name: 'nights', label: 'Nights', type: 'number', required: true, default: 1, min: 1, half: true, column: true },
      { name: 'price', label: 'Package price', type: 'money', required: true, min: 0, half: true, column: true },
      sortOrder,
      published,
      active,
    ],
  },
  {
    key: 'faqs',
    table: 'faqs',
    title: 'FAQs',
    singular: 'FAQ',
    path: '/admin/faqs',
    intro: 'Answers guests will see on the website. Leave the branch empty to show a question site-wide.',
    permission: 'content.manage',
    branch: 'optional',
    order: [{ column: 'sort_order' }],
    fields: [
      { name: 'question', label: 'Question', type: 'text', required: true, column: true },
      { name: 'answer', label: 'Answer', type: 'textarea', required: true },
      sortOrder,
      { name: 'published', label: 'Published', type: 'boolean', default: false, column: true },
    ],
  },
  {
    key: 'testimonials',
    table: 'testimonials',
    title: 'Testimonials',
    singular: 'testimonial',
    path: '/admin/testimonials',
    intro: 'Only add feedback from real guests, with their permission.',
    permission: 'content.manage',
    branch: 'optional',
    order: [{ column: 'sort_order' }],
    fields: [
      { name: 'guest_name', label: 'Guest name', type: 'text', required: true, column: true },
      { name: 'stay_label', label: 'Stay (e.g. month and year)', type: 'text' },
      { name: 'quote', label: 'Quote', type: 'textarea', required: true },
      { name: 'rating', label: 'Rating (1 to 5)', type: 'number', nullable: true, min: 1, max: 5, half: true, column: true },
      sortOrder,
      { name: 'published', label: 'Published', type: 'boolean', default: false, column: true },
    ],
  },
  {
    key: 'banners',
    table: 'banners',
    title: 'Promo banners',
    singular: 'banner',
    path: '/admin/banners',
    intro: 'A short message shown across the top of the website for a period.',
    permission: 'content.manage',
    branch: 'optional',
    order: [{ column: 'created_at', ascending: false }],
    fields: [
      { name: 'message', label: 'Message', type: 'text', required: true, column: true },
      { name: 'link_label', label: 'Link text', type: 'text', half: true },
      { name: 'link_url', label: 'Link address', type: 'text', half: true, help: 'A page on this site, e.g. /book.' },
      { name: 'starts_at', label: 'Show from', type: 'datetime', nullable: true, half: true },
      { name: 'ends_at', label: 'Show until', type: 'datetime', nullable: true, half: true },
      { name: 'published', label: 'Published', type: 'boolean', default: false, column: true },
    ],
  },
  {
    key: 'corporate-accounts',
    table: 'corporate_accounts',
    title: 'Corporate accounts',
    singular: 'corporate account',
    path: '/admin/corporate-accounts',
    intro: 'Companies and organisations that book regularly. Link guests to an account and attach it to reservations for billing.',
    permission: 'guests.manage',
    branch: 'required',
    order: [{ column: 'name' }],
    noDelete: true,
    fields: [
      { name: 'name', label: 'Company name', type: 'text', required: true, column: true },
      { name: 'contact_name', label: 'Contact person', type: 'text', half: true, column: true },
      { name: 'phone', label: 'Phone', type: 'text', half: true },
      { name: 'email', label: 'Email', type: 'text' },
      { name: 'billing_address', label: 'Billing address', type: 'textarea' },
      { name: 'tax_number', label: 'Tax number (TIN)', type: 'text', half: true },
      { name: 'payment_terms_days', label: 'Payment terms (days)', type: 'number', default: 0, min: 0, max: 180, half: true },
      { name: 'discount_percent', label: 'Agreed discount (%)', type: 'number', default: 0, min: 0, max: 100, help: 'Recorded for the team. Apply it through a rate plan or promotion so guests are quoted correctly.', half: true },
      { name: 'notes', label: 'Notes', type: 'textarea' },
      active,
    ],
  },
  {
    key: 'guests',
    table: 'guests',
    title: 'Guests',
    singular: 'guest',
    path: '/admin/guests',
    intro: 'Guest records are kept per branch. Online bookings create them automatically; add walk-ins here.',
    permission: 'guests.manage',
    branch: 'required',
    order: [{ column: 'created_at', ascending: false }],
    noDelete: true,
    fields: [
      { name: 'full_name', label: 'Full name', type: 'text', required: true, column: true },
      { name: 'email', label: 'Email', type: 'text', half: true, column: true },
      { name: 'phone', label: 'Phone', type: 'text', half: true, column: true },
      { name: 'nationality', label: 'Nationality', type: 'text', half: true },
      {
        name: 'id_type',
        label: 'ID type',
        type: 'select',
        half: true,
        options: [
          { value: '', label: 'Not recorded' },
          { value: 'national_id', label: 'National ID' },
          { value: 'passport', label: 'Passport' },
          { value: 'driving_permit', label: 'Driving permit' },
          { value: 'other', label: 'Other' },
        ],
      },
      { name: 'id_number', label: 'ID number', type: 'text' },
      { name: 'corporate_account_id', label: 'Corporate account', type: 'ref', nullable: true, ref: { table: 'corporate_accounts', label: 'name', branchScoped: true } },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
  },
  {
    key: 'unit-blocks',
    table: 'unit_blocks',
    title: 'Unit blocks',
    singular: 'block',
    path: '/admin/unit-blocks',
    intro: 'Dates a unit cannot be sold, such as maintenance or owner use. Blocks cannot overlap existing reservations.',
    permission: 'maintenance.manage',
    branch: 'required',
    order: [{ column: 'starts_on', ascending: false }],
    fields: [
      { name: 'unit_id', label: 'Unit', type: 'ref', required: true, ref: { table: 'units', label: 'code', branchScoped: true }, column: true },
      { name: 'starts_on', label: 'First blocked night', type: 'date', required: true, half: true, column: true },
      { name: 'ends_on', label: 'Last blocked night', type: 'date', required: true, half: true, column: true },
      { name: 'reason', label: 'Reason', type: 'text', column: true },
    ],
  },
]

export const RESOURCE_MAP = new Map(RESOURCES.map((r) => [r.key, r]))
export const resourceByPath = (path: string) => RESOURCES.find((r) => r.path === path)

export const BOOLEAN_OPTIONS = yesNo

export const MEDIA_BUCKET = 'tour-media'
export function mediaPrefix() {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}/`
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}(:\d{2})?$/
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/

/** Zod schema for a resource's editable fields (plus branch_id where applicable). */
export function buildSchema(resource: Resource) {
  const shape: Record<string, z.ZodType> = {}
  for (const f of resource.fields) {
    let s: z.ZodType
    switch (f.type) {
      case 'boolean':
        s = z.boolean()
        break
      case 'number':
      case 'money': {
        let n = z.number({ error: `Enter ${f.label.toLowerCase()}.` })
        if (f.type === 'money') n = n.int('Enter a whole number of shillings.')
        if (f.min !== undefined) n = n.min(f.min)
        if (f.max !== undefined) n = n.max(f.max)
        s = f.nullable ? n.nullable() : n
        break
      }
      case 'select': {
        const values = (f.options ?? []).map((o) => o.value)
        s = z.string().refine((v) => values.includes(v), `Choose a valid ${f.label.toLowerCase()}.`)
        break
      }
      case 'ref':
        s = f.nullable ? z.union([z.uuid(), z.null()]) : z.uuid(`Choose ${f.label.toLowerCase()}.`)
        break
      case 'date':
        s = f.nullable ? z.union([z.string().regex(DATE), z.null()]) : z.string().regex(DATE, `Enter ${f.label.toLowerCase()}.`)
        break
      case 'datetime':
        s = f.nullable ? z.union([z.string().regex(DATETIME), z.null()]) : z.string().regex(DATETIME)
        break
      case 'time':
        s = z.string().regex(TIME, `Enter ${f.label.toLowerCase()}.`)
        break
      case 'slug':
        s = z.string().trim().toLowerCase().regex(SLUG, 'Use lowercase letters, numbers and single hyphens.')
        break
      case 'image':
        s = z
          .string()
          .max(2000)
          .refine((v) => v === '' || v.startsWith(mediaPrefix()), 'Please use an uploaded photo.')
        if (f.required) s = (s as z.ZodString).refine((v) => v !== '', `${f.label} is required.`)
        break
      case 'textarea':
      case 'text':
      default: {
        let t = z.string().trim().max(f.type === 'textarea' ? 10000 : 500)
        if (f.required) t = t.min(1, `${f.label} is required.`)
        s = f.nullable ? z.union([t, z.null()]) : t
      }
    }
    shape[f.name] = s
  }
  if (resource.branch === 'required') shape.branch_id = z.uuid('Choose a branch.')
  if (resource.branch === 'optional') shape.branch_id = z.union([z.uuid(), z.null()])
  return z.object(shape).strict()
}

/** Before validation: empty input for an optional field means null. */
export function normaliseInput(resource: Resource, values: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...values }
  for (const f of resource.fields) {
    const v = out[f.name]
    if (f.nullable && (v === '' || v === undefined)) out[f.name] = null
  }
  if ((resource.branch === 'optional') && (out.branch_id === '' || out.branch_id === undefined)) out.branch_id = null
  return out
}

/** After validation: datetime-local strings are Kampala time (UTC+3, no DST); store as ISO. */
export function toStorageValues(resource: Resource, values: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...values }
  for (const f of resource.fields) {
    const v = out[f.name]
    if (f.type === 'datetime' && typeof v === 'string' && v) out[f.name] = `${v.length === 16 ? `${v}:00` : v}+03:00`
  }
  return out
}
