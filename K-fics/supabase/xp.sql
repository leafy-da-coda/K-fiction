-- K-fics XP system.
-- Apply after schema.sql, admin.sql, accounts.sql, and overwrite.sql.
-- XP is public profile data, but every change is server-side and recorded in a private ledger.

begin;

alter table public.profiles
  add column if not exists xp bigint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_xp_nonnegative'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles add constraint profiles_xp_nonnegative check (xp >= 0);
  end if;
end;
$$;

-- Ensure there is no table-wide self-service UPDATE path to XP. Any existing
-- column-specific profile editing grants (bio/avatar/name) remain untouched.
revoke update on table public.profiles from anon, authenticated;
revoke update (xp) on table public.profiles from anon, authenticated;

create table if not exists public.kfics_xp_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  delta bigint not null check (delta <> 0),
  event_type text not null check (event_type in ('book_publish', 'chapter_publish', 'overwrite_adjust', 'owner_adjust')),
  source_key text unique,
  created_at timestamptz not null default now()
);
alter table public.kfics_xp_ledger enable row level security;
revoke all on public.kfics_xp_ledger from public, anon, authenticated;
drop policy if exists kfics_xp_ledger_no_client_access on public.kfics_xp_ledger;
create policy kfics_xp_ledger_no_client_access on public.kfics_xp_ledger
  for all to anon, authenticated using (false) with check (false);
create index if not exists kfics_xp_ledger_user_created_idx
  on public.kfics_xp_ledger(user_id, created_at desc);

-- Internal, one-time award helper. Stable source keys stop re-publishing a
-- book/chapter from awarding the same XP repeatedly.
create or replace function public.kfics_xp_award_once(
  p_user_id uuid, p_event_type text, p_source_key text, p_points integer
)
returns void language plpgsql security definer set search_path = public
as $$
declare inserted integer;
begin
  if p_user_id is null or p_event_type is null or p_event_type not in ('book_publish', 'chapter_publish')
    or p_source_key is null or p_points <= 0 then
    raise exception 'Invalid XP award.' using errcode = '22023';
  end if;
  insert into public.kfics_xp_ledger(user_id, actor_id, delta, event_type, source_key)
    values (p_user_id, auth.uid(), p_points, p_event_type, p_source_key)
    on conflict (source_key) do nothing;
  get diagnostics inserted = row_count;
  if inserted > 0 then
    update public.profiles set xp = xp + p_points where id = p_user_id;
  end if;
end;
$$;
revoke all on function public.kfics_xp_award_once(uuid, text, text, integer) from public, anon, authenticated;

create or replace function public.kfics_xp_on_story_publish()
returns trigger language plpgsql security definer set search_path = public
as $$
declare chapter_row record;
begin
  if new.status <> 'published' or new.content_type <> 'book' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.status = 'published' and old.content_type = 'book' then return new; end if;
  end if;
  perform public.kfics_xp_award_once(new.author_id, 'book_publish', 'story:' || new.id::text, 20);
  for chapter_row in select c.id from public.chapters c where c.story_id = new.id loop
    perform public.kfics_xp_award_once(new.author_id, 'chapter_publish', 'chapter:' || chapter_row.id::text, 5);
  end loop;
  return new;
end;
$$;
revoke all on function public.kfics_xp_on_story_publish() from public, anon, authenticated;
drop trigger if exists stories_xp_on_publish on public.stories;
create trigger stories_xp_on_publish
  after insert or update of status, content_type on public.stories
  for each row execute function public.kfics_xp_on_story_publish();

create or replace function public.kfics_xp_on_chapter_publish()
returns trigger language plpgsql security definer set search_path = public
as $$
declare book_author uuid;
begin
  select s.author_id into book_author from public.stories s
    where s.id = new.story_id and s.status = 'published' and s.content_type = 'book';
  if book_author is not null then
    perform public.kfics_xp_award_once(book_author, 'chapter_publish', 'chapter:' || new.id::text, 5);
  end if;
  return new;
end;
$$;
revoke all on function public.kfics_xp_on_chapter_publish() from public, anon, authenticated;
drop trigger if exists chapters_xp_on_publish on public.chapters;
create trigger chapters_xp_on_publish
  after insert or update of story_id on public.chapters
  for each row execute function public.kfics_xp_on_chapter_publish();

-- Backfill existing published books and their chapters exactly once.
with award_rows as (
  select s.author_id as user_id, 'book_publish'::text as event_type,
    'story:' || s.id::text as source_key, 20::bigint as delta
  from public.stories s where s.status = 'published' and s.content_type = 'book'
  union all
  select s.author_id, 'chapter_publish'::text, 'chapter:' || c.id::text, 5::bigint
  from public.stories s join public.chapters c on c.story_id = s.id
  where s.status = 'published' and s.content_type = 'book'
), inserted as (
  insert into public.kfics_xp_ledger(user_id, actor_id, delta, event_type, source_key)
  select user_id, null, delta, event_type, source_key from award_rows
  on conflict (source_key) do nothing
  returning user_id, delta
), totals as (
  select user_id, sum(delta) as delta from inserted group by user_id
)
update public.profiles p set xp = p.xp + totals.delta
from totals where p.id = totals.user_id;

-- Overwrite may adjust any non-Creator account. Creator accounts remain protected.
create or replace function public.kfics_overwrite_search_xp_profiles(p_query text default '', p_limit integer default 20)
returns table(id uuid, username text, display_name text, xp bigint)
language plpgsql stable security definer set search_path = public
as $$
declare term text := left(btrim(coalesce(p_query, '')), 80);
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.display_name, p.xp
    from public.profiles p
    where not coalesce(p.is_creator, false)
      and (term = '' or position(lower(term) in lower(coalesce(p.username, '') || ' ' || p.display_name)) > 0)
    order by p.display_name, p.id
    limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;

drop function if exists public.kfics_overwrite_adjust_xp(uuid, integer);
create or replace function public.kfics_overwrite_adjust_xp(p_user_id uuid, p_delta bigint)
returns bigint language plpgsql security definer set search_path = public
as $$
declare new_xp bigint; target_name text;
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;
  if auth.uid() is null or p_user_id is null or p_delta is null or p_delta = 0 then
    raise exception 'A signed-in Overwrite user and nonzero XP adjustment are required.' using errcode = '22023';
  end if;
  update public.profiles p set xp = p.xp + p_delta
    where p.id = p_user_id and not coalesce(p.is_creator, false) and p.xp + p_delta >= 0
    returning p.xp, p.display_name into new_xp, target_name;
  if not found then
    if exists (select 1 from public.profiles p where p.id = p_user_id and p.is_creator) then
      raise exception 'Creator XP is protected from Overwrite.' using errcode = '42501';
    elsif not exists (select 1 from public.profiles p where p.id = p_user_id) then
      raise exception 'That profile was not found.' using errcode = 'P0002';
    else
      raise exception 'XP cannot be reduced below zero.' using errcode = '22023';
    end if;
  end if;
  insert into public.kfics_xp_ledger(user_id, actor_id, delta, event_type)
    values (p_user_id, auth.uid(), p_delta, 'overwrite_adjust');
  perform public.kfics_overwrite_audit_write('adjust_xp', p_user_id::text || ':' || p_delta::text);
  return new_xp;
end;
$$;

-- Owner controls can adjust all accounts, including Creator accounts.
create or replace function public.admin_search_xp_profiles(p_query text default '', p_limit integer default 20)
returns table(id uuid, username text, display_name text, xp bigint, is_creator boolean)
language plpgsql stable security definer set search_path = public
as $$
declare term text := left(btrim(coalesce(p_query, '')), 80);
begin
  if not public.is_owner() then
    raise exception 'Only the owner can manage XP for all accounts.' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.display_name, p.xp, coalesce(p.is_creator, false)
    from public.profiles p
    where term = '' or position(lower(term) in lower(coalesce(p.username, '') || ' ' || p.display_name)) > 0
    order by p.display_name, p.id
    limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;

drop function if exists public.admin_adjust_xp(uuid, integer);
create or replace function public.admin_adjust_xp(p_user uuid, p_delta bigint)
returns bigint language plpgsql security definer set search_path = public
as $$
declare new_xp bigint; target_name text;
begin
  if not public.is_owner() then
    raise exception 'Only the owner can adjust XP for everyone.' using errcode = '42501';
  end if;
  if auth.uid() is null or p_user is null or p_delta is null or p_delta = 0 then
    raise exception 'A signed-in owner and nonzero XP adjustment are required.' using errcode = '22023';
  end if;
  update public.profiles p set xp = p.xp + p_delta
    where p.id = p_user and p.xp + p_delta >= 0
    returning p.xp, p.display_name into new_xp, target_name;
  if not found then
    if not exists (select 1 from public.profiles p where p.id = p_user) then
      raise exception 'That profile was not found.' using errcode = 'P0002';
    else
      raise exception 'XP cannot be reduced below zero.' using errcode = '22023';
    end if;
  end if;
  insert into public.kfics_xp_ledger(user_id, actor_id, delta, event_type)
    values (p_user, auth.uid(), p_delta, 'owner_adjust');
  perform public.log_admin_action('xp_adjust', 'Adjusted ' || target_name || ' by ' || p_delta::text || ' XP; new total ' || new_xp::text);
  return new_xp;
end;
$$;

revoke all on function public.kfics_overwrite_search_xp_profiles(text, integer),
  public.kfics_overwrite_adjust_xp(uuid, bigint),
  public.admin_search_xp_profiles(text, integer),
  public.admin_adjust_xp(uuid, bigint)
  from public, anon;
revoke all on function public.kfics_overwrite_search_xp_profiles(text, integer),
  public.kfics_overwrite_adjust_xp(uuid, bigint),
  public.admin_search_xp_profiles(text, integer),
  public.admin_adjust_xp(uuid, bigint)
  from authenticated;
grant execute on function public.kfics_overwrite_search_xp_profiles(text, integer),
  public.kfics_overwrite_adjust_xp(uuid, bigint),
  public.admin_search_xp_profiles(text, integer),
  public.admin_adjust_xp(uuid, bigint)
  to authenticated;

commit;
