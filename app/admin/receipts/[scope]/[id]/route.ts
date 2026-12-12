import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getStaffContext } from '@/lib/auth/session'
import { loadReceiptData } from '@/lib/payments/receipt-data'
import { buildReceiptPdf } from '@/lib/payments/receipt-pdf'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * Staff receipt download. Uses the signed-in user's client, so Row Level Security decides whether
 * this person may see the payment at all (payments.view for the branch).
 * /admin/receipts/reservation/<reservation id>  → every payment on the booking
 * /admin/receipts/payment/<payment id>          → one payment
 */
export async function GET(_request: Request, { params }: { params: Promise<{ scope: string; id: string }> }) {
  const { scope, id } = await params
  if (!(await getStaffContext())) return new NextResponse('Unauthorised', { status: 401 })
  if (!z.uuid().safeParse(id).success || (scope !== 'reservation' && scope !== 'payment')) return new NextResponse('Not found', { status: 404 })

  const supabase = await createClient()
  let reservationId = id
  let paymentId: string | undefined
  if (scope === 'payment') {
    const { data } = await supabase.from('payments').select('reservation_id').eq('id', id).maybeSingle()
    if (!data) return new NextResponse('Not found', { status: 404 })
    reservationId = (data as { reservation_id: string }).reservation_id
    paymentId = id
  }
  const receipt = await loadReceiptData(supabase, reservationId, paymentId)
  if (!receipt) return new NextResponse('Not found', { status: 404 })
  const pdf = await buildReceiptPdf(receipt)
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="receipt-${receipt.reservation.reference}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
