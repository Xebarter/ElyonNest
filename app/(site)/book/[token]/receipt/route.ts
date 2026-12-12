import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getReservationByToken } from '@/lib/booking/public-reservation'
import { loadReceiptData } from '@/lib/payments/receipt-data'
import { buildReceiptPdf } from '@/lib/payments/receipt-pdf'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const reservation = await getReservationByToken(token)
  if (!reservation) return new NextResponse('Not found', { status: 404 })
  const data = await loadReceiptData(createAdminClient(), reservation.id)
  if (!data) return new NextResponse('No payments have been received for this reservation yet.', { status: 404 })
  const pdf = await buildReceiptPdf(data)
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="receipt-${reservation.reference}.pdf"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}
