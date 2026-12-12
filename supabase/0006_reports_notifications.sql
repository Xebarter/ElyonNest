-- Elyon Nest 0006: management reports and the guest email outbox.
-- Apply after 0005_payments.sql. Safe to re-run.

-- ---------------------------------------------------------------------------
-- Daily performance. Runs with the caller's rights and also checks reports.view per branch,
-- so a branch manager can never read another branch even when passing a null branch.
-- ---------------------------------------------------------------------------
create or replace function public.report_daily(p_branch uuid, p_from date, p_to date)
returns table (
  day date,
  available integer,
  sold integer,
  room_revenue bigint,
  collected bigint,
  refunded bigint
)
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'choose a date range of up to one year' using errcode = '22023';
  end if;
  return query
  with days as (
    select d::date as day from generate_series(p_from, p_to, interval '1 day') d
  ),
  inventory as (
    select count(*)::integer as n
      from public.units u
     where u.active and not u.out_of_service
       and (p_branch is null or u.branch_id = p_branch)
       and public.has_permission(u.branch_id, 'reports.view')
  ),
  stays as (
    select r.id, r.check_in, r.check_out, r.nights,
           (r.room_total - r.discount_total)::numeric as net_room
      from public.reservations r
     where r.status in ('confirmed', 'checked_in', 'checked_out')
       and (p_branch is null or r.branch_id = p_branch)
       and public.has_permission(r.branch_id, 'reports.view')
       and r.check_in <= p_to and r.check_out > p_from
  ),
  money as (
    select (p.completed_at at time zone 'Africa/Kampala')::date as day,
           coalesce(sum(p.amount) filter (where p.kind = 'payment'), 0)::bigint as collected,
           coalesce(sum(p.amount) filter (where p.kind = 'refund'), 0)::bigint as refunded
      from public.payments p
     where p.status = 'succeeded' and p.kind in ('payment', 'refund')
       and (p_branch is null or p.branch_id = p_branch)
       and public.has_permission(p.branch_id, 'reports.view')
       and p.completed_at >= (p_from::timestamp at time zone 'Africa/Kampala')
       and p.completed_at < ((p_to + 1)::timestamp at time zone 'Africa/Kampala')
     group by 1
  )
  select d.day,
         (select n from inventory),
         (select count(*) from stays s where s.check_in <= d.day and s.check_out > d.day)::integer,
         coalesce((select round(sum(s.net_room / s.nights)) from stays s where s.check_in <= d.day and s.check_out > d.day), 0)::bigint,
         coalesce(m.collected, 0)::bigint,
         coalesce(m.refunded, 0)::bigint
    from days d
    left join money m on m.day = d.day
   order by d.day;
end;
$$;

-- ---------------------------------------------------------------------------
-- Email outbox: rows are written by a trigger when a booking is confirmed or cancelled,
-- and delivered by the server (Resend). One row per reservation and kind, so retries never duplicate.
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id) on delete cascade,
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  kind text not null check (kind in ('booking_confirmed', 'booking_cancelled')),
  to_email text not null,
  subject text not null,
  body text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (reservation_id, kind)
);
create index if not exists notifications_pending_idx on public.notifications (created_at) where status = 'pending';

create or replace function public.enqueue_reservation_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest public.guests;
  v_branch public.branches;
  v_type text;
  v_unit text;
  v_kind text;
  v_subject text;
  v_body text;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status = 'confirmed' then
    v_kind := 'booking_confirmed';
  elsif new.status = 'cancelled' and old.status = 'confirmed' then
    v_kind := 'booking_cancelled';
  else
    return new;
  end if;

  select * into v_guest from public.guests where id = new.guest_id;
  if coalesce(v_guest.email, '') = '' then return new; end if;
  select * into v_branch from public.branches where id = new.branch_id;
  select name into v_type from public.unit_types where id = new.unit_type_id;

  if v_kind = 'booking_confirmed' then
    v_subject := 'Your stay at ' || v_branch.name || ' is confirmed (' || new.reference || ')';
    v_body := 'Hello ' || split_part(v_guest.full_name, ' ', 1) || E',\n\n'
      || 'Your booking is confirmed.' || E'\n\n'
      || 'Reference: ' || new.reference || E'\n'
      || 'Apartment: ' || coalesce(v_type, '') || E'\n'
      || 'Check-in: ' || new.check_in || ' from ' || to_char(v_branch.check_in_time, 'HH24:MI') || E'\n'
      || 'Check-out: ' || new.check_out || ' by ' || to_char(v_branch.check_out_time, 'HH24:MI') || E'\n'
      || 'Guests: ' || (new.adults + new.children) || E'\n'
      || 'Total: ' || new.currency || ' ' || new.total || E'\n'
      || case when new.security_deposit > 0 then 'A refundable security deposit of ' || new.currency || ' ' || new.security_deposit || E' is collected at check-in.\n' else '' end
      || E'\n' || v_branch.name || case when v_branch.address <> '' then E'\n' || v_branch.address else '' end
      || case when v_branch.phone <> '' then E'\nPhone: ' || v_branch.phone else '' end
      || E'\n\nPlease bring a valid ID to check-in.';
  else
    v_subject := 'Your booking ' || new.reference || ' has been cancelled';
    v_body := 'Hello ' || split_part(v_guest.full_name, ' ', 1) || E',\n\n'
      || 'Your booking ' || new.reference || ' at ' || v_branch.name || ' (' || new.check_in || ' to ' || new.check_out || ') has been cancelled.' || E'\n\n'
      || 'If you paid anything, our team will contact you about the refund. '
      || case when v_branch.phone <> '' then 'Questions? Call ' || v_branch.phone || '.' else '' end;
  end if;

  insert into public.notifications (branch_id, reservation_id, kind, to_email, subject, body)
  values (new.branch_id, new.id, v_kind, v_guest.email, v_subject, v_body)
  on conflict (reservation_id, kind) do nothing;
  return new;
end;
$$;

drop trigger if exists reservations_notify on public.reservations;
create trigger reservations_notify after update of status on public.reservations
  for each row execute function public.enqueue_reservation_notification();

alter table public.notifications enable row level security;
-- Staff can see what was sent for their branch; writes happen only through the trigger and the server.
drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for select to authenticated
  using (public.has_permission(branch_id, 'reservations.view'));
grant select on public.notifications to authenticated;

revoke all on function public.enqueue_reservation_notification() from public, anon, authenticated;
revoke all on function public.report_daily(uuid, date, date) from public, anon;
grant execute on function public.report_daily(uuid, date, date) to authenticated, service_role;

grant all on all tables in schema public to service_role;
