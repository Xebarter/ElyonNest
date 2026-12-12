# Elyon Nest — platform architecture

Two products in one Next.js 16 app, backed by Supabase (Postgres + Auth + Storage):

- **Public website** (`app/(site)`, `app/page.tsx`): branches, apartment types, live availability, booking and payment.
- **Management console** (`app/admin`): reservations, front desk, point of sale, payments, reports, property, pricing, website content, staff.

## Where the rules live

The database is the source of truth. The app is a thin layer over it.

| Concern | Where it is enforced |
| --- | --- |
| Who can see/change what | Row Level Security + `has_permission(branch, permission)` (`0002_identity.sql`). `lib/auth/permissions.ts` only drives the UI and `tests/permissions-sync.test.ts` fails if the two drift. |
| Branch isolation | Every branch-owned table carries `branch_id`; policies require a matching assignment (null branch = head office). Same-branch triggers stop cross-branch references. |
| No double booking | Exclusion constraint `reservations_no_overlap` on `(unit_id, daterange(check_in, check_out))` for hold/confirmed/checked-in. Holds loop over candidate units and rely on the constraint, so concurrent requests cannot collide. |
| Prices | `quote_stay` (one implementation for website quotes, holds and staff bookings): weekend rate, seasonal rules, long-stay discounts, promo codes, extras, service charge, tax, prepayment percent, deposit. |
| Money | Append-only `payments` ledger guarded by triggers (no edits, no deletes, refunds cannot exceed the amount paid, cash needs an open shift). Receipts are numbered per branch and year by a trigger. |
| Webhook idempotency | `payment_events` unique `(provider, event_id)` inside `complete_online_payment`. |
| Notifications | `notifications` outbox filled by a trigger; delivered by the server through Resend. One row per reservation and kind. |

## Migrations (apply in order in the Supabase SQL editor)

1. `0001_tour_setup.sql` – homepage stories and media bucket.
2. `0002_identity.sql` – profiles, staff assignments, roles, permission helpers, audit log, rate limiter.
3. `0003_property.sql` – branches, buildings, floors, unit types, units, amenities, services, rate plans, promotions, packages, content.
4. `0004_booking.sql` – guests, corporate accounts, reservations, availability, quoting, holds, confirmation.
5. `0005_payments.sql` – cashier shifts, payments ledger, receipts, folio charges, online payment functions.
6. `0006_reports_notifications.sql` – `report_daily`, email outbox.

All migrations are re-runnable. Every one is exercised by the pglite suite in `tests/`.

## Server-side privilege

The user-scoped Supabase client (RLS applies) is used for everything staff do. The service role is used only for:

- the Paytota webhook and reconcile job (`complete_online_payment`),
- starting an online checkout and confirming a no-deposit booking from the guest page (the guest is identified by an unguessable 64-hex token),
- cron routes, the email outbox, and staff invitations.

Functions that only the server may call are revoked from `anon` and `authenticated` in SQL.

## Booking and payment flow

1. Guest searches → `search_availability` (counts free units) and `quote_stay` (price).
2. Guest details → `create_booking_hold` creates a `hold` for the branch's hold window and redirects to `/book/<token>`.
3. Pay → `create_online_payment` makes a pending ledger row, Paytota creates a purchase, the guest pays on Paytota.
4. Paytota calls `/api/payments/paytota/webhook` → signature verified over the raw body → `complete_online_payment` (idempotent) marks the payment succeeded, issues the receipt and confirms the reservation. If the dates were re-sold in the meantime the payment is kept and flagged `paid_but_dates_unavailable` for refund.
5. A daily reconcile job asks Paytota about checkouts that never reported back.
6. Unpaid holds expire (lazily on every booking attempt and via the cron route).

Front-desk bookings use the same hold, then are paid or confirmed in the console.

## Scheduled jobs

`vercel.json` runs three jobs daily (the Hobby plan limit). On a plan that allows it, run them more often: expire holds and send notifications every few minutes, reconcile payments every 10 minutes. All three require `Authorization: Bearer $CRON_SECRET`.

## Time

Kampala is UTC+3 with no daylight saving. "Today" is computed in Kampala time, and `datetime-local` inputs in the console are stored as `+03:00`.
