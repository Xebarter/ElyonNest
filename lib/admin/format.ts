export function money(amount: number | null | undefined, currency = 'UGX') {
  return `${currency} ${new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(Number(amount ?? 0))}`
}

export function kampalaDateTime(iso: string | null | undefined) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' })
}

export function shortDate(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' })
}

export const STATUS_LABEL: Record<string, string> = {
  hold: 'Held',
  confirmed: 'Confirmed',
  checked_in: 'In house',
  checked_out: 'Checked out',
  cancelled: 'Cancelled',
  expired: 'Expired',
  no_show: 'No show',
}

export function statusBadge(status: string) {
  const tone = status === 'confirmed' || status === 'checked_in' ? 'ok' : status === 'hold' ? 'warn' : status === 'cancelled' || status === 'no_show' || status === 'expired' ? 'bad' : ''
  return { label: STATUS_LABEL[status] ?? status, tone }
}

export const SOURCE_LABEL: Record<string, string> = {
  website: 'Website',
  front_desk: 'Front desk',
  phone: 'Phone',
  whatsapp: 'WhatsApp',
  walk_in: 'Walk-in',
  corporate: 'Corporate',
}

export const METHOD_LABEL: Record<string, string> = {
  online: 'Online (Paytota)',
  mobile_money: 'Mobile money',
  card: 'Card',
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  other: 'Other',
}

export const KIND_LABEL: Record<string, string> = {
  payment: 'Payment',
  deposit: 'Security deposit',
  refund: 'Refund',
  deposit_return: 'Deposit returned',
}
