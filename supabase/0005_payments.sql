-- Elyon Nest 0005: payments ledger, receipts, refunds, deposits, folio charges, cashier shifts and
-- idempotent online payment completion. Apply after 0004_booking.sql. Safe to re-run.
--
-- Money rules enforced here (not only in application code):
--   * payments are append-only: rows are never deleted and amounts/methods never change;
--   * a refund can never exceed what was paid, and a payment can never exceed the balance;
--   * the same provider event or manual reference can never be recorded twice;
--   * cash can only be taken or returned by a cashier with an open shift.

-- ---------------------------------------------------------------------------
-- Cashier shifts
-- ---------------------------------------------------------------------------
create table if not exists public.cashier_shifts (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete restrict,
  cashier_id uuid not null references auth.users (id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  opening_float bigint not null default 0 check (opening_float >= 0),
  closed_at timestamptz,
  closed_by uuid references auth.users (id) on delete set null,
  expected_cash bigint,
  counted_cash bigint check (counted_cash is null or counted_cash >= 0),
  variance bigint,
  note text not null default '',
  created_at timestamptz not null default now(),
  check ((status = 'open') = (closed_at is null))
);
-- One open shift per cashier per branch.
create unique index if not exists cashier_shifts_one_open on public.cashier_shifts (branch_id, cashier_id) where status = 'open';
create index if not exists cashier_shifts_branch_idx on public.cashier_shifts (branch_id, opened_at desc);

-- ---------------------------------------------------------------------------
-- Payments ledger
-- ---------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete restrict,
  reservation_id uuid not null references public.reservations (id) on delete restrict,
  kind text not null check (kind in ('payment', 'deposit', 'refund', 'deposit_return')),
  method text not null check (method in ('online', 'mobile_money', 'card', 'cash', 'bank_transfer', 'other')),
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'failed', 'cancelled')),
  amount bigint not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  provider text not null default '',
  provider_reference text not null default '',
  checkout_url text not null default '',
  -- Mobile money / bank / card terminal reference typed by staff after verifying the money arrived.
  external_reference text not null default '',
  refund_of uuid references public.payments (id) on delete restrict,
  reason text not null default '',
  note text not null default '',
  shift_id uuid references public.cashier_shifts (id) on delete restrict,
  recorded_by uuid references auth.users (id) on delete set null,
  -- Set when something needs a human (e.g. paid online after the dates were re-sold).
  flag text not null default '',
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((kind in ('refund', 'deposit_return')) = (refund_of is not null))
);
create index if not exists payments_reservation_idx on public.payments (reservation_id, created_at);
create index if not exists payments_branch_idx on public.payments (branch_id, created_at desc);
create index if not exists payments_shift_idx on public.payments (shift_id) where shift_id is not null;
create index if not exists payments_pending_idx on public.payments (created_at) where status = 'pending';
create unique index if not exists payments_external_uidx
  on public.payments (branch_id, method, lower(external_reference))
  where external_reference <> '' and status in ('pending', 'succeeded');
create unique index if not exists payments_provider_ref_uidx
  on public.payments (provider, provider_reference)
  where provider_reference <> '';

-- Raw provider notifications. The unique key makes webhook processing idempotent.
create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  payment_id uuid references public.payments (id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  outcome text not null default 'received',
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table if not exists public.folio_charges (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete restrict,
  reservation_id uuid not null references public.reservations (id) on delete restrict,
  description text not null check (length(trim(description)) > 0),
  -- Negative amounts are corrections; rows are never edited or deleted.
  amount bigint not null check (amount <> 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists folio_charges_res_idx on public.folio_charges (reservation_id);

create table if not exists public.receipt_counters (
  branch_id uuid not null references public.branches (id) on delete cascade,
  year integer not null,
  last integer not null default 0,
  primary key (branch_id, year)
);

create table if not exists public.receipts (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete restrict,
  payment_id uuid not null unique references public.payments (id) on delete restrict,
  number text not null,
  issued_at timestamptz not null default now(),
  unique (branch_id, number)
);

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------
create or replace function public.payments_guard()
returns trigger
language plpgsql
as $$
declare
  v_orig public.payments;
  v_res public.reservations;
  v_done bigint;
begin
  if tg_op = 'DELETE' then
    raise exception 'payments are never deleted; record a refund or reversal instead' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    select * into v_res from public.reservations where id = new.reservation_id;
    if not found or v_res.branch_id <> new.branch_id then
      raise exception 'reservation does not belong to this branch' using errcode = '23514';
    end if;
    if v_res.currency <> new.currency then
      raise exception 'currency does not match the reservation' using errcode = '23514';
    end if;
    if new.method = 'cash' and new.status = 'succeeded' and new.shift_id is null then
      raise exception 'cash needs an open cashier shift' using errcode = '23514';
    end if;
    if new.kind in ('refund', 'deposit_return') then
      select * into v_orig from public.payments where id = new.refund_of;
      if not found
         or v_orig.reservation_id <> new.reservation_id
         or v_orig.status <> 'succeeded'
         or v_orig.kind <> (case new.kind when 'refund' then 'payment' else 'deposit' end)::text then
        raise exception 'refund must reference a completed matching payment' using errcode = '23514';
      end if;
      select coalesce(sum(amount), 0) into v_done
        from public.payments where refund_of = new.refund_of and status in ('pending', 'succeeded');
      if v_done + new.amount > v_orig.amount then
        raise exception 'refund exceeds the amount paid' using errcode = '23514';
      end if;
    end if;
    if new.status = 'succeeded' then new.completed_at := coalesce(new.completed_at, now()); end if;
    return new;
  end if;

  -- UPDATE: financial facts are frozen; only the status may advance (once) and notes/flags may change.
  if (new.branch_id, new.reservation_id, new.kind, new.method, new.amount, new.currency, new.refund_of, new.created_at)
     is distinct from (old.branch_id, old.reservation_id, old.kind, old.method, old.amount, old.currency, old.refund_of, old.created_at) then
    raise exception 'a recorded payment cannot be edited' using errcode = '23514';
  end if;
  if new.status is distinct from old.status then
    if old.status <> 'pending' then
      raise exception 'a % payment cannot change status', old.status using errcode = '23514';
    end if;
    if new.status = 'succeeded' then new.completed_at := coalesce(new.completed_at, now()); end if;
  end if;
  return new;
end;
$$;

drop trigger if exists payments_guard on public.payments;
create trigger payments_guard before insert or update or delete on public.payments
  for each row execute function public.payments_guard();

-- Folio charges and receipts are append-only too.
create or replace function public.append_only_guard()
returns trigger
language plpgsql
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '23514';
end;
$$;
drop trigger if exists folio_charges_append_only on public.folio_charges;
create trigger folio_charges_append_only before update or delete on public.folio_charges
  for each row execute function public.append_only_guard();
drop trigger if exists receipts_append_only on public.receipts;
create trigger receipts_append_only before update or delete on public.receipts
  for each row execute function public.append_only_guard();

-- Sequential receipt numbers per branch and year, issued exactly once when money is confirmed.
create or replace function public.issue_receipt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from now() at time zone 'Africa/Kampala')::integer;
  v_next integer;
  v_prefix text;
begin
  if new.status <> 'succeeded' or (tg_op = 'UPDATE' and old.status = 'succeeded') then
    return new;
  end if;
  insert into public.receipt_counters as rc (branch_id, year, last) values (new.branch_id, v_year, 1)
  on conflict (branch_id, year) do update set last = rc.last + 1
  returning last into v_next;
  select upper(left(regexp_replace(slug, '[^a-z0-9]', '', 'g'), 3)) into v_prefix from public.branches where id = new.branch_id;
  insert into public.receipts (branch_id, payment_id, number)
  values (new.branch_id, new.id, v_prefix || '-' || v_year || '-' || lpad(v_next::text, 6, '0'));
  return new;
end;
$$;
drop trigger if exists payments_issue_receipt on public.payments;
create trigger payments_issue_receipt after insert or update of status on public.payments
  for each row execute function public.issue_receipt();

select public.attach_audit('public.payments');
select public.attach_audit('public.cashier_shifts');
select public.attach_audit('public.folio_charges');

do $$
begin
  drop trigger if exists same_branch_folio_charges_reservation_id on public.folio_charges;
  create trigger same_branch_folio_charges_reservation_id before insert on public.folio_charges
    for each row execute function public.enforce_same_branch('reservation_id', 'reservations');
end $$;

-- ---------------------------------------------------------------------------
-- Balances
-- ---------------------------------------------------------------------------
create or replace view public.reservation_balances with (security_invoker = true) as
select
  r.id as reservation_id,
  r.branch_id,
  r.total,
  coalesce(c.charges, 0) as charges,
  coalesce(p.paid, 0) as paid,
  coalesce(p.refunded, 0) as refunded,
  coalesce(p.deposit_held, 0) as deposit_held,
  r.total + coalesce(c.charges, 0) - coalesce(p.paid, 0) + coalesce(p.refunded, 0) as balance
from public.reservations r
left join (select reservation_id, sum(amount) as charges from public.folio_charges group by reservation_id) c on c.reservation_id = r.id
left join (
  select reservation_id,
    sum(amount) filter (where kind = 'payment' and status = 'succeeded') as paid,
    sum(amount) filter (where kind = 'refund' and status = 'succeeded') as refunded,
    sum(case kind when 'deposit' then amount when 'deposit_return' then -amount else 0 end) filter (where status = 'succeeded') as deposit_held
  from public.payments group by reservation_id
) p on p.reservation_id = r.id;

-- Internal: net money received against the booking (payments minus refunds).
create or replace function public.net_paid(p_reservation uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case kind when 'payment' then amount when 'refund' then -amount else 0 end), 0)::bigint
  from public.payments where reservation_id = p_reservation and status = 'succeeded';
$$;

-- ---------------------------------------------------------------------------
-- Cashier shifts
-- ---------------------------------------------------------------------------
create or replace function public.open_shift(p_branch uuid, p_float bigint default 0)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not public.has_permission(p_branch, 'pos.use') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(p_float, 0) < 0 then raise exception 'invalid float' using errcode = '22023'; end if;
  insert into public.cashier_shifts (branch_id, cashier_id, opening_float) values (p_branch, auth.uid(), coalesce(p_float, 0))
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'you already have an open shift at this branch' using errcode = '23505';
end;
$$;

create or replace function public.shift_cash_expected(p_shift uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select s.opening_float + coalesce((
    select sum(case when p.kind in ('payment', 'deposit') then p.amount else -p.amount end)
    from public.payments p
    where p.shift_id = s.id and p.method = 'cash' and p.status = 'succeeded'
  ), 0)
  from public.cashier_shifts s where s.id = p_shift;
$$;

create or replace function public.close_shift(p_shift uuid, p_counted bigint, p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.cashier_shifts;
  v_expected bigint;
begin
  select * into v_shift from public.cashier_shifts where id = p_shift for update;
  if not found then raise exception 'shift not found' using errcode = 'P0002'; end if;
  if auth.uid() is null
     or not (v_shift.cashier_id = auth.uid() or public.has_permission(v_shift.branch_id, 'shifts.manage')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_shift.status <> 'open' then raise exception 'shift is already closed' using errcode = '23514'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'enter the counted cash' using errcode = '22023'; end if;
  v_expected := public.shift_cash_expected(p_shift);
  update public.cashier_shifts
     set status = 'closed', closed_at = now(), closed_by = auth.uid(), expected_cash = v_expected,
         counted_cash = p_counted, variance = p_counted - v_expected, note = left(coalesce(p_note, ''), 1000)
   where id = p_shift;
  return jsonb_build_object('expected', v_expected, 'counted', p_counted, 'variance', p_counted - v_expected);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff payment entry (cash, mobile money, card terminal, bank transfer)
-- ---------------------------------------------------------------------------
create or replace function public.record_payment(
  p_reservation uuid,
  p_method text,
  p_amount bigint,
  p_external_ref text default '',
  p_note text default '',
  p_kind text default 'payment'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res public.reservations;
  v_shift uuid;
  v_id uuid;
  v_receipt text;
  v_charges bigint;
  v_net bigint;
  v_balance bigint;
  v_ref text := trim(coalesce(p_external_ref, ''));
  v_confirmed boolean := false;
begin
  select * into v_res from public.reservations where id = p_reservation for update;
  if not found then raise exception 'reservation not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.has_permission(v_res.branch_id, 'payments.record') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_kind not in ('payment', 'deposit') then raise exception 'invalid kind' using errcode = '22023'; end if;
  if p_method not in ('mobile_money', 'card', 'cash', 'bank_transfer', 'other') then
    raise exception 'invalid method' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'enter an amount above zero' using errcode = '22023'; end if;
  if p_method in ('mobile_money', 'card', 'bank_transfer') and length(v_ref) < 4 then
    raise exception 'enter the transaction reference you verified' using errcode = '22023';
  end if;
  if v_res.status in ('cancelled', 'expired', 'no_show') then
    raise exception 'this reservation is %', v_res.status using errcode = '23514';
  end if;

  v_net := public.net_paid(p_reservation);
  select coalesce(sum(amount), 0) into v_charges from public.folio_charges where reservation_id = p_reservation;
  v_balance := v_res.total + v_charges - v_net;
  if p_kind = 'payment' and p_amount > v_balance then
    raise exception 'amount exceeds the balance of %', v_balance using errcode = '23514';
  end if;

  select id into v_shift from public.cashier_shifts
   where branch_id = v_res.branch_id and cashier_id = auth.uid() and status = 'open';
  if p_method = 'cash' and v_shift is null then
    raise exception 'open a cashier shift before taking cash' using errcode = '23514';
  end if;

  insert into public.payments (branch_id, reservation_id, kind, method, status, amount, currency, external_reference, note, shift_id, recorded_by)
  values (v_res.branch_id, p_reservation, p_kind, p_method, 'succeeded', p_amount, v_res.currency, v_ref, left(coalesce(p_note, ''), 500), v_shift, auth.uid())
  returning id into v_id;

  if p_kind = 'payment' and v_res.status = 'hold' and v_net + p_amount >= v_res.due_now then
    perform public.internal_confirm_reservation(p_reservation);
    v_confirmed := true;
  end if;

  select number into v_receipt from public.receipts where payment_id = v_id;
  return jsonb_build_object('payment_id', v_id, 'receipt', v_receipt, 'confirmed', v_confirmed, 'balance', v_balance - case when p_kind = 'payment' then p_amount else 0 end);
exception when unique_violation then
  raise exception 'that transaction reference has already been recorded' using errcode = '23505';
end;
$$;

create or replace function public.record_refund(p_payment uuid, p_amount bigint, p_reason text, p_external_ref text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orig public.payments;
  v_shift uuid;
  v_id uuid;
  v_receipt text;
begin
  select * into v_orig from public.payments where id = p_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.has_permission(v_orig.branch_id, 'payments.refund') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_orig.kind not in ('payment', 'deposit') or v_orig.status <> 'succeeded' then
    raise exception 'only a completed payment can be refunded' using errcode = '23514';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'give a reason for the refund' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'enter an amount above zero' using errcode = '22023'; end if;
  perform 1 from public.reservations where id = v_orig.reservation_id for update;

  select id into v_shift from public.cashier_shifts
   where branch_id = v_orig.branch_id and cashier_id = auth.uid() and status = 'open';
  if v_orig.method = 'cash' and v_shift is null then
    raise exception 'open a cashier shift before paying cash out' using errcode = '23514';
  end if;

  insert into public.payments (branch_id, reservation_id, kind, method, status, amount, currency, external_reference, refund_of, reason, shift_id, recorded_by)
  values (v_orig.branch_id, v_orig.reservation_id, case v_orig.kind when 'payment' then 'refund' else 'deposit_return' end,
          v_orig.method, 'succeeded', p_amount, v_orig.currency, trim(coalesce(p_external_ref, '')), p_payment, trim(p_reason), v_shift, auth.uid())
  returning id into v_id;
  select number into v_receipt from public.receipts where payment_id = v_id;
  return jsonb_build_object('payment_id', v_id, 'receipt', v_receipt);
exception when unique_violation then
  raise exception 'that transaction reference has already been recorded' using errcode = '23505';
end;
$$;

create or replace function public.add_folio_charge(p_reservation uuid, p_description text, p_amount bigint)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res public.reservations;
  v_id uuid;
begin
  select * into v_res from public.reservations where id = p_reservation for update;
  if not found then raise exception 'reservation not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.has_permission(v_res.branch_id, 'reservations.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if v_res.status not in ('confirmed', 'checked_in', 'checked_out') then
    raise exception 'charges can only be added to a confirmed stay' using errcode = '23514';
  end if;
  insert into public.folio_charges (branch_id, reservation_id, description, amount, created_by)
  values (v_res.branch_id, p_reservation, trim(p_description), p_amount, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Online payments (called only by the server with the service role)
-- ---------------------------------------------------------------------------
create or replace function public.create_online_payment(p_reservation uuid, p_provider text default 'paytota', p_amount bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res public.reservations;
  v_net bigint;
  v_charges bigint;
  v_balance bigint;
  v_amount bigint;
  v_id uuid;
begin
  select * into v_res from public.reservations where id = p_reservation for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_res.status not in ('hold', 'confirmed', 'checked_in') then
    return jsonb_build_object('ok', false, 'error', 'not_payable', 'status', v_res.status);
  end if;
  if v_res.status = 'hold' and v_res.hold_expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'hold_expired');
  end if;
  v_net := public.net_paid(p_reservation);
  select coalesce(sum(amount), 0) into v_charges from public.folio_charges where reservation_id = p_reservation;
  v_balance := v_res.total + v_charges - v_net;
  v_amount := coalesce(p_amount, case when v_res.status = 'hold' then v_res.due_now - v_net else v_balance end);
  v_amount := least(v_amount, v_balance);
  if v_amount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'nothing_due');
  end if;
  -- Reuse a recent identical checkout instead of opening a second one.
  select id into v_id from public.payments
   where reservation_id = p_reservation and status = 'pending' and method = 'online' and provider = p_provider
     and amount = v_amount and provider_reference <> '' and created_at > now() - interval '25 minutes'
   order by created_at desc limit 1;
  if v_id is not null then
    return jsonb_build_object('ok', true, 'payment_id', v_id, 'amount', v_amount, 'currency', v_res.currency, 'reused', true,
      'checkout_url', (select checkout_url from public.payments where id = v_id));
  end if;
  insert into public.payments (branch_id, reservation_id, kind, method, status, amount, currency, provider)
  values (v_res.branch_id, p_reservation, 'payment', 'online', 'pending', v_amount, v_res.currency, p_provider)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'payment_id', v_id, 'amount', v_amount, 'currency', v_res.currency);
end;
$$;

create or replace function public.attach_provider_reference(p_payment uuid, p_reference text, p_checkout_url text default '')
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payments set provider_reference = p_reference, checkout_url = left(coalesce(p_checkout_url, ''), 2000)
   where id = p_payment and status = 'pending' and provider_reference = '';
$$;

-- Applies a verified provider notification exactly once.
create or replace function public.complete_online_payment(
  p_provider text,
  p_event_id text,
  p_provider_reference text,
  p_status text,
  p_amount bigint,
  p_currency text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event uuid;
  v_pay public.payments;
  v_res public.reservations;
  v_net bigint;
  v_outcome text;
  v_confirmed boolean := false;
begin
  insert into public.payment_events (provider, event_id, payload) values (p_provider, p_event_id, coalesce(p_payload, '{}'::jsonb))
  on conflict (provider, event_id) do nothing returning id into v_event;
  if v_event is null then
    return jsonb_build_object('outcome', 'duplicate');
  end if;

  select * into v_pay from public.payments
   where provider = p_provider and provider_reference = p_provider_reference for update;
  if not found then
    update public.payment_events set outcome = 'unknown_payment' where id = v_event;
    return jsonb_build_object('outcome', 'unknown_payment');
  end if;
  update public.payment_events set payment_id = v_pay.id where id = v_event;

  if v_pay.status = 'succeeded' then
    update public.payment_events set outcome = 'already_succeeded' where id = v_event;
    return jsonb_build_object('outcome', 'already_succeeded', 'payment_id', v_pay.id);
  end if;

  if p_status in ('failed', 'cancelled') then
    if v_pay.status = 'pending' then
      update public.payments set status = p_status where id = v_pay.id;
    end if;
    update public.payment_events set outcome = p_status where id = v_event;
    return jsonb_build_object('outcome', p_status, 'payment_id', v_pay.id, 'reservation_id', v_pay.reservation_id);
  end if;

  if p_status <> 'succeeded' then
    update public.payment_events set outcome = 'ignored' where id = v_event;
    return jsonb_build_object('outcome', 'ignored');
  end if;

  if v_pay.status <> 'pending' or p_amount < v_pay.amount or p_currency is distinct from v_pay.currency then
    update public.payments set flag = 'amount_or_state_mismatch' where id = v_pay.id;
    update public.payment_events set outcome = 'mismatch' where id = v_event;
    return jsonb_build_object('outcome', 'mismatch', 'payment_id', v_pay.id);
  end if;

  select * into v_res from public.reservations where id = v_pay.reservation_id for update;
  update public.payments set status = 'succeeded' where id = v_pay.id;
  v_net := public.net_paid(v_pay.reservation_id);

  v_outcome := 'succeeded';
  if v_net > v_res.total + coalesce((select sum(amount) from public.folio_charges where reservation_id = v_res.id), 0) then
    update public.payments set flag = 'overpaid' where id = v_pay.id;
  end if;
  if v_res.status in ('hold', 'expired') and v_net >= v_res.due_now then
    begin
      perform public.internal_confirm_reservation(v_pay.reservation_id);
      v_confirmed := true;
    exception when others then
      -- The money arrived but the dates were re-sold: keep the payment, flag it for refund.
      update public.payments set flag = 'paid_but_dates_unavailable' where id = v_pay.id;
      v_outcome := 'paid_but_unavailable';
    end;
  end if;
  update public.payment_events set outcome = v_outcome where id = v_event;
  return jsonb_build_object('outcome', v_outcome, 'payment_id', v_pay.id, 'reservation_id', v_pay.reservation_id, 'confirmed', v_confirmed);
end;
$$;

-- Pending checkouts that never received a notification (used by the reconcile job).
create or replace function public.stale_pending_payments(p_older_than_minutes integer default 10)
returns table (payment_id uuid, provider text, provider_reference text, amount bigint, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select id, provider, provider_reference, amount, created_at
  from public.payments
  where status = 'pending' and method = 'online' and provider_reference <> ''
    and created_at < now() - make_interval(mins => p_older_than_minutes)
    and created_at > now() - interval '2 days'
  order by created_at
  limit 100;
$$;

-- ---------------------------------------------------------------------------
-- RLS and grants
-- ---------------------------------------------------------------------------
alter table public.cashier_shifts enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.folio_charges enable row level security;
alter table public.receipt_counters enable row level security;
alter table public.receipts enable row level security;

drop policy if exists shifts_read on public.cashier_shifts;
create policy shifts_read on public.cashier_shifts for select to authenticated
  using (cashier_id = auth.uid() or public.has_permission(branch_id, 'shifts.manage'));

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated using (public.has_permission(branch_id, 'payments.view'));

drop policy if exists folio_read on public.folio_charges;
create policy folio_read on public.folio_charges for select to authenticated
  using (public.has_permission(branch_id, 'reservations.view') or public.has_permission(branch_id, 'payments.view'));

drop policy if exists receipts_read on public.receipts;
create policy receipts_read on public.receipts for select to authenticated using (public.has_permission(branch_id, 'payments.view'));

-- payment_events and receipt_counters: no policies, service role / definer functions only.

grant select on public.cashier_shifts, public.payments, public.folio_charges, public.receipts to authenticated;
grant select on public.reservation_balances to authenticated;

revoke all on function public.net_paid(uuid) from public, anon, authenticated;
revoke all on function public.shift_cash_expected(uuid) from public, anon;
revoke all on function public.open_shift(uuid, bigint) from public, anon;
revoke all on function public.close_shift(uuid, bigint, text) from public, anon;
revoke all on function public.record_payment(uuid, text, bigint, text, text, text) from public, anon;
revoke all on function public.record_refund(uuid, bigint, text, text) from public, anon;
revoke all on function public.add_folio_charge(uuid, text, bigint) from public, anon;
revoke all on function public.create_online_payment(uuid, text, bigint) from public, anon, authenticated;
revoke all on function public.attach_provider_reference(uuid, text, text) from public, anon, authenticated;
revoke all on function public.complete_online_payment(text, text, text, text, bigint, text, jsonb) from public, anon, authenticated;
revoke all on function public.stale_pending_payments(integer) from public, anon, authenticated;

grant execute on function public.shift_cash_expected(uuid) to authenticated, service_role;
grant execute on function public.open_shift(uuid, bigint) to authenticated, service_role;
grant execute on function public.close_shift(uuid, bigint, text) to authenticated, service_role;
grant execute on function public.record_payment(uuid, text, bigint, text, text, text) to authenticated, service_role;
grant execute on function public.record_refund(uuid, bigint, text, text) to authenticated, service_role;
grant execute on function public.add_folio_charge(uuid, text, bigint) to authenticated, service_role;
grant execute on function public.net_paid(uuid) to service_role;
grant execute on function public.create_online_payment(uuid, text, bigint) to service_role;
grant execute on function public.attach_provider_reference(uuid, text, text) to service_role;
grant execute on function public.complete_online_payment(text, text, text, text, bigint, text, jsonb) to service_role;
grant execute on function public.stale_pending_payments(integer) to service_role;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
