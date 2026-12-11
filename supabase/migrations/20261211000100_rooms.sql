create table public.jornada_rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  guest_id uuid,
  owner_name text not null check (owner_name in ('Mateus', 'Tamires')),
  invite_hash text unique,
  remote boolean not null,
  revision integer not null default 0,
  state jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.jornada_rooms enable row level security;
revoke all on public.jornada_rooms from anon, authenticated;
grant select, insert, update on public.jornada_rooms to service_role;

create table public.jornada_signals (
  id uuid primary key references public.jornada_rooms(id) on delete cascade,
  revision integer not null
);
alter table public.jornada_signals enable row level security;
revoke all on public.jornada_signals from anon, authenticated;
grant select on public.jornada_signals to authenticated;

create function public.jornada_is_member(room_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.jornada_rooms r
    where r.id = room_id and auth.uid() in (r.owner_id, r.guest_id)
  )
$$;
revoke all on function public.jornada_is_member(uuid) from public;
grant execute on function public.jornada_is_member(uuid) to authenticated;

create policy "Members receive revision notices"
on public.jornada_signals for select to authenticated
using (public.jornada_is_member(id));

create function public.jornada_signal_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.jornada_signals(id, revision) values (new.id, new.revision)
  on conflict (id) do update set revision = excluded.revision;
  return new;
end
$$;
revoke all on function public.jornada_signal_change() from public;

create trigger jornada_signal_change after insert or update of revision
on public.jornada_rooms for each row execute function public.jornada_signal_change();

alter publication supabase_realtime add table public.jornada_signals;

create table public.jornada_ai_budget (
  period text primary key,
  used integer not null
);
alter table public.jornada_ai_budget enable row level security;
revoke all on public.jornada_ai_budget from anon, authenticated;

create function public.jornada_reserve_ai(daily_limit integer) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  day_key text := 'd:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD');
  minute_key text := 'm:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI');
begin
  if daily_limit < 1 or daily_limit > 500 then return false; end if;
  insert into public.jornada_ai_budget values (day_key, 1)
  on conflict (period) do update set used = public.jornada_ai_budget.used + 1
  where public.jornada_ai_budget.used < daily_limit;
  if not found then return false; end if;
  insert into public.jornada_ai_budget values (minute_key, 1)
  on conflict (period) do update set used = public.jornada_ai_budget.used + 1
  where public.jornada_ai_budget.used < 5;
  if not found then
    update public.jornada_ai_budget set used = used - 1 where period = day_key;
    return false;
  end if;
  return true;
end
$$;
revoke all on function public.jornada_reserve_ai(integer) from public, anon, authenticated;
grant execute on function public.jornada_reserve_ai(integer) to service_role;
