import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { requirePermissionPage } from '@/lib/auth/session'
import { getActiveBranchId, listAccessibleBranches } from '@/lib/admin/branch-scope'
import { addDays, nightsBetween, todayKampala } from '@/lib/booking/params'
import { money } from '@/lib/admin/format'
import { NewBookingForm } from './new-booking-form'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'New booking | Elyon Nest' }

type Quote = { error?: string; nights: number; total: number; due_now: number; security_deposit: number; currency: string; promotion_discount: number }
const DATE = /^\d{4}-\d{2}-\d{2}$/

export default async function NewBookingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams
  const ctx = await requirePermissionPage('reservations.manage')
  const branches = await listAccessibleBranches()
  const active = await getActiveBranchId(ctx, branches)
  const branch = branches.find((b) => b.id === active)

  if (!branch) {
    return (
      <div className="adm-workspace">
        <div className="adm-heading">
          <div>
            <span className="adm-kicker">Front desk</span>
            <h1>New booking</h1>
            <p>Choose a branch from the switcher at the top first. A booking always belongs to one branch.</p>
          </div>
        </div>
      </div>
    )
  }

  const today = todayKampala()
  const checkIn = sp.in && DATE.test(sp.in) ? sp.in : ''
  const checkOut = sp.out && DATE.test(sp.out) ? sp.out : ''
  const adults = Math.min(6, Math.max(1, Number(sp.adults) || 2))
  const children = Math.min(5, Math.max(0, Number(sp.children) || 0))
  const promo = (sp.promo ?? '').trim().slice(0, 40)
  const valid = checkIn && checkOut && checkIn >= today && checkOut > checkIn && nightsBetween(checkIn, checkOut) <= 365

  const supabase = await createClient()
  const guests = adults + children

  let offers: { typeId: string; typeName: string; left: number; plans: { id: string; name: string; refundable: boolean; quote: Quote }[] }[] = []
  if (valid) {
    await supabase.rpc('release_expired_holds', { p_branch: branch.id })
    const { data: avail } = await supabase.rpc('search_availability', { p_branch: branch.id, p_check_in: checkIn, p_check_out: checkOut, p_guests: guests })
    const free = new Map(((avail ?? []) as { unit_type_id: string; available: number }[]).map((a) => [a.unit_type_id, a.available]))
    if (free.size) {
      const [{ data: types }, { data: plans }] = await Promise.all([
        supabase.from('unit_types').select('id, name').in('id', [...free.keys()]).order('sort_order').order('name'),
        supabase.from('rate_plans').select('id, name, refundable, unit_type_id').in('unit_type_id', [...free.keys()]).eq('active', true).order('sort_order'),
      ])
      offers = await Promise.all(
        ((types ?? []) as { id: string; name: string }[]).map(async (t) => ({
          typeId: t.id,
          typeName: t.name,
          left: free.get(t.id) ?? 0,
          plans: await Promise.all(
            ((plans ?? []) as { id: string; name: string; refundable: boolean; unit_type_id: string }[])
              .filter((p) => p.unit_type_id === t.id)
              .map(async (p) => {
                const { data } = await supabase.rpc('quote_stay', {
                  p_rate_plan: p.id,
                  p_check_in: checkIn,
                  p_check_out: checkOut,
                  p_guests: guests,
                  p_promo: promo || null,
                  p_services: [],
                })
                return { id: p.id, name: p.name, refundable: p.refundable, quote: (data ?? { error: 'unavailable' }) as Quote }
              }),
          ),
        })),
      )
    }
  }

  const chosenPlan = sp.plan && sp.type ? offers.find((o) => o.typeId === sp.type)?.plans.find((p) => p.id === sp.plan) : undefined
  const chosenType = chosenPlan ? offers.find((o) => o.typeId === sp.type) : undefined

  let units: { id: string; code: string }[] = []
  let corporate: { id: string; name: string }[] = []
  if (chosenType) {
    const [{ data: u }, { data: c }] = await Promise.all([
      supabase.from('units').select('id, code').eq('unit_type_id', chosenType.typeId).eq('active', true).eq('out_of_service', false).order('sort_order').order('code'),
      supabase.from('corporate_accounts').select('id, name').eq('branch_id', branch.id).eq('active', true).order('name'),
    ])
    const checks = await Promise.all(
      ((u ?? []) as { id: string; code: string }[]).map(async (unit) => {
        const { data: free } = await supabase.rpc('unit_is_free', { p_unit: unit.id, p_in: checkIn, p_out: checkOut })
        return free === true ? unit : null
      }),
    )
    units = checks.filter((x): x is { id: string; code: string } => x !== null)
    corporate = (c ?? []) as { id: string; name: string }[]
  }

  const keep = (extra: Record<string, string>) => new URLSearchParams({ in: checkIn, out: checkOut, adults: String(adults), children: String(children), ...(promo ? { promo } : {}), ...extra }).toString()

  return (
    <div className="adm-workspace">
      <div className="adm-heading">
        <div>
          <span className="adm-kicker">
            <Link href="/admin/reservations">Reservations</Link> · {branch.name}
          </span>
          <h1>New booking</h1>
          <p>Check what is free, pick a rate, then enter the guest. The apartment is held while you take payment or confirm.</p>
        </div>
      </div>

      <form method="get" className="adm-toolbar">
        <label className="adm-muted">
          Check-in <input className="adm-input" type="date" name="in" min={today} defaultValue={checkIn} required />
        </label>
        <label className="adm-muted">
          Check-out <input className="adm-input" type="date" name="out" min={addDays(today, 1)} defaultValue={checkOut} required />
        </label>
        <label className="adm-muted">
          Adults <input className="adm-input" type="number" name="adults" min={1} max={6} defaultValue={adults} style={{ minWidth: 70 }} />
        </label>
        <label className="adm-muted">
          Children <input className="adm-input" type="number" name="children" min={0} max={5} defaultValue={children} style={{ minWidth: 70 }} />
        </label>
        <label className="adm-muted">
          Promo code <input className="adm-input" name="promo" defaultValue={promo} maxLength={40} />
        </label>
        <button className="adm-button">Check availability</button>
      </form>

      {!valid ? (
        <p className="adm-message">Enter the dates to see availability. Check-in cannot be in the past.</p>
      ) : offers.length === 0 ? (
        <p className="adm-message">Nothing is free at {branch.name} for those dates and party size.</p>
      ) : (
        <div className="adm-split">
          <div style={{ display: 'grid', gap: 14 }}>
            {offers.map((o) => (
              <div className="adm-card" key={o.typeId}>
                <div className="adm-card-head">
                  <h2>{o.typeName}</h2>
                  <span className="adm-badge">{o.left} free</span>
                </div>
                <div className="adm-table-wrap">
                  <table className="adm-table">
                    <tbody>
                      {o.plans.length === 0 ? (
                        <tr>
                          <td className="adm-muted">No active rate plan. Add one under Pricing.</td>
                        </tr>
                      ) : null}
                      {o.plans.map((p) => (
                        <tr key={p.id} className={chosenPlan?.id === p.id ? 'selected' : ''}>
                          <td>
                            <strong>{p.name}</strong>
                            <div className="adm-muted">{p.refundable ? 'Refundable' : 'Non-refundable'}</div>
                          </td>
                          {p.quote.error ? (
                            <td className="adm-muted" colSpan={2}>
                              Not available for this stay ({p.quote.error.replace(/_/g, ' ')})
                            </td>
                          ) : (
                            <>
                              <td className="num">
                                <strong>{money(p.quote.total, p.quote.currency)}</strong>
                                <div className="adm-muted">
                                  {p.quote.nights} night{p.quote.nights === 1 ? '' : 's'} · due now {money(p.quote.due_now, p.quote.currency)}
                                </div>
                              </td>
                              <td className="num">
                                <Link className="adm-button secondary small" href={`/admin/reservations/new?${keep({ type: o.typeId, plan: p.id })}`}>
                                  Select
                                </Link>
                              </td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>

          {chosenPlan && chosenType ? (
            <NewBookingForm
              branchId={branch.id}
              typeId={chosenType.typeId}
              planId={chosenPlan.id}
              checkIn={checkIn}
              checkOut={checkOut}
              adults={adults}
              childCount={children}
              promo={promo}
              summary={`${chosenType.typeName} · ${chosenPlan.name} · ${chosenPlan.quote.nights} night${chosenPlan.quote.nights === 1 ? '' : 's'} · ${money(chosenPlan.quote.total, chosenPlan.quote.currency)}`}
              units={units}
              corporate={corporate}
            />
          ) : (
            <div className="adm-card">
              <p className="adm-muted">Select a rate on the left to enter the guest’s details.</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
