-- K-fics signed-in social features. Apply after schema.sql and related profile/admin migrations.
-- Username lookups are RPC-only: this migration never returns email addresses or IP data.

alter table public.profiles add column if not exists username text;

-- Stable, collision-safe usernames for existing accounts. Prefer signup metadata, then
-- display name, then an opaque user suffix. The unique index below is case-insensitive.
with candidates as (
  select p.id,
         coalesce(nullif(btrim(u.raw_user_meta_data ->> 'username'), ''), nullif(btrim(p.display_name), ''), 'reader') as preferred
    from public.profiles p left join auth.users u on u.id = p.id
   where p.username is null
), normalized as (
  select id,
         lower(trim(both '-' from regexp_replace(lower(preferred), '[^a-z0-9_-]+', '-', 'g'))) as base
    from candidates
), filled as (
  select id,
         case when length(base) between 3 and 24 and base ~ '^[a-z0-9][a-z0-9_-]*$'
              then base else 'reader-' || substr(replace(id::text, '-', ''), 1, 12) end as base,
         count(*) over (partition by case when length(base) between 3 and 24 and base ~ '^[a-z0-9][a-z0-9_-]*$'
              then base else 'reader-' || substr(replace(id::text, '-', ''), 1, 12) end) as duplicates
    from normalized
)
update public.profiles p
   set username = case when f.duplicates > 1 or exists (select 1 from public.profiles x where lower(x.username) = f.base and x.id <> f.id)
                       then left(f.base, 15) || '-' || substr(replace(f.id::text, '-', ''), 1, 8) else f.base end
  from filled f where p.id = f.id;

alter table public.profiles alter column username set not null;
alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles add constraint profiles_username_format
  check (username ~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,23}$');
create unique index if not exists profiles_username_lower_unique on public.profiles (lower(username));

-- Preserve the existing auth signup trigger behavior and provision a username from
-- signup metadata safely; invalid or colliding names fail with a clear constraint error.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  chosen text;
begin
  chosen := lower(trim(both '-' from regexp_replace(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'username'), ''), nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), 'reader-' || substr(replace(new.id::text, '-', ''), 1, 12)), '[^A-Za-z0-9_-]+', '-', 'g')));
  chosen := left(chosen, 24);
  if length(chosen) < 3 or chosen !~ '^[A-Za-z0-9][A-Za-z0-9_-]*$' then
    chosen := 'reader-' || substr(replace(new.id::text, '-', ''), 1, 12);
  end if;
  insert into public.profiles (id, display_name, username)
  values (new.id,
          coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), chosen),
          chosen)
  on conflict (id) do update set username = coalesce(public.profiles.username, excluded.username);
  return new;
end;
$$;

-- Direct self-service profile updates may edit the username, but never identity/role columns.
revoke insert, update on public.profiles from authenticated;
grant update (display_name, username) on public.profiles to authenticated;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='bio') then
    execute 'grant update (bio) on public.profiles to authenticated';
  end if;
end $$;

create table if not exists public.kfics_friendships (
  id bigint generated always as identity primary key,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kfics_friendships_not_self check (requester_id <> addressee_id),
  constraint kfics_friendships_pair_unique unique (requester_id, addressee_id)
);
create index if not exists kfics_friendships_addressee_status_idx on public.kfics_friendships(addressee_id, status, created_at desc);
create index if not exists kfics_friendships_requester_status_idx on public.kfics_friendships(requester_id, status, created_at desc);

create table if not exists public.kfics_draft_shares (
  story_id integer not null references public.stories(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  granted_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, recipient_id)
);
create index if not exists kfics_draft_shares_recipient_idx on public.kfics_draft_shares(recipient_id, created_at desc);

alter table public.kfics_friendships enable row level security;
alter table public.kfics_draft_shares enable row level security;
revoke all on public.kfics_friendships, public.kfics_draft_shares from anon, authenticated;
grant select on public.kfics_friendships to authenticated;
grant select on public.kfics_draft_shares to authenticated;
drop policy if exists kfics_friendships_participant_read on public.kfics_friendships;
create policy kfics_friendships_participant_read on public.kfics_friendships for select to authenticated
  using (requester_id = (select auth.uid()) or addressee_id = (select auth.uid()));
drop policy if exists kfics_shares_participant_read on public.kfics_draft_shares;
create policy kfics_shares_participant_read on public.kfics_draft_shares for select to authenticated
  using (recipient_id = (select auth.uid()) or granted_by = (select auth.uid()));

-- Additive story/chapter read policies permit only current, accepted share recipients.
drop policy if exists kfics_accepted_friends_read_shared_drafts on public.stories;
create policy kfics_accepted_friends_read_shared_drafts on public.stories for select to authenticated using (
  status = 'draft' and exists (
    select 1 from public.kfics_draft_shares sh
    join public.kfics_friendships f on f.status = 'accepted'
      and ((f.requester_id = sh.granted_by and f.addressee_id = sh.recipient_id)
        or (f.addressee_id = sh.granted_by and f.requester_id = sh.recipient_id))
    where sh.story_id = stories.id and sh.recipient_id = (select auth.uid()) and sh.granted_by = stories.author_id
  )
);
drop policy if exists kfics_accepted_friends_read_shared_chapters on public.chapters;
create policy kfics_accepted_friends_read_shared_chapters on public.chapters for select to authenticated using (
  exists (select 1 from public.stories s where s.id = chapters.story_id and s.status = 'draft'
    and exists (select 1 from public.kfics_draft_shares sh join public.kfics_friendships f on f.status = 'accepted'
      and ((f.requester_id = sh.granted_by and f.addressee_id = sh.recipient_id)
        or (f.addressee_id = sh.granted_by and f.requester_id = sh.recipient_id))
      where sh.story_id = s.id and sh.recipient_id = (select auth.uid()) and sh.granted_by = s.author_id))
);

create or replace function public.social_search_users(p_query text, p_limit integer default 20)
returns table(user_id uuid, username text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); term text := lower(btrim(coalesce(p_query,'')));
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if length(term) < 2 then return; end if;
  return query select p.id, p.username from public.profiles p
    where p.id <> uid and position(term in lower(p.username)) > 0
    order by lower(p.username) limit greatest(1, least(coalesce(p_limit,20), 25));
end; $$;

create or replace function public.social_list_friends()
returns table(request_id bigint, user_id uuid, username text, status text, direction text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  return query select f.id, case when f.requester_id = uid then f.addressee_id else f.requester_id end,
    p.username, f.status, case when f.requester_id = uid then 'outgoing' else 'incoming' end, f.created_at
  from public.kfics_friendships f join public.profiles p on p.id = case when f.requester_id = uid then f.addressee_id else f.requester_id end
  where f.requester_id = uid or f.addressee_id = uid order by f.created_at desc;
end; $$;

create or replace function public.social_request_friend(p_username text)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); target uuid; existing public.kfics_friendships%rowtype; new_id bigint;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  select id into target from public.profiles where lower(username) = lower(btrim(p_username));
  if target is null or target = uid then raise exception 'No eligible user found for that username'; end if;
  select * into existing from public.kfics_friendships f where
    (f.requester_id = uid and f.addressee_id = target) or (f.requester_id = target and f.addressee_id = uid)
    order by (f.status = 'accepted') desc, f.updated_at desc limit 1;
  if existing.id is not null then
    if existing.status = 'accepted' then raise exception 'You are already friends'; end if;
    if existing.requester_id = target and existing.status = 'pending' then
      update public.kfics_friendships set status='accepted', updated_at=now() where id=existing.id;
      return existing.id;
    end if;
    if existing.status = 'pending' then raise exception 'A friend request is already pending'; end if;
    delete from public.kfics_friendships where id=existing.id;
  end if;
  insert into public.kfics_friendships(requester_id, addressee_id) values(uid,target) returning id into new_id;
  return new_id;
end; $$;

create or replace function public.social_respond_friend(p_request_id bigint, p_accept boolean)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); changed integer;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  update public.kfics_friendships set status=case when p_accept then 'accepted' else 'declined' end, updated_at=now()
    where id=p_request_id and addressee_id=uid and status='pending';
  get diagnostics changed = row_count;
  if changed=0 then raise exception 'Incoming pending friend request not found'; end if;
  return true;
end; $$;

create or replace function public.social_remove_friend(p_request_id bigint)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); friend_id uuid; changed integer;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  select case when requester_id=uid then addressee_id else requester_id end into friend_id
    from public.kfics_friendships where id=p_request_id and status='accepted' and (requester_id=uid or addressee_id=uid);
  if friend_id is null then raise exception 'Friendship not found'; end if;
  delete from public.kfics_friendships where id=p_request_id and status='accepted' and (requester_id=uid or addressee_id=uid);
  get diagnostics changed = row_count;
  if changed=0 then raise exception 'Friendship not found'; end if;
  delete from public.kfics_draft_shares sh using public.stories s where sh.story_id=s.id and s.author_id=uid
    and sh.recipient_id=friend_id;
  return true;
end; $$;

create or replace function public.social_list_my_drafts()
returns table(story_id integer, title text, summary text, updated_at timestamptz, shared_with jsonb)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  return query select s.id, s.title::text, s.summary, s.updated_at,
    coalesce((select jsonb_agg(jsonb_build_object('user_id',sh.recipient_id,'username',p.username) order by p.username)
      from public.kfics_draft_shares sh join public.profiles p on p.id=sh.recipient_id
      where sh.story_id=s.id and sh.granted_by=uid), '[]'::jsonb)
  from public.stories s where s.author_id=uid and s.status='draft' order by s.updated_at desc;
end; $$;

create or replace function public.social_set_draft_share(p_story_id integer, p_friend_id uuid, p_share boolean)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if not exists(select 1 from public.stories where id=p_story_id and author_id=uid and status='draft') then
    raise exception 'Only the author can share their own unpublished draft'; end if;
  if p_share then
    if not exists(select 1 from public.kfics_friendships f where f.status='accepted'
      and ((f.requester_id=uid and f.addressee_id=p_friend_id) or (f.addressee_id=uid and f.requester_id=p_friend_id))) then
      raise exception 'Drafts can only be shared with accepted friends'; end if;
    insert into public.kfics_draft_shares(story_id,recipient_id,granted_by) values(p_story_id,p_friend_id,uid)
      on conflict(story_id,recipient_id) do update set granted_by=excluded.granted_by;
  else
    delete from public.kfics_draft_shares where story_id=p_story_id and recipient_id=p_friend_id and granted_by=uid;
  end if;
  return true;
end; $$;

create or replace function public.social_list_shared_drafts()
returns table(story_id integer, author_id uuid, author_username text, title text, summary text, updated_at timestamptz, chapters jsonb)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  return query select s.id,s.author_id,p.username,s.title::text,s.summary,s.updated_at,
    coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'content',c.content,'chapter_order',c.chapter_order) order by c.chapter_order)
      from public.chapters c where c.story_id=s.id),'[]'::jsonb)
  from public.stories s join public.profiles p on p.id=s.author_id
  where s.status='draft' and exists(select 1 from public.kfics_draft_shares sh join public.kfics_friendships f on f.status='accepted'
    and ((f.requester_id=sh.granted_by and f.addressee_id=sh.recipient_id) or (f.addressee_id=sh.granted_by and f.requester_id=sh.recipient_id))
    where sh.story_id=s.id and sh.recipient_id=uid and sh.granted_by=s.author_id)
  order by s.updated_at desc;
end; $$;

revoke all on function public.social_search_users(text,integer), public.social_list_friends(), public.social_request_friend(text), public.social_respond_friend(bigint,boolean), public.social_remove_friend(bigint), public.social_list_my_drafts(), public.social_set_draft_share(integer,uuid,boolean), public.social_list_shared_drafts() from public, anon;
grant execute on function public.social_search_users(text,integer), public.social_list_friends(), public.social_request_friend(text), public.social_respond_friend(bigint,boolean), public.social_remove_friend(bigint), public.social_list_my_drafts(), public.social_set_draft_share(integer,uuid,boolean), public.social_list_shared_drafts() to authenticated;
