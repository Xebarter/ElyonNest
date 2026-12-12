-- Elyon Nest tour CMS: tables, RLS, storage, and admin bootstrap.
-- Run once in the Supabase SQL Editor.

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.tour_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

comment on table public.tour_admins is
  'Users authorized to manage tour_sections. Membership is granted via SQL/service role only.';

create table if not exists public.tour_sections (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  eyebrow text not null default '',
  description text not null default '',
  category text not null
    check (category in ('hero', 'apartment', 'facility', 'service', 'gallery', 'promotion')),
  layout text not null
    check (layout in ('split', 'full')),
  animation text not null
    check (animation in ('fade', 'rise', 'none')),
  media_url text not null default '',
  media_type text not null
    check (media_type in ('image', 'video')),
  media_alt text not null default '',
  occupancy text not null default '',
  price text not null default '',
  cta_label text not null default '',
  cta_url text not null default '',
  sort_order integer not null default 0
    check (sort_order between -100000 and 100000),
  published boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists tour_sections_published_sort_idx
  on public.tour_sections (published, sort_order, id);

comment on table public.tour_sections is
  'Published rows power the public tour; admins manage all rows via tour_admins membership.';

-- Table privileges (RLS still applies for anon/authenticated; service_role bypasses RLS)
grant select, insert, update, delete on table public.tour_admins to anon, authenticated, service_role;
grant select, insert, update, delete on table public.tour_sections to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RLS helper + policies
-- ---------------------------------------------------------------------------
create or replace function public.is_tour_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tour_admins
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_tour_admin() from public;
grant execute on function public.is_tour_admin() to anon, authenticated;

alter table public.tour_admins enable row level security;
alter table public.tour_sections enable row level security;

drop policy if exists "tour_admins_select_own" on public.tour_admins;
create policy "tour_admins_select_own"
  on public.tour_admins
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "tour_sections_select_published" on public.tour_sections;
create policy "tour_sections_select_published"
  on public.tour_sections
  for select
  to anon, authenticated
  using (published = true);

drop policy if exists "tour_sections_select_admin" on public.tour_sections;
create policy "tour_sections_select_admin"
  on public.tour_sections
  for select
  to authenticated
  using (public.is_tour_admin());

drop policy if exists "tour_sections_insert_admin" on public.tour_sections;
create policy "tour_sections_insert_admin"
  on public.tour_sections
  for insert
  to authenticated
  with check (public.is_tour_admin());

drop policy if exists "tour_sections_update_admin" on public.tour_sections;
create policy "tour_sections_update_admin"
  on public.tour_sections
  for update
  to authenticated
  using (public.is_tour_admin())
  with check (public.is_tour_admin());

drop policy if exists "tour_sections_delete_admin" on public.tour_sections;
create policy "tour_sections_delete_admin"
  on public.tour_sections
  for delete
  to authenticated
  using (public.is_tour_admin());

-- ---------------------------------------------------------------------------
-- Storage: public tour-media bucket
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tour-media',
  'tour-media',
  true,
  52428800, -- 50 MB
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/avif',
    'video/mp4',
    'video/webm'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "tour_media_public_select" on storage.objects;
create policy "tour_media_public_select"
  on storage.objects
  for select
  to public
  using (bucket_id = 'tour-media');

drop policy if exists "tour_media_admin_insert" on storage.objects;
create policy "tour_media_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'tour-media'
    and public.is_tour_admin()
  );

drop policy if exists "tour_media_admin_update" on storage.objects;
create policy "tour_media_admin_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'tour-media'
    and public.is_tour_admin()
  )
  with check (
    bucket_id = 'tour-media'
    and public.is_tour_admin()
  );

drop policy if exists "tour_media_admin_delete" on storage.objects;
create policy "tour_media_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'tour-media'
    and public.is_tour_admin()
  );

-- ---------------------------------------------------------------------------
-- Seed: grant /admin access (run after this email has signed up once)
-- ---------------------------------------------------------------------------
insert into public.tour_admins (user_id)
select id
from auth.users
where lower(email) = lower('sebenock027@gmail.com')
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------------
-- Fix: if /admin shows "permission denied for table …", run these grants
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on table public.tour_admins to anon, authenticated, service_role;
grant select, insert, update, delete on table public.tour_sections to anon, authenticated, service_role;
