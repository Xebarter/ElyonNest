# Elyon Nest

Premium serviced apartments in Kampala (Kansanga / Diplomat Church Road and Munyonyo): a public website with live booking, and a management console for the team.

Stack: Next.js 16 (App Router), React 19, Tailwind 4, Supabase (Postgres, Auth, Storage), Paytota for online payments, Resend for guest email.

## Setup

1. `pnpm install` (or `npm install`).
2. Copy `.env.example` to `.env.local` and fill it in. See the notes inside it.
3. In the Supabase SQL editor, run the files in `supabase/` in order: `0001` … `0006`. They are safe to re-run.
4. Create your first administrator: sign up the user in Supabase Auth, then in SQL:
   ```sql
   insert into public.staff_assignments (user_id, branch_id, role)
   select id, null, 'super_admin' from auth.users where email = 'you@example.com';
   ```
   Everyone else is invited from **Staff & roles** in the console.
5. `pnpm dev`, open `/admin`.

The migrations seed only the two branches. Everything else (apartment types, units, rates, amenities, services, photos) is entered by you in the console, and nothing is shown to guests until it is published. Amenities and services are never advertised until an administrator marks them available.

## Scripts

- `pnpm dev` / `pnpm build` / `pnpm start`
- `pnpm typecheck`, `pnpm lint`
- `pnpm test`: runs every migration in an in-memory Postgres (pglite) and tests permissions, branch isolation, double-booking prevention, pricing, holds, payments, refunds, webhook idempotency and reports.

## Paytota

- Set `PAYTOTA_SECRET_KEY`, `PAYTOTA_BRAND_ID`, `NEXT_PUBLIC_SITE_URL`.
- Webhook (success callback) is `<NEXT_PUBLIC_SITE_URL>/api/payments/paytota/webhook`. It is set on each purchase, so nothing needs configuring in the Paytota dashboard.
- Signatures are verified with the account public key: put the PEM in `PAYTOTA_WEBHOOK_PUBLIC_KEY` as one quoted line with `\n` for line breaks, or leave it empty to fetch it from `PAYTOTA_PUBLIC_KEY_URL`.
- Verify `PAYTOTA_MINOR_UNIT_FACTOR` against your account with a small live test payment before opening bookings.
- Online refunds are recorded in the console and must be sent back through Paytota manually.

See `docs/platform-architecture.md` for how the pieces fit together.
