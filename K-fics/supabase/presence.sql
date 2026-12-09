-- K-fics "who's online" for admins. Run once in Supabase SQL Editor (after admin.sql). Safe to re-run.

-- Presence lives in its own table so it is NOT part of the publicly readable profiles.
create table if not exists public.presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  last_seen timestamptz not null default now()
);
alter table public.presence enable row level security;
revoke all on public.presence from anon, authenticated;
grant select on public.presence to authenticated;
drop policy if exists "Admins read presence" on public.presence;
create policy "Admins read presence" on public.presence
for select to authenticated using (public.is_admin());

-- Signed-in pages call this every couple of minutes. It can only touch the caller's own row.
create or replace function public.touch_presence()
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return; end if;
  if exists (select 1 from public.presence where user_id = uid and last_seen > now() - interval '1 minute') then return; end if;
  insert into public.presence (user_id, last_seen) values (uid, now())
  on conflict (user_id) do update set last_seen = now()
  where public.presence.last_seen <= now() - interval '1 minute';
end;
$$;

-- Admins only: who was active within the last p_minutes (1-60).
create or replace function public.admin_online_users(p_minutes integer default 5)
returns table (id uuid, display_name text, is_admin boolean, is_owner boolean, seconds_ago integer)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  return query
    select p.id, p.display_name, p.is_admin, p.is_owner, extract(epoch from (now() - pr.last_seen))::integer
    from public.presence pr join public.profiles p on p.id = pr.user_id
    where pr.last_seen > now() - make_interval(mins => greatest(1, least(coalesce(p_minutes, 5), 60)))
    order by pr.last_seen desc;
end;
$$;

revoke all on function public.touch_presence() from public, anon;
revoke all on function public.admin_online_users(integer) from public, anon;
grant execute on function public.touch_presence() to authenticated;
grant execute on function public.admin_online_users(integer) to authenticated;
