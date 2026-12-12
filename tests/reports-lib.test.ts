import { describe, expect, it } from 'vitest'
import { csvCell, summarise, toCsv } from '../lib/reports/daily'

describe('report arithmetic', () => {
  it('computes occupancy, ADR and RevPAR from daily rows', () => {
    const s = summarise([
      { day: '2026-01-01', available: 10, sold: 5, room_revenue: 500000, collected: 300000, refunded: 0 },
      { day: '2026-01-02', available: 10, sold: 10, room_revenue: 1100000, collected: 800000, refunded: 100000 },
    ])
    expect(s.occupancy).toBeCloseTo(0.75)
    expect(s.adr).toBe(106667) // 1,600,000 / 15 sold nights
    expect(s.revpar).toBe(80000) // 1,600,000 / 20 available
    expect(s.netCollected).toBe(1000000)
  })

  it('does not divide by zero', () => {
    expect(summarise([])).toMatchObject({ occupancy: 0, adr: 0, revpar: 0 })
  })
})

describe('csv export', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"')
  })

  it('neutralises spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe('"\'=HYPERLINK(""http://evil"")"')
    expect(csvCell('+1')).toBe("'+1")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
  })

  it('builds rows with a header', () => {
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe('a,b\r\n1,x\r\n')
  })
})
