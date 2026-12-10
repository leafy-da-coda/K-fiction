-- Cloudflare Workers AI chapter generation. Additive and safe to reapply.
-- Generated chapters are saved as ordinary chapters in the author's draft story.

create table if not exists public.ai_chapter_generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  story_id integer not null references public.stories(id) on delete cascade,
  status text not null default 'reserved' check (status in ('reserved', 'generating', 'completed')),
  provider text,
  chapter_id integer references public.chapters(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  provider_started_at timestamptz
);

alter table public.ai_chapter_generations
  add column if not exists provider_started_at timestamptz;

create index if not exists ai_chapter_generations_user_created_idx
  on public.ai_chapter_generations(user_id, created_at desc);

alter table public.ai_chapter_generations enable row level security;
revoke all on public.ai_chapter_generations from anon, authenticated;
alter table public.ai_chapter_generations drop constraint if exists ai_chapter_generations_status_check;
alter table public.ai_chapter_generations add constraint ai_chapter_generations_status_check check (status in ('reserved', 'generating', 'completed'));

create or replace function public.reserve_ai_chapter_generation(p_story_id integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_today_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_used integer;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;
  if public.is_feature_banned('writing') then
    raise exception 'AI_WRITING_BANNED' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.stories s
    where s.id = p_story_id and s.author_id = v_user and s.status = 'draft'
  ) then
    raise exception 'AI_STORY_NOT_DRAFT' using errcode = '42501';
  end if;

  -- Serialize quota reservations per account to prevent parallel requests bypassing the limit.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 81427));
  select count(*)::integer into v_used
  from public.ai_chapter_generations g
  where g.user_id = v_user
    and g.created_at >= v_today_start
    and (g.status = 'completed'
      or (g.status = 'generating' and g.provider_started_at is not null)
      or (g.status = 'reserved' and g.created_at >= now() - interval '15 minutes'));
  if v_used >= 2 then
    raise exception 'AI_DAILY_LIMIT' using errcode = 'P0001';
  end if;

  insert into public.ai_chapter_generations(user_id, story_id)
  values (v_user, p_story_id)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'usedToday', v_used + 1, 'dailyLimit', 2);
end;
$$;

-- Called directly from the browser so the writing-ban RPC sees the visitor's real request IP/device context.
create or replace function public.get_ai_chapter_generation_context(p_generation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_generation public.ai_chapter_generations%rowtype;
  v_context jsonb;
  v_previous jsonb;
begin
  if v_user is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;
  if public.is_feature_banned('writing') then
    raise exception 'AI_WRITING_BANNED' using errcode = '42501';
  end if;
  select * into v_generation from public.ai_chapter_generations g
  where g.id = p_generation_id and g.user_id = v_user and g.status = 'reserved'
  for update;
  if not found then
    raise exception 'Generation reservation not found.' using errcode = '42501';
  end if;
  if v_generation.created_at < now() - interval '15 minutes' then
    raise exception 'AI_GENERATION_EXPIRED' using errcode = 'P0001';
  end if;
  update public.ai_chapter_generations set status = 'generating' where id = v_generation.id;
  select jsonb_build_object('title', left(s.title, 180), 'summary', left(s.summary, 3000), 'genre', left(s.genre, 48))
    into v_context
  from public.stories s
  where s.id = v_generation.story_id and s.author_id = v_user and s.status = 'draft';
  if v_context is null then
    raise exception 'AI_STORY_NOT_DRAFT' using errcode = '42501';
  end if;
  select jsonb_build_object('title', left(c.title, 180), 'content', right(coalesce(c.content, ''), 5000), 'chapter_order', c.chapter_order)
    into v_previous
  from public.chapters c
  where c.story_id = v_generation.story_id
  order by c.chapter_order desc
  limit 1;
  return v_context || jsonb_build_object('previous', v_previous);
end;
$$;

-- The Pages Function calls this once immediately before Workers AI. FOR UPDATE and the timestamp make claims one-use.
create or replace function public.validate_ai_chapter_generation(p_generation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_generation public.ai_chapter_generations%rowtype;
  v_today_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_started integer;
begin
  if v_user is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 81427));
  select count(*)::integer into v_started
  from public.ai_chapter_generations g
  where g.user_id = v_user
    and g.created_at >= v_today_start
    and (g.status = 'completed' or (g.status = 'generating' and g.provider_started_at is not null));
  if v_started >= 2 then
    raise exception 'AI_DAILY_LIMIT' using errcode = 'P0001';
  end if;
  select * into v_generation from public.ai_chapter_generations g
  where g.id = p_generation_id and g.user_id = v_user and g.status = 'generating'
  for update;
  if not found then
    raise exception 'Generation reservation not found.' using errcode = '42501';
  end if;
  if v_generation.created_at < now() - interval '15 minutes' then
    raise exception 'AI_GENERATION_EXPIRED' using errcode = 'P0001';
  end if;
  if v_generation.provider_started_at is not null then
    raise exception 'AI_GENERATION_ALREADY_USED' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from public.stories s
    where s.id = v_generation.story_id and s.author_id = v_user and s.status = 'draft'
  ) then
    raise exception 'AI_STORY_NOT_DRAFT' using errcode = '42501';
  end if;
  update public.ai_chapter_generations set provider_started_at = now()
  where id = v_generation.id and provider_started_at is null;
  return true;
end;
$$;

create or replace function public.finish_ai_chapter_generation(
  p_generation_id uuid,
  p_title text,
  p_content text,
  p_provider text default 'cloudflare-workers-ai'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_generation public.ai_chapter_generations%rowtype;
  v_order integer;
  v_chapter_id integer;
  v_title text := left(btrim(coalesce(p_title, '')), 180);
  v_content text := btrim(coalesce(p_content, ''));
begin
  if v_user is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;
  if public.is_feature_banned('writing') then
    raise exception 'AI_WRITING_BANNED' using errcode = '42501';
  end if;
  select * into v_generation from public.ai_chapter_generations g
  where g.id = p_generation_id and g.user_id = v_user and g.status = 'generating'
  for update;
  if not found then
    raise exception 'Generation reservation not found.' using errcode = '42501';
  end if;
  if v_generation.provider_started_at is null then
    raise exception 'AI generation has not started.' using errcode = '42501';
  end if;
  -- Serialize against concurrent publishing: an AI chapter can only land while the story is still a draft.
  perform 1 from public.stories s
  where s.id = v_generation.story_id and s.author_id = v_user and s.status = 'draft'
  for update;
  if not found then
    raise exception 'AI_STORY_NOT_DRAFT' using errcode = '42501';
  end if;
  if v_generation.created_at < now() - interval '15 minutes' then
    raise exception 'AI_GENERATION_EXPIRED' using errcode = 'P0001';
  end if;
  if v_title = '' or v_content = '' or char_length(v_content) > 45000 then
    raise exception 'Generated chapter content is invalid.' using errcode = '22023';
  end if;

  select coalesce(max(c.chapter_order), 0) + 1 into v_order
  from public.chapters c where c.story_id = v_generation.story_id;
  insert into public.chapters(story_id, title, content, chapter_order)
  values (v_generation.story_id, v_title, v_content, v_order)
  returning id into v_chapter_id;

  update public.ai_chapter_generations
  set status = 'completed', provider = left(coalesce(p_provider, 'cloudflare-workers-ai'), 80),
      chapter_id = v_chapter_id, completed_at = now()
  where id = v_generation.id;

  return jsonb_build_object('id', v_chapter_id, 'title', v_title, 'chapter_order', v_order);
end;
$$;

create or replace function public.release_ai_chapter_generation(p_generation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;
  -- Once context retrieval starts generation, it cannot be released or retried with the same quota reservation.
  delete from public.ai_chapter_generations g
  where g.id = p_generation_id and g.user_id = v_user and g.status = 'reserved';
end;
$$;

revoke all on function public.reserve_ai_chapter_generation(integer) from public, anon;
revoke all on function public.get_ai_chapter_generation_context(uuid) from public, anon;
revoke all on function public.validate_ai_chapter_generation(uuid) from public, anon;
revoke all on function public.finish_ai_chapter_generation(uuid, text, text, text) from public, anon;
revoke all on function public.release_ai_chapter_generation(uuid) from public, anon;
grant execute on function public.reserve_ai_chapter_generation(integer) to authenticated;
grant execute on function public.get_ai_chapter_generation_context(uuid) to authenticated;
grant execute on function public.validate_ai_chapter_generation(uuid) to authenticated;
grant execute on function public.finish_ai_chapter_generation(uuid, text, text, text) to authenticated;
grant execute on function public.release_ai_chapter_generation(uuid) to authenticated;
