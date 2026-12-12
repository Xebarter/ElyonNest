-- Elyon Nest 0002: identity, branches, roles, permissions, audit trail, rate limiting.
-- Apply after 0001_tour_setup.sql. Safe to re-run.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Branches (tenant boundary)
-- ---------------------------------------------------------------------------
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(trim(name)) > 0),
  area text not null default '',
  address text not null default '',
  city text not null default 'Kampala',
  country text not null default 'Uganda',
  phone text not null default '',
  whatsapp text not null default '',
  email text not null default '',
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  description text not null default '',
  check_in_time time not null default '14:00',
  check_out_time time not null default '11:00',
  currency text not null default 'UGX' check (currency ~ '^[A-Z]{3}$'),
  tax_rate numeric(5, 2) not null default 0 check (tax_rate between 0 and 100),
  service_charge_rate numeric(5, 2) not null default 0 check (service_charge_rate between 0 and 100),
  hold_minutes integer not null default 15 check (hold_minutes between 5 and 240),
  timezone text not null default 'Africa/Kampala',
  published boolean not null default false,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists branches_updated_at on public.branches;
create trigger branches_updated_at before update on public.branches
  for each row execute function public.set_updated_at();

-- Seed the two operating branches only. They stay unpublished until an administrator
-- completes and publishes them. No units, rates or contact details are invented.
insert into public.branches (slug, name, area, address, sort_order)
values
  ('kansanga', 'Elyon Nest Kansanga', 'Kansanga', 'Diplomat Church Road, Kansanga, Kampala', 10),
  ('munyonyo', 'Elyon Nest Munyonyo', 'Munyonyo', 'Munyonyo, Kampala', 20)
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  phone text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id)
select id from auth.users
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Roles and permissions
-- ---------------------------------------------------------------------------
create table if not exists public.staff_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  branch_id uuid references public.branches (id) on delete cascade, -- null = head office (all branches)
  role text not null check (role in (
    'super_admin', 'owner', 'branch_manager', 'receptionist', 'accountant',
    'cashier', 'housekeeping', 'maintenance', 'reservations_officer'
  )),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  constraint staff_head_office_roles check (role not in ('super_admin', 'owner') or branch_id is null)
);

create unique index if not exists staff_assignments_unique
  on public.staff_assignments (user_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid), role);
create index if not exists staff_assignments_user_idx on public.staff_assignments (user_id) where active;

create table if not exists public.role_permissions (
  role text not null,
  permission text not null,
  primary key (role, permission)
);

-- ROLE_PERMISSIONS_BEGIN (generated from lib/auth/permissions.ts; tests keep them in sync)
delete from public.role_permissions;
insert into public.role_permissions (role, permission) values
  ('super_admin', 'dashboard.view'),
  ('super_admin', 'property.manage'),
  ('super_admin', 'amenities.manage'),
  ('super_admin', 'rates.manage'),
  ('super_admin', 'content.manage'),
  ('super_admin', 'staff.manage'),
  ('super_admin', 'settings.manage'),
  ('super_admin', 'audit.view'),
  ('super_admin', 'reservations.view'),
  ('super_admin', 'reservations.manage'),
  ('super_admin', 'checkin.manage'),
  ('super_admin', 'guests.manage'),
  ('super_admin', 'payments.view'),
  ('super_admin', 'payments.record'),
  ('super_admin', 'payments.refund'),
  ('super_admin', 'pos.use'),
  ('super_admin', 'shifts.manage'),
  ('super_admin', 'reports.view'),
  ('super_admin', 'housekeeping.manage'),
  ('super_admin', 'maintenance.manage'),
  ('owner', 'dashboard.view'),
  ('owner', 'property.manage'),
  ('owner', 'amenities.manage'),
  ('owner', 'rates.manage'),
  ('owner', 'content.manage'),
  ('owner', 'staff.manage'),
  ('owner', 'settings.manage'),
  ('owner', 'audit.view'),
  ('owner', 'reservations.view'),
  ('owner', 'reservations.manage'),
  ('owner', 'checkin.manage'),
  ('owner', 'guests.manage'),
  ('owner', 'payments.view'),
  ('owner', 'payments.record'),
  ('owner', 'payments.refund'),
  ('owner', 'pos.use'),
  ('owner', 'shifts.manage'),
  ('owner', 'reports.view'),
  ('owner', 'housekeeping.manage'),
  ('owner', 'maintenance.manage'),
  ('branch_manager', 'dashboard.view'),
  ('branch_manager', 'property.manage'),
  ('branch_manager', 'amenities.manage'),
  ('branch_manager', 'rates.manage'),
  ('branch_manager', 'content.manage'),
  ('branch_manager', 'audit.view'),
  ('branch_manager', 'reservations.view'),
  ('branch_manager', 'reservations.manage'),
  ('branch_manager', 'checkin.manage'),
  ('branch_manager', 'guests.manage'),
  ('branch_manager', 'payments.view'),
  ('branch_manager', 'payments.record'),
  ('branch_manager', 'payments.refund'),
  ('branch_manager', 'pos.use'),
  ('branch_manager', 'shifts.manage'),
  ('branch_manager', 'reports.view'),
  ('branch_manager', 'housekeeping.manage'),
  ('branch_manager', 'maintenance.manage'),
  ('receptionist', 'dashboard.view'),
  ('receptionist', 'reservations.view'),
  ('receptionist', 'reservations.manage'),
  ('receptionist', 'checkin.manage'),
  ('receptionist', 'guests.manage'),
  ('receptionist', 'payments.view'),
  ('receptionist', 'payments.record'),
  ('receptionist', 'pos.use'),
  ('receptionist', 'housekeeping.manage'),
  ('accountant', 'dashboard.view'),
  ('accountant', 'reservations.view'),
  ('accountant', 'guests.manage'),
  ('accountant', 'payments.view'),
  ('accountant', 'payments.record'),
  ('accountant', 'payments.refund'),
  ('accountant', 'shifts.manage'),
  ('accountant', 'reports.view'),
  ('accountant', 'audit.view'),
  ('cashier', 'dashboard.view'),
  ('cashier', 'reservations.view'),
  ('cashier', 'payments.view'),
  ('cashier', 'payments.record'),
  ('cashier', 'pos.use'),
  ('housekeeping', 'dashboard.view'),
  ('housekeeping', 'housekeeping.manage'),
  ('maintenance', 'dashboard.view'),
  ('maintenance', 'maintenance.manage'),
  ('reservations_officer', 'dashboard.view'),
  ('reservations_officer', 'reservations.view'),
  ('reservations_officer', 'reservations.manage'),
  ('reservations_officer', 'checkin.manage'),
  ('reservations_officer', 'guests.manage'),
  ('reservations_officer', 'payments.view')
on conflict do nothing;
-- ROLE_PERMISSIONS_END

-- Branch-aware permission check. A head-office assignment (branch_id null) covers every branch.
-- With p_branch null, only head-office assignments match (used for global resources).
create or replace function public.has_permission(p_branch uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_assignments sa
    join public.role_permissions rp on rp.role = sa.role
    where sa.user_id = auth.uid()
      and sa.active
      and rp.permission = p_permission
      and (sa.branch_id is null or sa.branch_id = p_branch)
  );
$$;

-- True if the user holds the permission in at least one branch (used for storage and navigation).
create or replace function public.has_any_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_assignments sa
    join public.role_permissions rp on rp.role = sa.role
    where sa.user_id = auth.uid() and sa.active and rp.permission = p_permission
  );
$$;

-- True if the signed-in user has any active role touching this branch.
create or replace function public.has_branch_access(p_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff_assignments sa
    where sa.user_id = auth.uid()
      and sa.active
      and (sa.branch_id is null or sa.branch_id = p_branch)
  );
$$;

-- Legacy name kept so 0001 policies keep working.
create or replace function public.is_tour_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_any_permission('content.manage');
$$;

revoke all on function public.has_permission(uuid, text) from public;
revoke all on function public.has_any_permission(text) from public;
revoke all on function public.has_branch_access(uuid) from public;
grant execute on function public.has_permission(uuid, text) to anon, authenticated, service_role;
grant execute on function public.has_any_permission(text) to anon, authenticated, service_role;
grant execute on function public.has_branch_access(uuid) to anon, authenticated, service_role;
grant execute on function public.is_tour_admin() to anon, authenticated, service_role;

-- Never allow the last active super administrator to be removed or demoted.
create or replace function public.protect_last_super_admin()
returns trigger
language plpgsql
as $$
begin
  if old.role = 'super_admin' and old.active
     and (tg_op = 'DELETE' or new.active = false or new.role <> 'super_admin')
     and not exists (
       select 1 from public.staff_assignments
       where role = 'super_admin' and active and id <> old.id
     )
  then
    raise exception 'At least one active super administrator is required.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists staff_protect_last_super_admin on public.staff_assignments;
create trigger staff_protect_last_super_admin
  before update or delete on public.staff_assignments
  for each row execute function public.protect_last_super_admin();

-- Carry over existing tour administrators as head-office super administrators.
insert into public.staff_assignments (user_id, branch_id, role)
select user_id, null, 'super_admin' from public.tour_admins
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Audit trail
-- ---------------------------------------------------------------------------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_label text not null default '',
  branch_id uuid,
  table_name text not null,
  record_id text not null default '',
  action text not null,
  before_data jsonb,
  after_data jsonb
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_branch_idx on public.audit_log (branch_id, at desc);
create index if not exists audit_log_table_idx on public.audit_log (table_name, record_id);

create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_branch uuid;
  v_id text;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  begin
    v_branch := nullif(v_row ->> 'branch_id', '')::uuid;
  exception when others then
    v_branch := null;
  end;
  if tg_table_name = 'branches' then
    v_branch := (v_row ->> 'id')::uuid;
  end if;
  v_id := coalesce(v_row ->> 'id', v_row ->> 'user_id', '');
  insert into public.audit_log (actor_id, actor_label, branch_id, table_name, record_id, action, before_data, after_data)
  values (
    auth.uid(),
    coalesce(nullif(current_setting('app.actor', true), ''), case when auth.uid() is null then 'system' else '' end),
    v_branch,
    tg_table_name,
    v_id,
    lower(tg_op),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;

create or replace function public.attach_audit(p_table regclass)
returns void
language plpgsql
as $$
declare
  v_name text := 'audit_' || replace(p_table::text, 'public.', '');
begin
  execute format('drop trigger if exists %I on %s', v_name, p_table);
  execute format('create trigger %I after insert or update or delete on %s for each row execute function public.audit_row()', v_name, p_table);
end;
$$;

select public.attach_audit('public.branches');
select public.attach_audit('public.staff_assignments');
select public.attach_audit('public.profiles');
select public.attach_audit('public.tour_sections');

-- ---------------------------------------------------------------------------
-- Rate limiting (fixed window, Postgres backed)
-- ---------------------------------------------------------------------------
create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

create or replace function public.check_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_hits integer;
begin
  if p_limit < 1 or p_window_seconds < 1 then
    raise exception 'invalid rate limit configuration';
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits as rl (key, window_start, hits)
  values (left(p_key, 200), v_window, 1)
  on conflict (key, window_start) do update set hits = rl.hits + 1
  returning hits into v_hits;
  -- opportunistic cleanup of old windows
  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_limit;
end;
$$;

revoke all on function public.check_rate_limit(text, integer, integer) from public;
grant execute on function public.check_rate_limit(text, integer, integer) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.branches enable row level security;
alter table public.profiles enable row level security;
alter table public.staff_assignments enable row level security;
alter table public.role_permissions enable row level security;
alter table public.audit_log enable row level security;
alter table public.rate_limits enable row level security;

drop policy if exists branches_public_read on public.branches;
create policy branches_public_read on public.branches
  for select to anon, authenticated using (published and active);

drop policy if exists branches_staff_read on public.branches;
create policy branches_staff_read on public.branches
  for select to authenticated using (public.has_branch_access(id));

drop policy if exists branches_insert on public.branches;
create policy branches_insert on public.branches
  for insert to authenticated with check (public.has_permission(null, 'property.manage'));

drop policy if exists branches_update on public.branches;
create policy branches_update on public.branches
  for update to authenticated
  using (public.has_permission(id, 'property.manage'))
  with check (public.has_permission(id, 'property.manage'));

drop policy if exists branches_delete on public.branches;
create policy branches_delete on public.branches
  for delete to authenticated using (public.has_permission(null, 'property.manage'));

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.has_any_permission('staff.manage'));

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.has_permission(null, 'staff.manage'))
  with check (id = auth.uid() or public.has_permission(null, 'staff.manage'));

drop policy if exists assignments_read on public.staff_assignments;
create policy assignments_read on public.staff_assignments
  for select to authenticated
  using (user_id = auth.uid() or public.has_permission(branch_id, 'staff.manage'));

drop policy if exists assignments_write on public.staff_assignments;
create policy assignments_write on public.staff_assignments
  for all to authenticated
  using (public.has_permission(null, 'staff.manage'))
  with check (public.has_permission(null, 'staff.manage'));

drop policy if exists role_permissions_read on public.role_permissions;
create policy role_permissions_read on public.role_permissions
  for select to authenticated using (true);

drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log
  for select to authenticated
  using (
    (branch_id is null and public.has_permission(null, 'audit.view'))
    or (branch_id is not null and public.has_permission(branch_id, 'audit.view'))
  );

-- rate_limits: no policies; only security definer functions touch it.

-- ---------------------------------------------------------------------------
-- tour_sections: branch-aware content policies (replaces the single-admin policies)
-- ---------------------------------------------------------------------------
alter table public.tour_sections
  add column if not exists branch_id uuid references public.branches (id) on delete cascade;
create index if not exists tour_sections_branch_idx on public.tour_sections (branch_id, published, sort_order);

drop policy if exists tour_sections_select_admin on public.tour_sections;
drop policy if exists tour_sections_insert_admin on public.tour_sections;
drop policy if exists tour_sections_update_admin on public.tour_sections;
drop policy if exists tour_sections_delete_admin on public.tour_sections;

create policy tour_sections_select_admin on public.tour_sections
  for select to authenticated using (public.has_permission(branch_id, 'content.manage'));
create policy tour_sections_insert_admin on public.tour_sections
  for insert to authenticated with check (public.has_permission(branch_id, 'content.manage'));
create policy tour_sections_update_admin on public.tour_sections
  for update to authenticated
  using (public.has_permission(branch_id, 'content.manage'))
  with check (public.has_permission(branch_id, 'content.manage'));
create policy tour_sections_delete_admin on public.tour_sections
  for delete to authenticated using (public.has_permission(branch_id, 'content.manage'));

-- Storage: any staff member who can manage content or property may upload to the media bucket.
drop policy if exists tour_media_admin_insert on storage.objects;
drop policy if exists tour_media_admin_update on storage.objects;
drop policy if exists tour_media_admin_delete on storage.objects;
create policy tour_media_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'tour-media' and (public.has_any_permission('content.manage') or public.has_any_permission('property.manage')));
create policy tour_media_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'tour-media' and (public.has_any_permission('content.manage') or public.has_any_permission('property.manage')))
  with check (bucket_id = 'tour-media' and (public.has_any_permission('content.manage') or public.has_any_permission('property.manage')));
create policy tour_media_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'tour-media' and (public.has_any_permission('content.manage') or public.has_any_permission('property.manage')));

-- ---------------------------------------------------------------------------
-- Grants (RLS still decides what each role can touch)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;
grant select on public.branches to anon;
grant select, insert, update, delete on public.branches, public.profiles, public.staff_assignments, public.tour_sections to authenticated;
grant select on public.role_permissions, public.audit_log to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
