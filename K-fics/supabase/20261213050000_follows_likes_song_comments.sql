-- Followers, likes on posts (books, quizzes, polls, songs), song comments and quiz/poll read counts.
-- All writes go through SECURITY DEFINER functions; tables have RLS on and no direct write grants.

-- ---------- Follows ----------
create table if not exists public.kfics_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followee_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  constraint kfics_follows_not_self check (follower_id <> followee_id)
);
create index if not exists kfics_follows_followee_idx on public.kfics_follows(followee_id, created_at desc);
alter table public.kfics_follows enable row level security;
drop policy if exists kfics_follows_public_read on public.kfics_follows;
create policy kfics_follows_public_read on public.kfics_follows for select to anon, authenticated using (true);
revoke insert, update, delete on public.kfics_follows from anon, authenticated;
grant select on public.kfics_follows to anon, authenticated;

create or replace function public.kfics_profile_card(p_user uuid)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'name_color', p.name_color,
    'avatar_path', p.avatar_path, 'avatar_emoji', p.avatar_emoji, 'avatar_design', p.avatar_design, 'avatar_animation', p.avatar_animation)
  from public.profiles p where p.id = p_user;
$$;

create or replace function public.kfics_follow_summary(p_user uuid)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select jsonb_build_object(
    'user_id', p_user,
    'followers', (select count(*) from public.kfics_follows f where f.followee_id = p_user),
    'following', (select count(*) from public.kfics_follows f where f.follower_id = p_user),
    'i_follow', coalesce((select true from public.kfics_follows f where f.follower_id = auth.uid() and f.followee_id = p_user), false),
    'follows_me', coalesce((select true from public.kfics_follows f where f.follower_id = p_user and f.followee_id = auth.uid()), false)
  );
$$;

create or replace function public.kfics_set_follow(p_user uuid, p_follow boolean)
returns jsonb language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to follow people.' using errcode = '42501'; end if;
  if public.is_feature_banned('all') then raise exception 'Social features are blocked for this account.' using errcode = '42501'; end if;
  if p_user is null or p_user = uid then raise exception 'You cannot follow yourself.' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'That person could not be found.' using errcode = '22023'; end if;
  if coalesce(p_follow, false) then
    insert into public.kfics_follows(follower_id, followee_id) values (uid, p_user) on conflict do nothing;
  else
    delete from public.kfics_follows where follower_id = uid and followee_id = p_user;
  end if;
  return public.kfics_follow_summary(p_user);
end; $$;

create or replace function public.kfics_list_follows(p_user uuid, p_direction text, p_limit integer default 50, p_offset integer default 0)
returns table(profile jsonb, followed_at timestamptz, i_follow boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select public.kfics_profile_card(case when p_direction = 'following' then f.followee_id else f.follower_id end),
         f.created_at,
         exists (select 1 from public.kfics_follows m where m.follower_id = auth.uid()
                 and m.followee_id = case when p_direction = 'following' then f.followee_id else f.follower_id end)
  from public.kfics_follows f
  where (p_direction = 'following' and f.follower_id = p_user) or (p_direction <> 'following' and f.followee_id = p_user)
  order by f.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 100)) offset greatest(0, coalesce(p_offset, 0));
$$;

create or replace function public.kfics_search_people(p_query text)
returns table(profile jsonb, followers bigint, i_follow boolean)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare q text := btrim(coalesce(p_query, ''));
begin
  if char_length(q) < 2 then raise exception 'Type at least 2 characters.' using errcode = '22023'; end if;
  q := replace(replace(replace(lower(q), '\', '\\'), '%', '\%'), '_', '\_');
  return query
  select public.kfics_profile_card(p.id),
         (select count(*) from public.kfics_follows f where f.followee_id = p.id),
         exists (select 1 from public.kfics_follows f where f.follower_id = auth.uid() and f.followee_id = p.id)
  from public.profiles p
  where (lower(coalesce(p.username, '')) like '%' || q || '%' or lower(coalesce(p.display_name, '')) like '%' || q || '%')
    and p.id is distinct from auth.uid()
  order by (lower(coalesce(p.username, '')) = q or lower(coalesce(p.display_name, '')) = q) desc, p.display_name
  limit 20;
end; $$;

create or replace function public.kfics_suggested_people(p_limit integer default 8)
returns table(profile jsonb, followers bigint, i_follow boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with creators as (
    select s.author_id as uid, max(s.updated_at) as last_at from public.stories s where s.status = 'published' and s.age_label <> 'R18' group by 1
    union all
    select l.author_id, max(l.updated_at) from public.lyrics l where l.status = 'published' group by 1
  ), ranked as (select uid, max(last_at) as last_at from creators group by uid)
  select public.kfics_profile_card(r.uid), (select count(*) from public.kfics_follows f where f.followee_id = r.uid), false
  from ranked r join public.profiles p on p.id = r.uid
  where r.uid is distinct from auth.uid()
    and not exists (select 1 from public.kfics_follows f where f.follower_id = auth.uid() and f.followee_id = r.uid)
  order by r.last_at desc
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$$;

-- Newest published books, quizzes, polls and songs from people you follow.
create or replace function public.kfics_following_feed(p_limit integer default 30, p_offset integer default 0)
returns table(kind text, id bigint, title text, summary text, genre text, published_at timestamptz, author jsonb)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to see posts from people you follow.' using errcode = '42501'; end if;
  return query
  select * from (
    select s.content_type::text, s.id::bigint, s.title::text, s.summary::text, s.genre::text, s.updated_at, public.kfics_profile_card(s.author_id)
    from public.stories s join public.kfics_follows f on f.followee_id = s.author_id and f.follower_id = uid
    where s.status = 'published' and s.age_label <> 'R18'
    union all
    select 'lyrics'::text, l.id::bigint, l.title::text, left(l.lyrics, 140)::text, 'Lyrics'::text, l.updated_at, public.kfics_profile_card(l.author_id)
    from public.lyrics l join public.kfics_follows f on f.followee_id = l.author_id and f.follower_id = uid
    where l.status = 'published'
  ) feed
  order by 6 desc
  limit greatest(1, least(coalesce(p_limit, 30), 100)) offset greatest(0, coalesce(p_offset, 0));
end; $$;

-- ---------- Likes on posts ----------
create table if not exists public.kfics_post_likes (
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('story', 'lyrics')),
  target_id bigint not null,
  created_at timestamptz not null default now(),
  primary key (user_id, target_type, target_id)
);
create index if not exists kfics_post_likes_target_idx on public.kfics_post_likes(target_type, target_id);
alter table public.kfics_post_likes enable row level security;
revoke all on public.kfics_post_likes from anon, authenticated;

create or replace function public.kfics_post_is_public(p_type text, p_id bigint)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case
    when p_type = 'story' then exists (select 1 from public.stories s where s.id = p_id and s.status = 'published' and s.age_label <> 'R18')
    when p_type = 'lyrics' then exists (select 1 from public.lyrics l where l.id = p_id and l.status = 'published')
    else false end;
$$;

create or replace function public.kfics_post_like_stats(p_type text, p_ids bigint[])
returns table(target_id bigint, like_count bigint, liked_by_me boolean)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select t.id, (select count(*) from public.kfics_post_likes l where l.target_type = p_type and l.target_id = t.id),
         exists (select 1 from public.kfics_post_likes l where l.target_type = p_type and l.target_id = t.id and l.user_id = auth.uid())
  from unnest(coalesce(p_ids[1:100], '{}'::bigint[])) as t(id)
  where public.kfics_post_is_public(p_type, t.id);
$$;

create or replace function public.kfics_set_post_like(p_type text, p_id bigint, p_liked boolean)
returns jsonb language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare uid uuid := auth.uid(); n bigint;
begin
  if uid is null then raise exception 'Sign in to like posts.' using errcode = '42501'; end if;
  if public.is_feature_banned('all') then raise exception 'Social features are blocked for this account.' using errcode = '42501'; end if;
  if p_type not in ('story', 'lyrics') or not public.kfics_post_is_public(p_type, p_id) then raise exception 'This post is not available.' using errcode = '22023'; end if;
  if coalesce(p_liked, false) then
    insert into public.kfics_post_likes(user_id, target_type, target_id) values (uid, p_type, p_id) on conflict do nothing;
  else
    delete from public.kfics_post_likes where user_id = uid and target_type = p_type and target_id = p_id;
  end if;
  select count(*) into n from public.kfics_post_likes where target_type = p_type and target_id = p_id;
  return jsonb_build_object('like_count', n, 'liked', coalesce(p_liked, false));
end; $$;

-- ---------- Song comments ----------
create table if not exists public.lyrics_comments (
  id bigint generated always as identity primary key,
  lyrics_id bigint not null references public.lyrics(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists lyrics_comments_lyrics_idx on public.lyrics_comments(lyrics_id, created_at);
alter table public.lyrics_comments enable row level security;
revoke all on public.lyrics_comments from anon, authenticated;

create or replace function public.kfics_list_lyrics_comments(p_lyrics_id bigint, p_limit integer default 50, p_offset integer default 0)
returns table(id bigint, lyrics_id bigint, author_id uuid, body text, created_at timestamptz, can_delete boolean, profile jsonb)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare uid uuid := auth.uid(); song_author uuid;
begin
  select l.author_id into song_author from public.lyrics l where l.id = p_lyrics_id and (l.status = 'published' or l.author_id = uid);
  if not found then raise exception 'Comments for this song are not available.' using errcode = '42501'; end if;
  return query
  select c.id, c.lyrics_id, c.author_id, c.body, c.created_at,
         (uid is not null and (c.author_id = uid or song_author = uid or public.is_admin())),
         public.kfics_profile_card(c.author_id)
  from public.lyrics_comments c where c.lyrics_id = p_lyrics_id
  order by c.created_at asc, c.id asc
  limit greatest(1, least(coalesce(p_limit, 50), 100)) offset greatest(0, coalesce(p_offset, 0));
end; $$;

create or replace function public.kfics_post_lyrics_comment(p_lyrics_id bigint, p_body text)
returns bigint language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare uid uuid := auth.uid(); new_id bigint;
begin
  if uid is null then raise exception 'Sign in to comment.' using errcode = '42501'; end if;
  if public.is_feature_banned('all') then raise exception 'Social features are blocked for this account.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then raise exception 'Comments must be between 1 and 2,000 characters.' using errcode = '22023'; end if;
  if not exists (select 1 from public.lyrics l where l.id = p_lyrics_id and l.status = 'published') then raise exception 'This song is not available.' using errcode = '22023'; end if;
  if (select count(*) from public.lyrics_comments c where c.author_id = uid and c.created_at > now() - interval '1 minute') >= 5 then
    raise exception 'You are commenting too fast. Wait a minute and try again.' using errcode = '22023';
  end if;
  insert into public.lyrics_comments(lyrics_id, author_id, body) values (p_lyrics_id, uid, btrim(p_body)) returning id into new_id;
  return new_id;
end; $$;

create or replace function public.kfics_delete_lyrics_comment(p_comment_id bigint)
returns boolean language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  delete from public.lyrics_comments c
  where c.id = p_comment_id
    and (c.author_id = uid or public.is_admin() or exists (select 1 from public.lyrics l where l.id = c.lyrics_id and l.author_id = uid));
  if not found then raise exception 'You cannot delete this comment.' using errcode = '42501'; end if;
  return true;
end; $$;

create or replace function public.kfics_lyrics_social_stats(p_ids bigint[])
returns table(lyrics_id bigint, like_count bigint, liked_by_me boolean, comment_count bigint)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select l.id,
         (select count(*) from public.kfics_post_likes k where k.target_type = 'lyrics' and k.target_id = l.id),
         exists (select 1 from public.kfics_post_likes k where k.target_type = 'lyrics' and k.target_id = l.id and k.user_id = auth.uid()),
         (select count(*) from public.lyrics_comments c where c.lyrics_id = l.id)
  from public.lyrics l
  where l.id = any(coalesce(p_ids[1:100], '{}'::bigint[])) and (l.status = 'published' or l.author_id = auth.uid());
$$;

-- ---------- Quiz and poll read counts ----------
create or replace function public.kfics_record_activity_view(p_story_id integer, p_reader_token text)
returns jsonb language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare uid uuid := auth.uid(); owner_id uuid; reader text; inserted integer := 0; n bigint;
begin
  select s.author_id into owner_id from public.stories s
  where s.id = p_story_id and s.status = 'published' and s.age_label <> 'R18' and s.content_type in ('quiz', 'poll');
  if not found then raise exception 'This activity is not available.' using errcode = '42501'; end if;
  if uid is null or uid <> owner_id then
    if uid is not null then reader := 'u:' || uid::text;
    else
      if p_reader_token is null or lower(p_reader_token) !~ '^[0-9a-f]{32}$' then raise exception 'A browser token is required.' using errcode = '22023'; end if;
      reader := 'a:' || md5(lower(p_reader_token));
    end if;
    insert into public.story_read_receipts(story_id, reader_key) values (p_story_id, reader) on conflict do nothing;
    get diagnostics inserted = row_count;
  end if;
  select count(*) into n from public.story_read_receipts r where r.story_id = p_story_id;
  return jsonb_build_object('recorded', inserted = 1, 'read_count', n);
end; $$;

-- ---------- Grants ----------
revoke all on function public.kfics_profile_card(uuid) from public, anon, authenticated;
revoke all on function public.kfics_post_is_public(text, bigint) from public, anon, authenticated;
revoke all on function public.kfics_follow_summary(uuid) from public;
revoke all on function public.kfics_set_follow(uuid, boolean) from public;
revoke all on function public.kfics_list_follows(uuid, text, integer, integer) from public;
revoke all on function public.kfics_search_people(text) from public;
revoke all on function public.kfics_suggested_people(integer) from public;
revoke all on function public.kfics_following_feed(integer, integer) from public;
revoke all on function public.kfics_post_like_stats(text, bigint[]) from public;
revoke all on function public.kfics_set_post_like(text, bigint, boolean) from public;
revoke all on function public.kfics_list_lyrics_comments(bigint, integer, integer) from public;
revoke all on function public.kfics_post_lyrics_comment(bigint, text) from public;
revoke all on function public.kfics_delete_lyrics_comment(bigint) from public;
revoke all on function public.kfics_lyrics_social_stats(bigint[]) from public;
revoke all on function public.kfics_record_activity_view(integer, text) from public;
grant execute on function public.kfics_follow_summary(uuid), public.kfics_list_follows(uuid, text, integer, integer),
  public.kfics_search_people(text), public.kfics_suggested_people(integer), public.kfics_post_like_stats(text, bigint[]),
  public.kfics_list_lyrics_comments(bigint, integer, integer), public.kfics_lyrics_social_stats(bigint[]),
  public.kfics_record_activity_view(integer, text) to anon, authenticated;
grant execute on function public.kfics_set_follow(uuid, boolean), public.kfics_following_feed(integer, integer),
  public.kfics_set_post_like(text, bigint, boolean), public.kfics_post_lyrics_comment(bigint, text),
  public.kfics_delete_lyrics_comment(bigint) to authenticated;
