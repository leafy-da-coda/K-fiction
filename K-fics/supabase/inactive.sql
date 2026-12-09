-- K-fics: inactive accounts (admins can list and delete accounts idle for 14+ days).
-- Run once in Supabase SQL Editor, after schema.sql, admin.sql and presence.sql. Safe to re-run.
--
-- WARNING: deleting an account deletes everything it owns (stories, chapters, library).
-- "Activity" = the latest of: last heartbeat, last sign-in, account creation, and the moment
-- activity tracking began. That last term means nobody can be listed as inactive until tracking
-- has been running for 14 days, so people who read on a saved login are never wrongly flagged.

create table if not exists public.app_meta (
  key text primary key,
  value timestamptz not null
);
alter table public.app_meta enable row level security;
revoke all on public.app_meta from anon, authenticated;   -- only the functions below can touch it

-- If heartbeats were already being recorded, start tracking from the oldest known one (conservative).
insert into public.app_meta (key, value)
select 'presence_started', min(last_seen) from public.presence having min(last_seen) is not null
on conflict (key) do nothing;

-- Heartbeat now also records when tracking started (first call wins).
create or replace function public.touch_presence()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.app_meta (key, value) values ('presence_started', now()) on conflict (key) do nothing;
  insert into public.presence (user_id, last_seen) values (auth.uid(), now())
  on conflict (user_id) do update set last_seen = now();
end;
$$;
revoke all on function public.touch_presence() from public, anon;
grant execute on function public.touch_presence() to authenticated;

-- When did activity tracking begin? (null = no heartbeat yet, so nobody is eligible.)
create or replace function public.admin_activity_tracking_since()
returns timestamptz language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  return (select value from public.app_meta where key = 'presence_started');
end;
$$;

-- Inactive, non-staff accounts, oldest activity first. p_days is never below 14.
create or replace function public.admin_inactive_users(
  p_days integer default 14, p_empty_only boolean default false, p_limit integer default 10, p_offset integer default 0)
returns table (id uuid, display_name text, created_at timestamptz, last_active timestamptz,
               days_inactive integer, story_count integer, published_count integer)
language plpgsql security definer set search_path = public as $$
declare cutoff timestamptz; started timestamptz;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  cutoff := now() - make_interval(days => greatest(coalesce(p_days, 14), 14));
  select value into started from public.app_meta where key = 'presence_started';
  if started is null then return; end if;   -- tracking has not begun: nobody can be judged inactive
  return query
    select x.id, x.display_name, x.created_at, x.last_active,
           floor(extract(epoch from (now() - x.last_active)) / 86400)::integer,
           x.stories, x.published
    from (
      select p.id, p.display_name, p.created_at,
             greatest(coalesce(pr.last_seen, '-infinity'::timestamptz), coalesce(u.last_sign_in_at, '-infinity'::timestamptz), p.created_at, started) as last_active,
             (select count(*)::integer from public.stories s where s.author_id = p.id) as stories,
             (select count(*)::integer from public.stories s where s.author_id = p.id and s.status = 'published') as published
      from public.profiles p
      join auth.users u on u.id = p.id
      left join public.presence pr on pr.user_id = p.id
      where not p.is_admin and not p.is_owner and p.id <> auth.uid()
    ) x
    where x.last_active < cutoff and (not coalesce(p_empty_only, false) or x.stories = 0)
    order by x.last_active asc, x.id
    limit greatest(least(coalesce(p_limit, 10), 50), 1) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- Delete one inactive account. Re-checks everything on the server; logged before deleting.
create or replace function public.admin_delete_inactive_user(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t record; started timestamptz; last_act timestamptz; n_stories integer;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select p.id, p.display_name, p.is_admin, p.is_owner, p.created_at, pr.last_seen, u.last_sign_in_at into t
    from public.profiles p join auth.users u on u.id = p.id left join public.presence pr on pr.user_id = p.id
    where p.id = p_user;
  if not found then raise exception 'That account no longer exists.'; end if;
  if t.id = auth.uid() then raise exception 'You cannot delete your own account here.'; end if;
  if t.is_admin or t.is_owner then raise exception 'Staff accounts cannot be deleted here.'; end if;
  select value into started from public.app_meta where key = 'presence_started';
  if started is null then raise exception 'Activity tracking has not started yet.'; end if;
  last_act := greatest(coalesce(t.last_seen, '-infinity'::timestamptz), coalesce(t.last_sign_in_at, '-infinity'::timestamptz), t.created_at, started);
  if last_act >= now() - interval '14 days' then raise exception 'This account was active within the last 14 days.'; end if;
  select count(*)::integer into n_stories from public.stories where author_id = p_user;
  perform public.log_admin_action('delete_user', 'Deleted inactive account "' || t.display_name || '" (' || n_stories || ' stories removed, last active ' || to_char(last_act, 'YYYY-MM-DD') || ')');
  delete from auth.users where id = p_user;   -- cascades to profile, stories, chapters, library, presence
end;
$$;

revoke all on function public.admin_activity_tracking_since() from public, anon;
revoke all on function public.admin_inactive_users(integer, boolean, integer, integer) from public, anon;
revoke all on function public.admin_delete_inactive_user(uuid) from public, anon;
grant execute on function public.admin_activity_tracking_since() to authenticated;
grant execute on function public.admin_inactive_users(integer, boolean, integer, integer) to authenticated;
grant execute on function public.admin_delete_inactive_user(uuid) to authenticated;
