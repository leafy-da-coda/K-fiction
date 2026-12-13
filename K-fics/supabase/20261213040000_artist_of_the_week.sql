-- Artist of the Week: one randomly chosen creator per week (weeks start Monday, NZ time).
-- Eligible: anyone with at least one published book, quiz, poll (not R18) or published lyrics.
-- People featured in the last 8 weeks are skipped while anyone else is eligible.

create table if not exists public.kfics_artist_spotlight (
  week_start date primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  picked_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.kfics_artist_spotlight enable row level security;

drop policy if exists kfics_artist_spotlight_public_read on public.kfics_artist_spotlight;
create policy kfics_artist_spotlight_public_read on public.kfics_artist_spotlight
  for select to anon, authenticated using (true);

revoke insert, update, delete on public.kfics_artist_spotlight from anon, authenticated;
grant select on public.kfics_artist_spotlight to anon, authenticated;

create or replace function public.kfics_spotlight_week()
returns date language sql stable set search_path to 'public', 'pg_temp' as $$
  select date_trunc('week', now() at time zone 'Pacific/Auckland')::date;
$$;

create or replace function public.kfics_spotlight_is_eligible(p_user uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from public.stories s where s.author_id = p_user and s.status = 'published' and s.age_label <> 'R18')
      or exists (select 1 from public.lyrics l where l.author_id = p_user and l.status = 'published');
$$;

create or replace function public.kfics_spotlight_pick(p_week date, p_exclude uuid)
returns uuid language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare picked uuid;
begin
  with eligible as (
    select s.author_id as uid from public.stories s where s.status = 'published' and s.age_label <> 'R18'
    union
    select l.author_id from public.lyrics l where l.status = 'published'
  )
  select e.uid into picked from eligible e
  join public.profiles p on p.id = e.uid
  where e.uid is distinct from p_exclude
    and not exists (select 1 from public.kfics_artist_spotlight a where a.user_id = e.uid and a.week_start >= p_week - 56 and a.week_start < p_week)
  order by random() limit 1;
  if picked is null then
    with eligible as (
      select s.author_id as uid from public.stories s where s.status = 'published' and s.age_label <> 'R18'
      union
      select l.author_id from public.lyrics l where l.status = 'published'
    )
    select e.uid into picked from eligible e join public.profiles p on p.id = e.uid
    where e.uid is distinct from p_exclude order by random() limit 1;
  end if;
  return picked;
end; $$;

create or replace function public.kfics_spotlight_payload(p_week date)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case when a.user_id is null then null else jsonb_build_object(
    'week_start', a.week_start,
    'artist', (select jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'bio', p.bio,
                 'avatar_path', p.avatar_path, 'avatar_emoji', p.avatar_emoji, 'avatar_design', p.avatar_design,
                 'avatar_animation', p.avatar_animation, 'name_color', p.name_color)
               from public.profiles p where p.id = a.user_id),
    'works', coalesce((select jsonb_agg(w order by w->>'updated_at' desc) from (
        select jsonb_build_object('kind', s.content_type, 'id', s.id, 'title', s.title, 'summary', s.summary, 'genre', s.genre,
                 'cover_style', s.cover_style, 'cover_font', s.cover_font, 'cover_image_path', s.cover_image_path,
                 'content_type', s.content_type, 'updated_at', s.updated_at) as w
        from public.stories s where s.author_id = a.user_id and s.status = 'published' and s.age_label <> 'R18'
        union all
        select jsonb_build_object('kind', 'lyrics', 'id', l.id, 'title', l.title, 'summary', left(l.lyrics, 140), 'genre', 'Lyrics',
                 'updated_at', l.updated_at)
        from public.lyrics l where l.author_id = a.user_id and l.status = 'published'
      ) works), '[]'::jsonb)
  ) end
  from (select p_week as wk) x left join public.kfics_artist_spotlight a on a.week_start = x.wk;
$$;

-- Public: returns this week's artist, choosing one automatically the first time it is asked for each week.
create or replace function public.kfics_get_artist_spotlight()
returns jsonb language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare wk date := public.kfics_spotlight_week(); current_uid uuid; picked uuid;
begin
  select user_id into current_uid from public.kfics_artist_spotlight where week_start = wk;
  if current_uid is not null and not public.kfics_spotlight_is_eligible(current_uid) then
    delete from public.kfics_artist_spotlight where week_start = wk and user_id = current_uid;
    current_uid := null;
  end if;
  if current_uid is null then
    picked := public.kfics_spotlight_pick(wk, null);
    if picked is null then return null; end if;
    insert into public.kfics_artist_spotlight(week_start, user_id) values (wk, picked) on conflict (week_start) do nothing;
  end if;
  return public.kfics_spotlight_payload(wk);
end; $$;

-- Admins: pick a different random artist for this week.
create or replace function public.kfics_reroll_artist_spotlight()
returns jsonb language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare wk date := public.kfics_spotlight_week(); current_uid uuid; picked uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can choose a new Artist of the Week.' using errcode = '42501'; end if;
  select user_id into current_uid from public.kfics_artist_spotlight where week_start = wk;
  picked := public.kfics_spotlight_pick(wk, current_uid);
  if picked is null then raise exception 'There is no other eligible artist yet.' using errcode = '22023'; end if;
  insert into public.kfics_artist_spotlight(week_start, user_id, picked_by) values (wk, picked, auth.uid())
    on conflict (week_start) do update set user_id = excluded.user_id, picked_by = excluded.picked_by, created_at = now();
  return public.kfics_spotlight_payload(wk);
end; $$;

revoke all on function public.kfics_spotlight_pick(date, uuid) from public, anon, authenticated;
revoke all on function public.kfics_spotlight_payload(date) from public, anon, authenticated;
revoke all on function public.kfics_spotlight_is_eligible(uuid) from public, anon, authenticated;
revoke all on function public.kfics_get_artist_spotlight() from public;
revoke all on function public.kfics_reroll_artist_spotlight() from public;
grant execute on function public.kfics_get_artist_spotlight() to anon, authenticated;
grant execute on function public.kfics_reroll_artist_spotlight() to authenticated;
