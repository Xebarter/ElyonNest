-- Elyon Nest 0003: property setup (buildings, floors, unit types, units), amenities and services,
-- rates, promotions, packages and website content. Apply after 0002_identity.sql. Safe to re-run.
--
-- Money is stored as whole currency units (UGX has no minor unit) in bigint columns.
-- Nothing is seeded here: no amenities, services, rates or testimonials are invented.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Trigger: the referenced parent row must belong to the same branch as this row.
-- Usage: execute function public.enforce_same_branch('unit_type_id', 'unit_types')
create or replace function public.enforce_same_branch()
returns trigger
language plpgsql
as $$
declare
  v_col text := tg_argv[0];
  v_table text := tg_argv[1];
  v_child_branch uuid := (to_jsonb(new) ->> 'branch_id')::uuid;
  v_parent_id uuid := (to_jsonb(new) ->> v_col)::uuid;
  v_parent_branch uuid;
begin
  if v_parent_id is null then
    return new;
  end if;
  execute format('select branch_id from public.%I where id = $1', v_table) into v_parent_branch using v_parent_id;
  if v_parent_branch is distinct from v_child_branch then
    raise exception '% must belong to the same branch', v_col using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Standard RLS for a branch-owned table.
--   staff read : any active staff role touching the branch
--   write      : p_perm within the branch (head office covers every branch)
--   public read: optional boolean SQL expression evaluated per row
create or replace function public.setup_branch_rls(p_table regclass, p_perm text, p_public_using text default null)
returns void
language plpgsql
as $$
declare
  v_name text := replace(p_table::text, 'public.', '');
begin
  execute format('alter table %s enable row level security', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_staff_read', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_insert', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_update', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_delete', p_table);
  execute format('drop policy if exists %I on %s', v_name || '_public_read', p_table);

  execute format('create policy %I on %s for select to authenticated using (public.has_branch_access(branch_id))', v_name || '_staff_read', p_table);
  execute format('create policy %I on %s for insert to authenticated with check (public.has_permission(branch_id, %L))', v_name || '_insert', p_table, p_perm);
  execute format('create policy %I on %s for update to authenticated using (public.has_permission(branch_id, %L)) with check (public.has_permission(branch_id, %L))', v_name || '_update', p_table, p_perm, p_perm);
  execute format('create policy %I on %s for delete to authenticated using (public.has_permission(branch_id, %L))', v_name || '_delete', p_table, p_perm);
  if p_public_using is not null then
    execute format('create policy %I on %s for select to anon, authenticated using (%s)', v_name || '_public_read', p_table, p_public_using);
  end if;
  execute format('grant select, insert, update, delete on %s to authenticated', p_table);
end;
$$;

-- True when the branch is visible on the public website.
create or replace function public.branch_is_public(p_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.branches b where b.id = p_branch and b.published and b.active);
$$;
grant execute on function public.branch_is_public(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Buildings and floors
-- ---------------------------------------------------------------------------
create table if not exists public.buildings (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  description text not null default '',
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, name)
);

create table if not exists public.floors (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  building_id uuid not null references public.buildings (id) on delete cascade,
  label text not null check (length(trim(label)) > 0),
  level_number integer not null default 0,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (building_id, label)
);

-- ---------------------------------------------------------------------------
-- Unit types (the apartment categories guests browse) and units (physical apartments)
-- ---------------------------------------------------------------------------
create table if not exists public.unit_types (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(trim(name)) > 0),
  summary text not null default '',
  description text not null default '',
  bedrooms integer not null default 1 check (bedrooms between 0 and 10),
  bathrooms numeric(3, 1) not null default 1 check (bathrooms >= 0),
  max_guests integer not null default 2 check (max_guests between 1 and 6),
  size_sqm numeric(7, 1) check (size_sqm is null or size_sqm > 0),
  bed_configuration text not null default '',
  cover_url text not null default '',
  cover_alt text not null default '',
  published boolean not null default false,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, slug)
);

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete restrict,
  building_id uuid references public.buildings (id) on delete set null,
  floor_id uuid references public.floors (id) on delete set null,
  code text not null check (length(trim(code)) > 0),
  name text not null default '',
  -- Operational state that blocks selling. Housekeeping and maintenance extend this later.
  out_of_service boolean not null default false,
  out_of_service_reason text not null default '',
  notes text not null default '',
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, code)
);
create index if not exists units_type_idx on public.units (unit_type_id) where active;

create table if not exists public.property_images (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  -- null unit_type_id means a branch-level gallery image.
  unit_type_id uuid references public.unit_types (id) on delete cascade,
  url text not null check (length(url) > 0),
  alt text not null check (length(trim(alt)) > 0),
  sort_order integer not null default 0,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists property_images_branch_idx on public.property_images (branch_id, unit_type_id, sort_order);

-- ---------------------------------------------------------------------------
-- Amenities and services: a catalogue plus per-branch / per-type confirmation.
-- Public pages show only rows an administrator has marked confirmed.
-- ---------------------------------------------------------------------------
create table if not exists public.amenities (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  category text not null default 'general',
  description text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.branch_amenities (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  amenity_id uuid not null references public.amenities (id) on delete cascade,
  confirmed boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, amenity_id)
);

create table if not exists public.unit_type_amenities (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete cascade,
  amenity_id uuid not null references public.amenities (id) on delete cascade,
  confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (unit_type_id, amenity_id)
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  category text not null default 'general',
  description text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.branch_services (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  service_id uuid not null references public.services (id) on delete cascade,
  confirmed boolean not null default false,
  -- null price means "on request" (never shown as a number, never added to a quote).
  price bigint check (price is null or price >= 0),
  pricing_unit text not null default 'per_stay' check (pricing_unit in ('per_stay', 'per_night', 'per_guest', 'per_item')),
  bookable boolean not null default false,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, service_id),
  check (not bookable or price is not null)
);

-- ---------------------------------------------------------------------------
-- Rates, promotions and packages
-- ---------------------------------------------------------------------------
create table if not exists public.rate_plans (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete cascade,
  code text not null check (code ~ '^[A-Za-z0-9_-]+$'),
  name text not null check (length(trim(name)) > 0),
  description text not null default '',
  nightly_rate bigint not null check (nightly_rate >= 0),
  weekend_rate bigint check (weekend_rate is null or weekend_rate >= 0),
  weekly_discount_percent numeric(5, 2) not null default 0 check (weekly_discount_percent between 0 and 100),
  monthly_discount_percent numeric(5, 2) not null default 0 check (monthly_discount_percent between 0 and 100),
  min_nights integer not null default 1 check (min_nights >= 1),
  max_nights integer check (max_nights is null or max_nights >= min_nights),
  refundable boolean not null default true,
  cancellation_policy text not null default '',
  -- Share of the total required to confirm a booking online (100 = pay in full).
  prepayment_percent numeric(5, 2) not null default 100 check (prepayment_percent between 0 and 100),
  security_deposit bigint not null default 0 check (security_deposit >= 0),
  valid_from date,
  valid_to date,
  published boolean not null default false,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, code),
  check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
create index if not exists rate_plans_type_idx on public.rate_plans (unit_type_id) where active;

create table if not exists public.seasonal_rates (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  -- null unit_type_id / rate_plan_id means the rule applies to everything in the branch.
  unit_type_id uuid references public.unit_types (id) on delete cascade,
  rate_plan_id uuid references public.rate_plans (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  starts_on date not null,
  ends_on date not null,
  mode text not null default 'percent' check (mode in ('percent', 'fixed')),
  -- percent: positive raises, negative lowers (e.g. 20 or -10). fixed: absolute nightly rate.
  percent_adjust numeric(6, 2),
  fixed_rate bigint check (fixed_rate is null or fixed_rate >= 0),
  min_nights integer check (min_nights is null or min_nights >= 1),
  priority integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check ((mode = 'percent' and percent_adjust is not null and fixed_rate is null) or (mode = 'fixed' and fixed_rate is not null and percent_adjust is null))
);
create index if not exists seasonal_rates_branch_idx on public.seasonal_rates (branch_id, starts_on, ends_on) where active;

create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  unit_type_id uuid references public.unit_types (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  description text not null default '',
  -- null code: applies automatically when conditions match. Otherwise the guest enters the code.
  code text check (code is null or code ~ '^[A-Za-z0-9_-]+$'),
  discount_type text not null default 'percent' check (discount_type in ('percent', 'fixed')),
  discount_value numeric(12, 2) not null check (discount_value > 0),
  min_nights integer not null default 1 check (min_nights >= 1),
  stay_from date,
  stay_to date,
  bookable_from timestamptz,
  bookable_to timestamptz,
  max_uses integer check (max_uses is null or max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0),
  published boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (discount_type <> 'percent' or discount_value <= 100),
  check (stay_to is null or stay_from is null or stay_to >= stay_from)
);
create unique index if not exists promotions_code_uidx on public.promotions (branch_id, lower(code)) where code is not null;

create table if not exists public.packages (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  unit_type_id uuid references public.unit_types (id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  summary text not null default '',
  inclusions text not null default '',
  nights integer not null default 1 check (nights >= 1),
  price bigint not null check (price >= 0),
  published boolean not null default false,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Website content (admin-entered only; nothing is seeded)
-- ---------------------------------------------------------------------------
create table if not exists public.faqs (
  id uuid primary key default gen_random_uuid(),
  -- null branch_id means a general FAQ shown site-wide.
  branch_id uuid references public.branches (id) on delete cascade,
  question text not null check (length(trim(question)) > 0),
  answer text not null check (length(trim(answer)) > 0),
  sort_order integer not null default 0,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.testimonials (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches (id) on delete cascade,
  guest_name text not null check (length(trim(guest_name)) > 0),
  stay_label text not null default '',
  quote text not null check (length(trim(quote)) > 0),
  rating integer check (rating is null or rating between 1 and 5),
  sort_order integer not null default 0,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.banners (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches (id) on delete cascade,
  message text not null check (length(trim(message)) > 0),
  link_label text not null default '',
  link_url text not null default '',
  starts_at timestamptz,
  ends_at timestamptz,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

-- ---------------------------------------------------------------------------
-- updated_at, same-branch integrity and audit triggers
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'buildings', 'floors', 'unit_types', 'units', 'property_images', 'amenities', 'branch_amenities',
    'unit_type_amenities', 'services', 'branch_services', 'rate_plans', 'seasonal_rates', 'promotions',
    'packages', 'faqs', 'testimonials', 'banners'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    perform public.attach_audit(format('public.%I', t)::regclass);
  end loop;
end $$;

create or replace function public.__bind_same_branch(p_table text, p_column text, p_parent text)
returns void
language plpgsql
as $$
declare
  v_name text := 'same_branch_' || p_table || '_' || p_column;
begin
  execute format('drop trigger if exists %I on public.%I', v_name, p_table);
  execute format(
    'create trigger %I before insert or update on public.%I for each row execute function public.enforce_same_branch(%L, %L)',
    v_name, p_table, p_column, p_parent
  );
end;
$$;

select public.__bind_same_branch('floors', 'building_id', 'buildings');
select public.__bind_same_branch('units', 'unit_type_id', 'unit_types');
select public.__bind_same_branch('units', 'building_id', 'buildings');
select public.__bind_same_branch('units', 'floor_id', 'floors');
select public.__bind_same_branch('property_images', 'unit_type_id', 'unit_types');
select public.__bind_same_branch('unit_type_amenities', 'unit_type_id', 'unit_types');
select public.__bind_same_branch('rate_plans', 'unit_type_id', 'unit_types');
select public.__bind_same_branch('seasonal_rates', 'unit_type_id', 'unit_types');
select public.__bind_same_branch('seasonal_rates', 'rate_plan_id', 'rate_plans');
select public.__bind_same_branch('promotions', 'unit_type_id', 'unit_types');
select public.__bind_same_branch('packages', 'unit_type_id', 'unit_types');

drop function public.__bind_same_branch(text, text, text);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
select public.setup_branch_rls('public.buildings', 'property.manage');
select public.setup_branch_rls('public.floors', 'property.manage');
select public.setup_branch_rls('public.unit_types', 'property.manage',
  'published and active and public.branch_is_public(branch_id)');
select public.setup_branch_rls('public.units', 'property.manage');
select public.setup_branch_rls('public.property_images', 'property.manage',
  'published and public.branch_is_public(branch_id)');
select public.setup_branch_rls('public.branch_amenities', 'amenities.manage',
  'confirmed and public.branch_is_public(branch_id)');
select public.setup_branch_rls('public.unit_type_amenities', 'amenities.manage',
  'confirmed and public.branch_is_public(branch_id)');
select public.setup_branch_rls('public.branch_services', 'amenities.manage',
  'confirmed and public.branch_is_public(branch_id)');
select public.setup_branch_rls('public.rate_plans', 'rates.manage',
  'published and active and public.branch_is_public(branch_id)');
select public.setup_branch_rls('public.seasonal_rates', 'rates.manage');
select public.setup_branch_rls('public.promotions', 'rates.manage',
  'published and active and public.branch_is_public(branch_id)');
select public.setup_branch_rls('public.packages', 'rates.manage',
  'published and active and public.branch_is_public(branch_id)');

-- Content tables allow a null branch (site-wide). Null-branch rows are head office only.
do $$
declare
  t text;
begin
  foreach t in array array['faqs', 'testimonials', 'banners'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_public_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_staff_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (published and (branch_id is null or public.branch_is_public(branch_id)))', t || '_public_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.has_permission(branch_id, ''content.manage''))', t || '_staff_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.has_permission(branch_id, ''content.manage''))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.has_permission(branch_id, ''content.manage'')) with check (public.has_permission(branch_id, ''content.manage''))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.has_permission(branch_id, ''content.manage''))', t || '_delete', t);
    execute format('grant select on public.%I to anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Global catalogues: head office manages; the public sees an entry only once some published
-- branch has confirmed it.
alter table public.amenities enable row level security;
alter table public.services enable row level security;

drop policy if exists amenities_staff_read on public.amenities;
drop policy if exists amenities_public_read on public.amenities;
drop policy if exists amenities_write on public.amenities;
create policy amenities_staff_read on public.amenities for select to authenticated using (public.has_any_permission('amenities.manage') or public.has_any_permission('dashboard.view'));
create policy amenities_public_read on public.amenities for select to anon, authenticated using (
  exists (select 1 from public.branch_amenities ba where ba.amenity_id = amenities.id and ba.confirmed)
  or exists (select 1 from public.unit_type_amenities ua where ua.amenity_id = amenities.id and ua.confirmed)
);
create policy amenities_write on public.amenities for all to authenticated
  using (public.has_permission(null, 'amenities.manage')) with check (public.has_permission(null, 'amenities.manage'));

drop policy if exists services_staff_read on public.services;
drop policy if exists services_public_read on public.services;
drop policy if exists services_write on public.services;
create policy services_staff_read on public.services for select to authenticated using (public.has_any_permission('amenities.manage') or public.has_any_permission('dashboard.view'));
create policy services_public_read on public.services for select to anon, authenticated using (
  exists (select 1 from public.branch_services bs where bs.service_id = services.id and bs.confirmed)
);
create policy services_write on public.services for all to authenticated
  using (public.has_permission(null, 'amenities.manage')) with check (public.has_permission(null, 'amenities.manage'));

grant select on public.amenities, public.services to anon;
grant select, insert, update, delete on public.amenities, public.services to authenticated;

-- Anonymous visitors read only what the policies above expose.
grant select on
  public.unit_types, public.property_images, public.branch_amenities, public.unit_type_amenities,
  public.branch_services, public.rate_plans, public.promotions, public.packages
to anon;

grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
