-- K-fics story collaboration. Apply after social_features.sql, chat.sql, and book_quizzes.sql.
-- Only an author can invite/revoke a collaborator; only an accepted friend can be invited.
-- Collaborators can edit story metadata, chapters, and the attached quiz, but cannot
-- transfer ownership, delete the book, or publish it. Any collaborator content edit
-- automatically returns the story to draft.

-- R18 is a separate audience label; the client gates it behind an explicit confirmation.
alter table public.stories drop constraint if exists stories_age_label_check;
alter table public.stories add constraint stories_age_label_check
  check (age_label in ('G', 'PG', 'T', 'Mature', 'R18'));

create table if not exists public.kfics_story_collaborators (
  story_id integer not null references public.stories(id) on delete cascade,
  collaborator_id uuid not null references public.profiles(id) on delete cascade,
  granted_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, collaborator_id),
  constraint kfics_story_collaborators_not_owner check (collaborator_id <> granted_by)
);
create index if not exists kfics_story_collaborators_user_idx on public.kfics_story_collaborators(collaborator_id, created_at desc);
alter table public.kfics_story_collaborators enable row level security;
revoke all on public.kfics_story_collaborators from public, anon, authenticated;

create or replace function public.kfics_is_story_collaborator(p_story_id integer, p_user_id uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select p_user_id is not null and p_user_id = (select auth.uid()) and exists (
    select 1 from public.kfics_story_collaborators c
    join public.kfics_friendships f on f.status = 'accepted'
      and ((f.requester_id = c.granted_by and f.addressee_id = c.collaborator_id)
        or (f.addressee_id = c.granted_by and f.requester_id = c.collaborator_id))
    where c.story_id = p_story_id and c.collaborator_id = p_user_id
  );
$$;
revoke all on function public.kfics_is_story_collaborator(integer, uuid) from public, anon;
grant execute on function public.kfics_is_story_collaborator(integer, uuid) to authenticated;

create or replace function public.social_set_story_collaborator(p_story_id integer, p_friend_id uuid, p_collaborate boolean)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode = '42501'; end if;
  if not exists (select 1 from public.stories where id = p_story_id and author_id = uid) then
    raise exception 'Only the book owner can manage collaborators.' using errcode = '42501';
  end if;
  if p_collaborate then
    if p_friend_id is null or p_friend_id = uid or not exists (
      select 1 from public.kfics_friendships f where f.status = 'accepted'
        and ((f.requester_id = uid and f.addressee_id = p_friend_id) or (f.addressee_id = uid and f.requester_id = p_friend_id))
    ) then raise exception 'Collaborators must be accepted friends.' using errcode = '42501'; end if;
    insert into public.kfics_story_collaborators(story_id, collaborator_id, granted_by)
      values (p_story_id, p_friend_id, uid)
      on conflict (story_id, collaborator_id) do update set granted_by = excluded.granted_by;
  else
    delete from public.kfics_story_collaborators where story_id = p_story_id and collaborator_id = p_friend_id and granted_by = uid;
  end if;
  return true;
end;
$$;

create or replace function public.social_list_story_collaborators(p_story_id integer)
returns table(user_id uuid, username text, display_name text, avatar_path text, avatar_emoji text, avatar_design jsonb, avatar_animation jsonb)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if not exists (select 1 from public.stories s where s.id = p_story_id and s.author_id = uid) then
    raise exception 'Only the book owner can view and manage its collaborators.' using errcode = '42501';
  end if;
  return query select p.id, p.username, p.display_name, p.avatar_path, p.avatar_emoji, p.avatar_design, p.avatar_animation
    from public.kfics_story_collaborators c join public.profiles p on p.id = c.collaborator_id
    where c.story_id = p_story_id order by p.username;
end;
$$;

create or replace function public.social_list_collaborative_stories()
returns table(id integer, author_id uuid, title text, summary text, genre text, status text, age_label text, cover_style text, cover_font text, cover_image_path text, updated_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  return query select s.id, s.author_id, s.title::text, s.summary, s.genre::text, s.status, s.age_label, s.cover_style::text, s.cover_font::text, s.cover_image_path, s.updated_at
    from public.stories s join public.kfics_story_collaborators c on c.story_id = s.id
    where c.collaborator_id = uid and public.kfics_is_story_collaborator(s.id, uid)
    order by s.updated_at desc;
end;
$$;

revoke all on function public.social_set_story_collaborator(integer, uuid, boolean), public.social_list_story_collaborators(integer), public.social_list_collaborative_stories() from public, anon;
grant execute on function public.social_set_story_collaborator(integer, uuid, boolean), public.social_list_story_collaborators(integer), public.social_list_collaborative_stories() to authenticated;

-- Additive policies: preserve the original author's existing rights and writing-ban restrictions.
drop policy if exists kfics_collaborators_read_stories on public.stories;
create policy kfics_collaborators_read_stories on public.stories for select to authenticated
  using (public.kfics_is_story_collaborator(id, (select auth.uid())));
drop policy if exists kfics_collaborators_update_stories on public.stories;
create policy kfics_collaborators_update_stories on public.stories for update to authenticated
  using (public.kfics_is_story_collaborator(id, (select auth.uid())))
  with check (public.kfics_is_story_collaborator(id, (select auth.uid())));
drop policy if exists kfics_collaborators_read_chapters on public.chapters;
create policy kfics_collaborators_read_chapters on public.chapters for select to authenticated
  using (public.kfics_is_story_collaborator(story_id, (select auth.uid())));
drop policy if exists kfics_collaborators_insert_chapters on public.chapters;
create policy kfics_collaborators_insert_chapters on public.chapters for insert to authenticated
  with check (public.kfics_is_story_collaborator(story_id, (select auth.uid())));
drop policy if exists kfics_collaborators_update_chapters on public.chapters;
create policy kfics_collaborators_update_chapters on public.chapters for update to authenticated
  using (public.kfics_is_story_collaborator(story_id, (select auth.uid())))
  with check (public.kfics_is_story_collaborator(story_id, (select auth.uid())));

-- A collaborator can never change the story's author or publish it.
create or replace function public.kfics_guard_story_collaborator_edit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if new.author_id is distinct from old.author_id then
    raise exception 'Story ownership cannot be changed.' using errcode = '42501';
  end if;
  if uid is distinct from old.author_id then
    if coalesce(auth.role(), '') = 'service_role' or (uid is not null and public.is_admin()) then
      return new;
    end if;
    if not public.kfics_is_story_collaborator(old.id, uid) then
      raise exception 'You are not an active collaborator on this story.' using errcode = '42501';
    end if;
    new.status := 'draft';
  end if;
  return new;
end;
$$;
revoke all on function public.kfics_guard_story_collaborator_edit() from public, anon, authenticated;
drop trigger if exists kfics_guard_story_collaborator_edit on public.stories;
create trigger kfics_guard_story_collaborator_edit before update on public.stories
  for each row execute function public.kfics_guard_story_collaborator_edit();

create or replace function public.kfics_guard_collaborator_chapter_edit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); owner_id uuid; target_story integer;
begin
  if tg_op = 'UPDATE' and new.story_id is distinct from old.story_id then
    raise exception 'A chapter cannot be moved to a different story.' using errcode = '42501';
  end if;
  target_story := case when tg_op = 'DELETE' then old.story_id else new.story_id end;
  select author_id into owner_id from public.stories where id = target_story;
  if uid is distinct from owner_id then
    if not public.kfics_is_story_collaborator(target_story, uid) then
      raise exception 'You are not an active collaborator on this story.' using errcode = '42501';
    end if;
    update public.stories set status = 'draft' where id = target_story and status = 'published';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function public.kfics_guard_collaborator_chapter_edit() from public, anon, authenticated;
drop trigger if exists kfics_guard_collaborator_chapter_edit on public.chapters;
create trigger kfics_guard_collaborator_chapter_edit before insert or update or delete on public.chapters
  for each row execute function public.kfics_guard_collaborator_chapter_edit();

-- Collaborators may manage the attached quiz, but quiz edits also unpublish a live book.
create or replace function public.author_get_book_quiz(p_story_id integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_quiz public.book_quizzes%rowtype; v_questions jsonb; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to manage your quiz.' using errcode = '42501'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode = '42501'; end if;
  if not exists (select 1 from public.stories s where s.id = p_story_id and (s.author_id = uid or public.kfics_is_story_collaborator(s.id, uid))) then
    raise exception 'Only the book owner and invited collaborators can manage this quiz.' using errcode = '42501';
  end if;
  select * into v_quiz from public.book_quizzes where story_id = p_story_id;
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'position', q.position, 'prompt', q.prompt, 'options', q.options, 'correct_option', q.correct_option) order by q.position), '[]'::jsonb)
    into v_questions from public.book_quiz_questions q where q.quiz_id = v_quiz.id;
  return jsonb_build_object('id', v_quiz.id, 'story_id', v_quiz.story_id, 'title', v_quiz.title, 'questions', v_questions);
end;
$$;

create or replace function public.author_save_book_quiz(p_story_id integer, p_title text, p_questions jsonb)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare v_quiz_id bigint; v_item jsonb; v_position integer := 0; v_count integer; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to manage your quiz.' using errcode = '42501'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode = '42501'; end if;
  if not exists (select 1 from public.stories s where s.id = p_story_id and (s.author_id = uid or public.kfics_is_story_collaborator(s.id, uid))) then
    raise exception 'Only the book owner and invited collaborators can manage this quiz.' using errcode = '42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120 then raise exception 'Quiz title must be 1–120 characters.' using errcode = '22023'; end if;
  if p_questions is null or jsonb_typeof(p_questions) is distinct from 'array' or jsonb_array_length(p_questions) not between 1 and 30 then raise exception 'A quiz needs 1–30 questions.' using errcode = '22023'; end if;
  if exists (select 1 from public.stories where id = p_story_id and author_id <> uid and status = 'published') then
    update public.stories set status = 'draft' where id = p_story_id;
  end if;
  insert into public.book_quizzes(story_id, title) values (p_story_id, btrim(p_title))
    on conflict (story_id) do update set title = excluded.title, updated_at = now() returning id into v_quiz_id;
  delete from public.book_quiz_questions where quiz_id = v_quiz_id;
  for v_item in select value from jsonb_array_elements(p_questions) loop
    v_position := v_position + 1;
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item->'options') <> 'array' then raise exception 'Each question must include text and answer options.' using errcode = '22023'; end if;
    if char_length(btrim(coalesce(v_item->>'prompt', ''))) not between 1 and 500 then raise exception 'Question text must be 1–500 characters.' using errcode = '22023'; end if;
    if jsonb_array_length(v_item->'options') not between 2 and 6 then raise exception 'Each question needs 2–6 answer options.' using errcode = '22023'; end if;
    if coalesce((v_item->>'correct_option') !~ '^[1-6]$', true) then raise exception 'Choose a valid correct answer.' using errcode = '22023'; end if;
    select count(*) into v_count from jsonb_array_elements(v_item->'options') as x(opt)
      where jsonb_typeof(opt) <> 'string' or char_length(btrim(opt #>> '{}')) not between 1 and 200;
    if v_count > 0 or (v_item->>'correct_option')::integer > jsonb_array_length(v_item->'options') then raise exception 'Answer options or correct answer are invalid.' using errcode = '22023'; end if;
    insert into public.book_quiz_questions(quiz_id, position, prompt, options, correct_option)
      values (v_quiz_id, v_position, btrim(v_item->>'prompt'), v_item->'options', (v_item->>'correct_option')::integer);
  end loop;
  return v_quiz_id;
end;
$$;
revoke all on function public.author_get_book_quiz(integer), public.author_save_book_quiz(integer, text, jsonb) from public, anon;
grant execute on function public.author_get_book_quiz(integer), public.author_save_book_quiz(integer, text, jsonb) to authenticated;

-- Include profile IDs in admin chat reports so the UI can show the right avatars.
drop function if exists public.admin_list_chat_reports();
create function public.admin_list_chat_reports()
returns table (report_id bigint, message_id bigint, reporter_id uuid, author_id uuid, reporter_name text, author_name text, reason text, message_content text, reported_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query select r.id, r.message_id, r.reporter_id, r.reported_user_id,
      coalesce(reporter.display_name, 'Deleted account'), coalesce(author.display_name, 'Deleted account'),
      r.reason, r.message_content, r.created_at
    from public.chat_reports r
    left join public.profiles reporter on reporter.id = r.reporter_id
    left join public.profiles author on author.id = r.reported_user_id
    where r.resolved_at is null order by r.created_at asc limit 100;
end;
$$;
revoke all on function public.admin_list_chat_reports() from public, anon;
grant execute on function public.admin_list_chat_reports() to authenticated;
