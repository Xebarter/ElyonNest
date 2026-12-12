import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

export type ReceiptLine = {
  number: string
  kind: string
  method: string
  amount: number
  currency: string
  at: string
  reference: string
}

export type ReceiptData = {
  branch: { name: string; address: string; phone: string; email: string }
  reservation: { reference: string; guest: string; check_in: string; check_out: string; unit_type: string; total: number; currency: string }
  lines: ReceiptLine[]
  paid: number
}

const METHOD_LABEL: Record<string, string> = {
  online: 'Online payment',
  mobile_money: 'Mobile money',
  card: 'Card',
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  other: 'Other',
}
const KIND_LABEL: Record<string, string> = { payment: 'Payment', deposit: 'Security deposit', refund: 'Refund', deposit_return: 'Deposit returned' }

// Standard PDF fonts only cover Latin-1; anything else would throw when drawing.
const safe = (s: string) => s.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?')
const money = (n: number, c: string) => `${c} ${new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(n)}`

export async function buildReceiptPdf(data: ReceiptData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([595, 842])
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const ink = rgb(0.1, 0.1, 0.1)
  const muted = rgb(0.4, 0.4, 0.4)
  const left = 48
  const right = 547
  let y = 790

  const text = (s: string, x: number, size = 10, font = regular, color = ink) =>
    page.drawText(safe(s), { x, y, size, font, color })
  const rightText = (s: string, size = 10, font = regular) => {
    const t = safe(s)
    page.drawText(t, { x: right - font.widthOfTextAtSize(t, size), y, size, font, color: ink })
  }

  text('Elyon Nest', left, 22, bold)
  y -= 18
  text(data.branch.name, left, 11, regular, muted)
  y -= 14
  if (data.branch.address) {
    text(data.branch.address, left, 9, regular, muted)
    y -= 12
  }
  const contact = [data.branch.phone, data.branch.email].filter(Boolean).join('  ·  ')
  if (contact) {
    text(contact, left, 9, regular, muted)
    y -= 12
  }
  y -= 16
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1, color: ink })
  y -= 28

  text('PAYMENT RECEIPT', left, 14, bold)
  y -= 24
  const meta: [string, string][] = [
    ['Reservation', data.reservation.reference],
    ['Guest', data.reservation.guest],
    ['Apartment', data.reservation.unit_type],
    ['Stay', `${data.reservation.check_in} to ${data.reservation.check_out}`],
  ]
  for (const [k, v] of meta) {
    text(k, left, 10, regular, muted)
    text(v, left + 110, 10, bold)
    y -= 16
  }
  y -= 14

  text('Receipt', left, 9, bold)
  text('Type', left + 120, 9, bold)
  text('Method', left + 230, 9, bold)
  text('Date', left + 340, 9, bold)
  const amountHeader = 'Amount'
  page.drawText(amountHeader, { x: right - bold.widthOfTextAtSize(amountHeader, 9), y, size: 9, font: bold, color: ink })
  y -= 8
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.5, color: muted })
  y -= 16

  for (const line of data.lines) {
    if (y < 120) break
    const sign = line.kind === 'refund' || line.kind === 'deposit_return' ? '-' : ''
    text(line.number || 'pending', left, 9)
    text(KIND_LABEL[line.kind] ?? line.kind, left + 120, 9)
    text(METHOD_LABEL[line.method] ?? line.method, left + 230, 9)
    text(line.at.slice(0, 10), left + 340, 9)
    rightText(`${sign}${money(line.amount, line.currency)}`, 9)
    y -= 15
    if (line.reference) {
      text(`Ref: ${line.reference}`, left + 120, 8, regular, muted)
      y -= 12
    }
  }

  y -= 10
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.5, color: muted })
  y -= 20
  text('Stay total', left + 340, 10, regular, muted)
  rightText(money(data.reservation.total, data.reservation.currency))
  y -= 16
  text('Net received', left + 340, 10, bold)
  rightText(money(data.paid, data.reservation.currency), 10, bold)
  y -= 16
  const outstanding = Math.max(0, data.reservation.total - data.paid)
  text('Balance remaining', left + 340, 10, regular, muted)
  rightText(money(outstanding, data.reservation.currency))

  page.drawText('Thank you for staying with Elyon Nest. Please keep this receipt for your records.', {
    x: left,
    y: 56,
    size: 8,
    font: regular,
    color: muted,
  })
  return pdf.save()
}
