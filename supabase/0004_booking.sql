-- Elyon Nest 0004: guests, corporate accounts, reservations, availability, pricing quotes and holds.
-- Apply after 0003_property.sql. Safe to re-run.
--
-- Double-booking prevention lives in the database: an exclusion constraint on (unit, stay dates)
-- covers every reservation that blocks a unit. Application code cannot bypass it.

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Corporate accounts and guests (branch-owned; the same person at two branches has two records)
-- ---------------------------------------------------------------------------
create table if not exists public.corporate_accounts (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  billing_address text not null default '',
  tax_number text not null default '',
  payment_terms_days integer not null default 0 check (payment_terms_days between 0 and 180),
  discount_percent numeric(5, 2) not null default 0 check (discount_percent between 0 and 100),
  notes text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, name)
);

create table if not exists public.guests (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  full_name text not null check (length(trim(full_name)) > 0),
  email text not null default '',
  phone text not null default '',
  nationality text not null default '',
  id_type text not null default '' check (id_type in ('', 'national_id', 'passport', 'driving_permit', 'other')),
  id_number text not null default '',
  corporate_account_id uuid references public.corporate_accounts (id) on delete set null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists guests_branch_email_uidx on public.guests (branch_id, lower(email)) where email <> '';
create index if not exists guests_branch_name_idx on public.guests (branch_id, lower(full_name));
create index if not exists guests_branch_phone_idx on public.guests (branch_id, phone) where phone <> '';

-- Dates a unit cannot be sold for (maintenance, owner use).
create table if not exists public.unit_blocks (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index if not exists unit_blocks_unit_idx on public.unit_blocks (unit_id, starts_on, ends_on);

-- ---------------------------------------------------------------------------
-- Reservations
-- ---------------------------------------------------------------------------
create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete restrict,
  reference text not null unique,
  -- Unguessable code used in guest-facing links. Never shown to other guests.
  public_token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  status text not null default 'hold' check (status in ('hold', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'expired', 'no_show')),
  guest_id uuid not null references public.guests (id) on delete restrict,
  unit_type_id uuid not null references public.unit_types (id) on delete restrict,
  unit_id uuid not null references public.units (id) on delete restrict,
  rate_plan_id uuid references public.rate_plans (id) on delete set null,
  promotion_id uuid references public.promotions (id) on delete set null,
  promo_code text not null default '',
  corporate_account_id uuid references public.corporate_accounts (id) on delete set null,
  check_in date not null,
  check_out date not null,
  nights integer generated always as (check_out - check_in) stored,
  adults integer not null default 1 check (adults >= 1),
  children integer not null default 0 check (children >= 0),
  source text not null default 'website' check (source in ('website', 'front_desk', 'phone', 'whatsapp', 'walk_in', 'corporate')),
  special_requests text not null default '',
  internal_notes text not null default '',
  hold_expires_at timestamptz,
  currency text not null default 'UGX',
  room_total bigint not null default 0,
  discount_total bigint not null default 0,
  services_total bigint not null default 0,
  service_charge_total bigint not null default 0,
  tax_total bigint not null default 0,
  total bigint not null default 0 check (total >= 0),
  due_now bigint not null default 0 check (due_now >= 0),
  security_deposit bigint not null default 0 check (security_deposit >= 0),
  confirmed_at timestamptz,
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in),
  check (status <> 'hold' or hold_expires_at is not null),
  -- A unit can never hold two overlapping blocking reservations.
  constraint reservations_no_overlap exclude using gist (
    unit_id with =,
    daterange(check_in, check_out, '[)') with &&
  ) where (status in ('hold', 'confirmed', 'checked_in'))
);
create index if not exists reservations_branch_dates_idx on public.reservations (branch_id, check_in, check_out);
create index if not exists reservations_branch_status_idx on public.reservations (branch_id, status);
create index if not exists reservations_guest_idx on public.reservations (guest_id);
create index if not exists reservations_hold_expiry_idx on public.reservations (hold_expires_at) where status = 'hold';

create table if not exists public.reservation_lines (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  branch_id uuid not null references public.branches (id) on delete cascade,
  position integer not null default 0,
  kind text not null check (kind in ('room', 'long_stay_discount', 'promotion', 'service', 'service_charge', 'tax', 'adjustment')),
  description text not null,
  night date,
  quantity integer not null default 1,
  unit_amount bigint not null default 0,
  amount bigint not null
);
create index if not exists reservation_lines_res_idx on public.reservation_lines (reservation_id, position);

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------
create or replace function public.reservations_guard()
returns trigger
language plpgsql
as $$
declare
  v_max integer;
  v_old text := case when tg_op = 'UPDATE' then old.status end;
begin
  select max_guests into v_max from public.unit_types where id = new.unit_type_id;
  if new.adults + new.children > coalesce(v_max, 0) then
    raise exception 'too many guests for this apartment type' using errcode = '23514';
  end if;

  if new.status in ('hold', 'confirmed', 'checked_in') and exists (
    select 1 from public.unit_blocks b
    where b.unit_id = new.unit_id
      and daterange(b.starts_on, b.ends_on + 1, '[)') && daterange(new.check_in, new.check_out, '[)')
  ) then
    raise exception 'unit is blocked for these dates' using errcode = '23P01';
  end if;

  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if not (
      (old.status = 'hold' and new.status in ('confirmed', 'expired', 'cancelled'))
      or (old.status = 'expired' and new.status in ('confirmed'))
      or (old.status = 'confirmed' and new.status in ('checked_in', 'cancelled', 'no_show'))
      or (old.status = 'checked_in' and new.status = 'checked_out')
    ) then
      raise exception 'cannot change a % reservation to %', old.status, new.status using errcode = '23514';
    end if;
    if new.status = 'confirmed' then new.confirmed_at := coalesce(new.confirmed_at, now()); new.hold_expires_at := null; end if;
    if new.status = 'checked_in' then new.checked_in_at := coalesce(new.checked_in_at, now()); end if;
    if new.status = 'checked_out' then new.checked_out_at := coalesce(new.checked_out_at, now()); end if;
    if new.status = 'cancelled' then new.cancelled_at := coalesce(new.cancelled_at, now()); end if;
  elsif tg_op = 'UPDATE' and old.status in ('checked_out', 'cancelled', 'no_show', 'expired') then
    if (new.check_in, new.check_out, new.unit_id) is distinct from (old.check_in, old.check_out, old.unit_id) then
      raise exception 'a % reservation can no longer be moved', old.status using errcode = '23514';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

do $$
begin
  drop trigger if exists reservations_guard on public.reservations;
  create trigger reservations_guard before insert or update on public.reservations
    for each row execute function public.reservations_guard();
end $$;

create or replace function public.unit_blocks_guard()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1 from public.reservations r
    where r.unit_id = new.unit_id
      and r.status in ('hold', 'confirmed', 'checked_in')
      and (r.status <> 'hold' or r.hold_expires_at > now())
      and daterange(r.check_in, r.check_out, '[)') && daterange(new.starts_on, new.ends_on + 1, '[)')
  ) then
    raise exception 'there are reservations on this unit during those dates' using errcode = '23P01';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists unit_blocks_guard on public.unit_blocks;
create trigger unit_blocks_guard before insert or update on public.unit_blocks
  for each row execute function public.unit_blocks_guard();

do $$
declare
  t text;
begin
  foreach t in array array['corporate_accounts', 'guests'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
  end loop;
end $$;

select public.attach_audit('public.corporate_accounts');
select public.attach_audit('public.guests');
select public.attach_audit('public.unit_blocks');
select public.attach_audit('public.reservations');

-- Same-branch integrity for every reference
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('guests', 'corporate_account_id', 'corporate_accounts'),
      ('unit_blocks', 'unit_id', 'units'),
      ('reservations', 'guest_id', 'guests'),
      ('reservations', 'unit_type_id', 'unit_types'),
      ('reservations', 'unit_id', 'units'),
      ('reservations', 'rate_plan_id', 'rate_plans'),
      ('reservations', 'promotion_id', 'promotions'),
      ('reservations', 'corporate_account_id', 'corporate_accounts')
    ) as v(tbl, col, parent)
  loop
    execute format('drop trigger if exists %I on public.%I', 'same_branch_' || r.tbl || '_' || r.col, r.tbl);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.enforce_same_branch(%L, %L)',
      'same_branch_' || r.tbl || '_' || r.col, r.tbl, r.col, r.parent
    );
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Availability
-- ---------------------------------------------------------------------------
-- A unit is free for [p_in, p_out) when nothing blocking overlaps it. Expired holds do not count.
create or replace function public.unit_is_free(p_unit uuid, p_in date, p_out date, p_ignore uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.reservations r
    where r.unit_id = p_unit
      and r.id is distinct from p_ignore
      and r.status in ('hold', 'confirmed', 'checked_in')
      and (r.status <> 'hold' or r.hold_expires_at > now())
      and daterange(r.check_in, r.check_out, '[)') && daterange(p_in, p_out, '[)')
  ) and not exists (
    select 1 from public.unit_blocks b
    where b.unit_id = p_unit
      and daterange(b.starts_on, b.ends_on + 1, '[)') && daterange(p_in, p_out, '[)')
  );
$$;

-- How many units of each bookable apartment type are free for the dates and party size.
create or replace function public.search_availability(p_branch uuid, p_check_in date, p_check_out date, p_guests integer default 1)
returns table (unit_type_id uuid, available integer)
language sql
stable
security definer
set search_path = ''
as $$
  select ut.id, count(u.id)::integer
  from public.unit_types ut
  join public.units u on u.unit_type_id = ut.id and u.active and not u.out_of_service
  where ut.branch_id = p_branch
    and ut.published and ut.active
    and public.branch_is_public(ut.branch_id)
    and ut.max_guests >= greatest(p_guests, 1)
    and p_check_out > p_check_in
    and p_check_out - p_check_in <= 365
    and exists (select 1 from public.rate_plans rp where rp.unit_type_id = ut.id and rp.published and rp.active)
    and public.unit_is_free(u.id, p_check_in, p_check_out)
  group by ut.id;
$$;

-- Per-night free unit counts for the calendar on an apartment page.
create or replace function public.unit_type_calendar(p_unit_type uuid, p_from date, p_to date)
returns table (day date, available integer)
language sql
stable
security definer
set search_path = ''
as $$
  select d::date, (
    select count(*)::integer from public.units u
    where u.unit_type_id = ut.id and u.active and not u.out_of_service
      and public.unit_is_free(u.id, d::date, d::date + 1)
  )
  from public.unit_types ut,
       generate_series(p_from, least(p_to, p_from + 400), interval '1 day') as d
  where ut.id = p_unit_type and ut.published and ut.active and public.branch_is_public(ut.branch_id);
$$;

create or replace function public.release_expired_holds(p_branch uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with released as (
    update public.reservations
       set status = 'expired'
     where status = 'hold'
       and hold_expires_at <= now()
       and (p_branch is null or branch_id = p_branch)
    returning 1
  )
  select count(*) into v_count from released;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pricing: one authoritative implementation, used for quotes, holds and staff bookings
-- ---------------------------------------------------------------------------
create or replace function public.quote_stay(
  p_rate_plan uuid,
  p_check_in date,
  p_check_out date,
  p_guests integer,
  p_promo text default null,
  p_services jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_plan public.rate_plans;
  v_type public.unit_types;
  v_branch public.branches;
  v_rule public.seasonal_rates;
  v_promo public.promotions;
  v_nights integer;
  v_day date;
  v_rate numeric;
  v_min_needed integer := 1;
  v_room bigint := 0;
  v_pct numeric := 0;
  v_longstay bigint := 0;
  v_net bigint;
  v_cand bigint;
  v_best bigint := 0;
  v_best_promo uuid;
  v_discount bigint := 0;
  v_services bigint := 0;
  v_base bigint;
  v_charge bigint;
  v_tax bigint;
  v_total bigint;
  v_due bigint;
  v_lines jsonb := '[]'::jsonb;
  v_item jsonb;
  v_qty integer;
  v_mult integer;
  v_amt bigint;
  v_bs record;
  v_pos integer := 0;
  v_code text := nullif(trim(coalesce(p_promo, '')), '');
  v_any_code boolean := false;
begin
  select * into v_plan from public.rate_plans where id = p_rate_plan and active;
  if not found then return jsonb_build_object('error', 'rate_plan_not_found'); end if;
  select * into v_type from public.unit_types where id = v_plan.unit_type_id;
  select * into v_branch from public.branches where id = v_plan.branch_id;
  -- Anonymous callers can only price what is publicly bookable.
  if auth.uid() is null and not (v_plan.published and v_type.published and v_type.active and v_branch.published and v_branch.active) then
    return jsonb_build_object('error', 'not_bookable');
  end if;

  v_nights := p_check_out - p_check_in;
  if p_check_in is null or p_check_out is null or v_nights < 1 or v_nights > 365 then
    return jsonb_build_object('error', 'invalid_dates');
  end if;
  if v_nights < v_plan.min_nights then
    return jsonb_build_object('error', 'min_nights', 'required', v_plan.min_nights);
  end if;
  if v_plan.max_nights is not null and v_nights > v_plan.max_nights then
    return jsonb_build_object('error', 'max_nights', 'allowed', v_plan.max_nights);
  end if;
  if (v_plan.valid_from is not null and p_check_in < v_plan.valid_from)
     or (v_plan.valid_to is not null and p_check_out - 1 > v_plan.valid_to) then
    return jsonb_build_object('error', 'rate_not_valid_for_dates');
  end if;
  if p_guests > v_type.max_guests then
    return jsonb_build_object('error', 'too_many_guests', 'allowed', v_type.max_guests);
  end if;

  -- Room nights: base or weekend rate, then the highest-priority seasonal rule for that date.
  for v_day in select d::date from generate_series(p_check_in, p_check_out - 1, interval '1 day') as d loop
    v_rate := case
      when v_plan.weekend_rate is not null and extract(dow from v_day) in (5, 6) then v_plan.weekend_rate
      else v_plan.nightly_rate
    end;
    select * into v_rule
      from public.seasonal_rates sr
     where sr.branch_id = v_plan.branch_id and sr.active
       and v_day between sr.starts_on and sr.ends_on
       and (sr.unit_type_id is null or sr.unit_type_id = v_plan.unit_type_id)
       and (sr.rate_plan_id is null or sr.rate_plan_id = v_plan.id)
     order by sr.priority desc, sr.created_at desc
     limit 1;
    if found then
      if v_rule.mode = 'fixed' then
        v_rate := v_rule.fixed_rate;
      else
        v_rate := round(v_rate * (1 + v_rule.percent_adjust / 100));
      end if;
      v_min_needed := greatest(v_min_needed, coalesce(v_rule.min_nights, 1));
    end if;
    v_rate := greatest(round(v_rate), 0);
    v_room := v_room + v_rate::bigint;
    v_pos := v_pos + 1;
    v_lines := v_lines || jsonb_build_object(
      'position', v_pos, 'kind', 'room', 'description', 'Night of ' || to_char(v_day, 'Dy DD Mon YYYY'),
      'night', v_day, 'quantity', 1, 'unit_amount', v_rate::bigint, 'amount', v_rate::bigint
    );
  end loop;

  if v_nights < v_min_needed then
    return jsonb_build_object('error', 'min_nights', 'required', v_min_needed);
  end if;

  -- Long-stay discount
  v_pct := greatest(
    case when v_nights >= 28 then v_plan.monthly_discount_percent else 0 end,
    case when v_nights >= 7 then v_plan.weekly_discount_percent else 0 end
  );
  if v_pct > 0 then
    v_longstay := round(v_room * v_pct / 100);
    v_pos := v_pos + 1;
    v_lines := v_lines || jsonb_build_object(
      'position', v_pos, 'kind', 'long_stay_discount',
      'description', 'Long-stay discount (' || trim(to_char(v_pct, 'FM990.99')) || '%)', 'quantity', 1,
      'unit_amount', -v_longstay, 'amount', -v_longstay
    );
  end if;
  v_net := v_room - v_longstay;

  -- Promotion: a typed code must be valid; otherwise the best automatic promotion applies.
  for v_promo in
    select * from public.promotions pr
     where pr.branch_id = v_plan.branch_id and pr.active
       and (pr.unit_type_id is null or pr.unit_type_id = v_plan.unit_type_id)
       and v_nights >= pr.min_nights
       and (pr.stay_from is null or p_check_in >= pr.stay_from)
       and (pr.stay_to is null or p_check_out - 1 <= pr.stay_to)
       and (pr.bookable_from is null or now() >= pr.bookable_from)
       and (pr.bookable_to is null or now() <= pr.bookable_to)
       and (pr.max_uses is null or pr.used_count < pr.max_uses)
       and (
         (v_code is not null and pr.code is not null and lower(pr.code) = lower(v_code))
         or (v_code is null and pr.code is null and pr.published)
       )
  loop
    v_any_code := true;
    v_cand := case
      when v_promo.discount_type = 'percent' then round(v_net * v_promo.discount_value / 100)
      else least(round(v_promo.discount_value), v_net)
    end;
    if v_cand > v_best then
      v_best := v_cand;
      v_best_promo := v_promo.id;
    end if;
  end loop;
  if v_code is not null and not v_any_code then
    return jsonb_build_object('error', 'promo_invalid');
  end if;
  if v_best > 0 then
    v_discount := v_best;
    v_pos := v_pos + 1;
    v_lines := v_lines || jsonb_build_object(
      'position', v_pos, 'kind', 'promotion',
      'description', (select 'Promotion: ' || name from public.promotions where id = v_best_promo),
      'quantity', 1, 'unit_amount', -v_discount, 'amount', -v_discount
    );
  end if;

  -- Optional extra services (only confirmed, priced, bookable ones)
  for v_item in select * from jsonb_array_elements(coalesce(p_services, '[]'::jsonb)) loop
    v_qty := greatest(least(coalesce((v_item ->> 'quantity')::integer, 1), 20), 1);
    select bs.price, bs.pricing_unit, s.name into v_bs
      from public.branch_services bs
      join public.services s on s.id = bs.service_id
     where bs.branch_id = v_plan.branch_id
       and bs.service_id = (v_item ->> 'service_id')::uuid
       and bs.confirmed and bs.bookable and bs.price is not null;
    if not found then
      return jsonb_build_object('error', 'service_unavailable');
    end if;
    v_mult := case v_bs.pricing_unit when 'per_night' then v_nights when 'per_guest' then greatest(p_guests, 1) else 1 end;
    v_amt := v_bs.price * v_qty * v_mult;
    v_services := v_services + v_amt;
    v_pos := v_pos + 1;
    v_lines := v_lines || jsonb_build_object(
      'position', v_pos, 'kind', 'service', 'description', v_bs.name, 'quantity', v_qty * v_mult,
      'unit_amount', v_bs.price, 'amount', v_amt
    );
  end loop;

  v_base := v_net - v_discount + v_services;
  v_charge := round(v_base * v_branch.service_charge_rate / 100);
  v_tax := round((v_base + v_charge) * v_branch.tax_rate / 100);
  if v_charge > 0 then
    v_pos := v_pos + 1;
    v_lines := v_lines || jsonb_build_object(
      'position', v_pos, 'kind', 'service_charge',
      'description', 'Service charge (' || trim(to_char(v_branch.service_charge_rate, 'FM990.99')) || '%)',
      'quantity', 1, 'unit_amount', v_charge, 'amount', v_charge
    );
  end if;
  if v_tax > 0 then
    v_pos := v_pos + 1;
    v_lines := v_lines || jsonb_build_object(
      'position', v_pos, 'kind', 'tax',
      'description', 'Tax (' || trim(to_char(v_branch.tax_rate, 'FM990.99')) || '%)',
      'quantity', 1, 'unit_amount', v_tax, 'amount', v_tax
    );
  end if;
  v_total := v_base + v_charge + v_tax;
  v_due := ceil(v_total * v_plan.prepayment_percent / 100);

  return jsonb_build_object(
    'nights', v_nights,
    'currency', v_branch.currency,
    'room_total', v_room,
    'long_stay_discount', v_longstay,
    'promotion_id', v_best_promo,
    'promotion_discount', v_discount,
    'services_total', v_services,
    'service_charge', v_charge,
    'tax', v_tax,
    'total', v_total,
    'due_now', v_due,
    'security_deposit', v_plan.security_deposit,
    'refundable', v_plan.refundable,
    'lines', v_lines
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Booking holds
-- ---------------------------------------------------------------------------
create or replace function public.create_booking_hold(
  p_unit_type uuid,
  p_rate_plan uuid,
  p_check_in date,
  p_check_out date,
  p_adults integer,
  p_children integer,
  p_guest jsonb,
  p_source text default 'website',
  p_promo text default null,
  p_services jsonb default '[]'::jsonb,
  p_special text default '',
  p_unit uuid default null,
  p_hold_minutes integer default null,
  p_corporate uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.unit_types;
  v_plan public.rate_plans;
  v_branch public.branches;
  v_quote jsonb;
  v_today date;
  v_name text := trim(coalesce(p_guest ->> 'full_name', ''));
  v_email text := lower(trim(coalesce(p_guest ->> 'email', '')));
  v_phone text := trim(coalesce(p_guest ->> 'phone', ''));
  v_guest uuid;
  v_unit record;
  v_res uuid;
  v_ref text;
  v_token text;
  v_expires timestamptz;
  v_staff boolean := p_source <> 'website';
  v_line jsonb;
  v_attempt integer := 0;
begin
  select * into v_type from public.unit_types where id = p_unit_type;
  if not found then return jsonb_build_object('ok', false, 'error', 'unit_type_not_found'); end if;
  select * into v_plan from public.rate_plans where id = p_rate_plan and unit_type_id = p_unit_type and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'rate_plan_not_found'); end if;
  select * into v_branch from public.branches where id = v_type.branch_id;

  if v_staff then
    if p_source not in ('front_desk', 'phone', 'whatsapp', 'walk_in', 'corporate') then
      raise exception 'invalid source' using errcode = '22023';
    end if;
    if auth.uid() is null or not public.has_permission(v_branch.id, 'reservations.manage') then
      raise exception 'not allowed' using errcode = '42501';
    end if;
  else
    if p_unit is not null or p_hold_minutes is not null or p_corporate is not null then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    if not (v_branch.published and v_branch.active and v_type.published and v_type.active and v_plan.published) then
      return jsonb_build_object('ok', false, 'error', 'not_bookable');
    end if;
    if v_email = '' or position('@' in v_email) < 2 or length(v_email) > 200 or length(v_phone) < 6 then
      return jsonb_build_object('ok', false, 'error', 'guest_details_required');
    end if;
  end if;
  if v_name = '' or length(v_name) > 120 or length(v_phone) > 40 then
    return jsonb_build_object('ok', false, 'error', 'guest_details_required');
  end if;

  v_today := (now() at time zone v_branch.timezone)::date;
  if p_check_in is null or p_check_out is null or p_check_in < v_today or p_check_in > v_today + 730 then
    return jsonb_build_object('ok', false, 'error', 'invalid_dates');
  end if;
  if coalesce(p_adults, 0) < 1 or coalesce(p_children, 0) < 0 or p_adults + p_children > v_type.max_guests then
    return jsonb_build_object('ok', false, 'error', 'too_many_guests', 'allowed', v_type.max_guests);
  end if;

  v_quote := public.quote_stay(p_rate_plan, p_check_in, p_check_out, p_adults + p_children, p_promo, p_services);
  if v_quote ? 'error' then
    return jsonb_build_object('ok', false) || v_quote;
  end if;

  perform public.release_expired_holds(v_branch.id);

  -- Reuse the guest by email, otherwise create. Existing guest details are never overwritten here.
  if v_email <> '' then
    select id into v_guest from public.guests where branch_id = v_branch.id and lower(email) = v_email;
  end if;
  if v_guest is null then
    insert into public.guests (branch_id, full_name, email, phone, nationality)
    values (v_branch.id, v_name, v_email, v_phone, left(coalesce(p_guest ->> 'nationality', ''), 80))
    returning id into v_guest;
  end if;

  v_expires := now() + make_interval(
    mins => case when v_staff and p_hold_minutes is not null then least(greatest(p_hold_minutes, 1), 10080) else v_branch.hold_minutes end
  );

  -- Try each candidate unit; the exclusion constraint decides, so concurrent bookings cannot collide.
  for v_unit in
    select u.id from public.units u
     where u.branch_id = v_branch.id and u.active and not u.out_of_service
       and ((p_unit is not null and u.id = p_unit) or (p_unit is null and u.unit_type_id = p_unit_type))
     order by u.sort_order, u.code
  loop
    continue when not public.unit_is_free(v_unit.id, p_check_in, p_check_out);
    loop
      v_attempt := v_attempt + 1;
      v_ref := 'EN-' || upper(substr(md5(random()::text || clock_timestamp()::text || v_attempt::text), 1, 7));
      exit when not exists (select 1 from public.reservations where reference = v_ref);
    end loop;
    begin
      insert into public.reservations (
        branch_id, reference, status, guest_id, unit_type_id, unit_id, rate_plan_id, promotion_id, promo_code,
        corporate_account_id, check_in, check_out, adults, children, source, special_requests, hold_expires_at,
        currency, room_total, discount_total, services_total, service_charge_total, tax_total, total, due_now,
        security_deposit, created_by
      ) values (
        v_branch.id, v_ref, 'hold', v_guest, p_unit_type, v_unit.id, p_rate_plan,
        nullif(v_quote ->> 'promotion_id', '')::uuid, coalesce(nullif(trim(p_promo), ''), ''),
        p_corporate, p_check_in, p_check_out, p_adults, coalesce(p_children, 0), p_source, left(coalesce(p_special, ''), 2000), v_expires,
        v_branch.currency, (v_quote ->> 'room_total')::bigint,
        (v_quote ->> 'long_stay_discount')::bigint + (v_quote ->> 'promotion_discount')::bigint,
        (v_quote ->> 'services_total')::bigint, (v_quote ->> 'service_charge')::bigint, (v_quote ->> 'tax')::bigint,
        (v_quote ->> 'total')::bigint, (v_quote ->> 'due_now')::bigint, (v_quote ->> 'security_deposit')::bigint,
        auth.uid()
      ) returning id, public_token into v_res, v_token;
      exit;
    exception when exclusion_violation then
      v_res := null;
    end;
  end loop;

  if v_res is null then
    return jsonb_build_object('ok', false, 'error', 'sold_out');
  end if;

  for v_line in select * from jsonb_array_elements(v_quote -> 'lines') loop
    insert into public.reservation_lines (reservation_id, branch_id, position, kind, description, night, quantity, unit_amount, amount)
    values (
      v_res, v_branch.id, (v_line ->> 'position')::integer, v_line ->> 'kind', v_line ->> 'description',
      nullif(v_line ->> 'night', '')::date, (v_line ->> 'quantity')::integer,
      (v_line ->> 'unit_amount')::bigint, (v_line ->> 'amount')::bigint
    );
  end loop;

  return jsonb_build_object(
    'ok', true, 'reservation_id', v_res, 'reference', v_ref, 'public_token', v_token,
    'status', 'hold', 'hold_expires_at', v_expires, 'quote', v_quote - 'lines'
  );
end;
$$;

-- Confirms a held reservation after payment (or staff approval). Also revives an expired hold when the
-- unit is still free; if someone else took it meanwhile it raises so the caller can refund.
create or replace function public.internal_confirm_reservation(p_reservation uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res public.reservations;
begin
  select * into v_res from public.reservations where id = p_reservation for update;
  if not found then raise exception 'reservation not found' using errcode = 'P0002'; end if;
  if v_res.status in ('confirmed', 'checked_in', 'checked_out') then
    return jsonb_build_object('ok', true, 'status', v_res.status, 'already', true);
  end if;
  if v_res.status not in ('hold', 'expired') then
    raise exception 'reservation is %', v_res.status using errcode = '23514';
  end if;
  begin
    update public.reservations set status = 'confirmed' where id = p_reservation;
  exception when exclusion_violation then
    raise exception 'dates_no_longer_available' using errcode = '23P01';
  end;
  if v_res.promotion_id is not null then
    update public.promotions set used_count = used_count + 1 where id = v_res.promotion_id;
  end if;
  return jsonb_build_object('ok', true, 'status', 'confirmed');
end;
$$;

-- Staff-facing wrapper. The payment webhook calls internal_confirm_reservation as service_role.
create or replace function public.confirm_reservation(p_reservation uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
begin
  select branch_id into v_branch from public.reservations where id = p_reservation;
  if v_branch is null then raise exception 'reservation not found' using errcode = 'P0002'; end if;
  if auth.uid() is null or not public.has_permission(v_branch, 'reservations.manage') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return public.internal_confirm_reservation(p_reservation);
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.corporate_accounts enable row level security;
alter table public.guests enable row level security;
alter table public.unit_blocks enable row level security;
alter table public.reservations enable row level security;
alter table public.reservation_lines enable row level security;

drop policy if exists corporate_read on public.corporate_accounts;
drop policy if exists corporate_write on public.corporate_accounts;
create policy corporate_read on public.corporate_accounts for select to authenticated
  using (public.has_permission(branch_id, 'guests.manage') or public.has_permission(branch_id, 'reservations.view'));
create policy corporate_write on public.corporate_accounts for all to authenticated
  using (public.has_permission(branch_id, 'guests.manage')) with check (public.has_permission(branch_id, 'guests.manage'));

drop policy if exists guests_read on public.guests;
drop policy if exists guests_write on public.guests;
create policy guests_read on public.guests for select to authenticated
  using (public.has_permission(branch_id, 'guests.manage') or public.has_permission(branch_id, 'reservations.view'));
create policy guests_write on public.guests for all to authenticated
  using (public.has_permission(branch_id, 'guests.manage')) with check (public.has_permission(branch_id, 'guests.manage'));

drop policy if exists unit_blocks_read on public.unit_blocks;
drop policy if exists unit_blocks_write on public.unit_blocks;
create policy unit_blocks_read on public.unit_blocks for select to authenticated using (public.has_branch_access(branch_id));
create policy unit_blocks_write on public.unit_blocks for all to authenticated
  using (public.has_permission(branch_id, 'maintenance.manage') or public.has_permission(branch_id, 'property.manage'))
  with check (public.has_permission(branch_id, 'maintenance.manage') or public.has_permission(branch_id, 'property.manage'));

drop policy if exists reservations_read on public.reservations;
drop policy if exists reservations_insert on public.reservations;
drop policy if exists reservations_update on public.reservations;
create policy reservations_read on public.reservations for select to authenticated using (public.has_permission(branch_id, 'reservations.view'));
create policy reservations_insert on public.reservations for insert to authenticated with check (public.has_permission(branch_id, 'reservations.manage'));
create policy reservations_update on public.reservations for update to authenticated
  using (public.has_permission(branch_id, 'reservations.manage')) with check (public.has_permission(branch_id, 'reservations.manage'));
-- No delete policy: reservations are cancelled, never erased.

drop policy if exists reservation_lines_read on public.reservation_lines;
create policy reservation_lines_read on public.reservation_lines for select to authenticated using (public.has_permission(branch_id, 'reservations.view'));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.corporate_accounts, public.guests, public.unit_blocks to authenticated;
grant select, insert, update on public.reservations to authenticated;
grant select on public.reservation_lines to authenticated;

revoke all on function public.unit_is_free(uuid, date, date, uuid) from public, anon;
revoke all on function public.search_availability(uuid, date, date, integer) from public;
revoke all on function public.unit_type_calendar(uuid, date, date) from public;
revoke all on function public.release_expired_holds(uuid) from public, anon;
revoke all on function public.quote_stay(uuid, date, date, integer, text, jsonb) from public;
revoke all on function public.create_booking_hold(uuid, uuid, date, date, integer, integer, jsonb, text, text, jsonb, text, uuid, integer, uuid) from public;
revoke all on function public.confirm_reservation(uuid) from public, anon;
revoke all on function public.internal_confirm_reservation(uuid) from public, anon, authenticated;
grant execute on function public.internal_confirm_reservation(uuid) to service_role;

grant execute on function public.unit_is_free(uuid, date, date, uuid) to authenticated, service_role;
grant execute on function public.search_availability(uuid, date, date, integer) to anon, authenticated, service_role;
grant execute on function public.unit_type_calendar(uuid, date, date) to anon, authenticated, service_role;
grant execute on function public.quote_stay(uuid, date, date, integer, text, jsonb) to anon, authenticated, service_role;
grant execute on function public.create_booking_hold(uuid, uuid, date, date, integer, integer, jsonb, text, text, jsonb, text, uuid, integer, uuid) to anon, authenticated, service_role;
grant execute on function public.release_expired_holds(uuid) to authenticated, service_role;
grant execute on function public.confirm_reservation(uuid) to authenticated, service_role;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
