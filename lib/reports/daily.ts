import type { SupabaseClient } from '@supabase/supabase-js'

export type DailyRow = { day: string; available: number; sold: number; room_revenue: number; collected: number; refunded: number }

export type Summary = {
  availableNights: number
  soldNights: number
  roomRevenue: number
  collected: number
  refunded: number
  netCollected: number
  occupancy: number // 0..1
  adr: number
  revpar: number
}

/** Pure arithmetic over the database's daily rows, so the same numbers feed the dashboard, reports and CSV. */
export function summarise(rows: DailyRow[]): Summary {
  const availableNights = rows.reduce((s, r) => s + r.available, 0)
  const soldNights = rows.reduce((s, r) => s + r.sold, 0)
  const roomRevenue = rows.reduce((s, r) => s + r.room_revenue, 0)
  const collected = rows.reduce((s, r) => s + r.collected, 0)
  const refunded = rows.reduce((s, r) => s + r.refunded, 0)
  return {
    availableNights,
    soldNights,
    roomRevenue,
    collected,
    refunded,
    netCollected: collected - refunded,
    occupancy: availableNights ? soldNights / availableNights : 0,
    adr: soldNights ? Math.round(roomRevenue / soldNights) : 0,
    revpar: availableNights ? Math.round(roomRevenue / availableNights) : 0,
  }
}

export async function getDaily(supabase: SupabaseClient, branchId: string | null, from: string, to: string): Promise<DailyRow[] | null> {
  const { data, error } = await supabase.rpc('report_daily', { p_branch: branchId, p_from: from, p_to: to })
  if (error || !data) return null
  return (data as Record<string, unknown>[]).map((r) => ({
    day: String(r.day),
    available: Number(r.available),
    sold: Number(r.sold),
    room_revenue: Number(r.room_revenue),
    collected: Number(r.collected),
    refunded: Number(r.refunded),
  }))
}

/** Spreadsheet formula injection guard plus RFC 4180 quoting. */
export function csvCell(value: unknown) {
  let s = value === null || value === undefined ? '' : String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export const toCsv = (header: string[], rows: unknown[][]) => [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
