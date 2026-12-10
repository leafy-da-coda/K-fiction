-- Book-linked quizzes for K-fics. Run after supabase/schema.sql.
-- All author writes and reader scoring go through SECURITY DEFINER RPCs.
-- Raw quiz tables have no API grants or policies, so answer keys cannot be selected.

create table if not exists public.book_quizzes (
  id bigint generated always as identity primary key,
  story_id integer not null unique references public.stories(id) on delete cascade,
  title text not null default 'Book quiz' check (char_length(btrim(title)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.book_quiz_questions (
  id bigint generated always as identity primary key,
  quiz_id bigint not null references public.book_quizzes(id) on delete cascade,
  position integer not null check (position between 1 and 30),
  prompt text not null check (char_length(btrim(prompt)) between 1 and 500),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6),
  correct_option integer not null check (correct_option between 1 and 6),
  unique (quiz_id, position),
  check (correct_option <= jsonb_array_length(options))
);

create table if not exists public.book_quiz_attempts (
  id bigint generated always as identity primary key,
  quiz_id bigint not null references public.book_quizzes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  score integer not null check (score >= 0),
  question_count integer not null check (question_count between 1 and 30 and score <= question_count),
  submitted_at timestamptz not null default now()
);
create index if not exists book_quiz_attempts_user_idx on public.book_quiz_attempts(user_id, submitted_at desc);

alter table public.book_quizzes enable row level security;
alter table public.book_quiz_questions enable row level security;
alter table public.book_quiz_attempts enable row level security;
revoke all on table public.book_quizzes, public.book_quiz_questions, public.book_quiz_attempts from public, anon, authenticated;

-- This trigger also enforces per-quiz question and option limits for future trusted writes.
create or replace function public.validate_book_quiz_question()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare v_count integer;
begin
  if jsonb_typeof(new.options) <> 'array' or jsonb_array_length(new.options) not between 2 and 6 then
    raise exception 'Each question needs 2–6 answer options.' using errcode = '22023';
  end if;
  if new.correct_option < 1 or new.correct_option > jsonb_array_length(new.options) then
    raise exception 'Choose a valid correct answer.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(new.options) as x(opt) where jsonb_typeof(opt) <> 'string' or char_length(btrim(opt #>> '{}')) not between 1 and 200) then
    raise exception 'Answer options must contain 1–200 characters.' using errcode = '22023';
  end if;
  select count(*) into v_count from public.book_quiz_questions where quiz_id = new.quiz_id and id is distinct from new.id;
  if v_count >= 30 then raise exception 'A quiz can contain at most 30 questions.' using errcode = '22023'; end if;
  return new;
end;
$$;
revoke all on function public.validate_book_quiz_question() from public, anon, authenticated;
drop trigger if exists book_quiz_question_validate on public.book_quiz_questions;
create trigger book_quiz_question_validate before insert or update on public.book_quiz_questions for each row execute function public.validate_book_quiz_question();

create or replace function public.author_get_book_quiz(p_story_id integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_quiz public.book_quizzes%rowtype; v_questions jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to manage your quiz.' using errcode = '42501'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode = '42501'; end if;
  if not exists (select 1 from public.stories where id = p_story_id and author_id = auth.uid()) then
    raise exception 'Only the book author can manage its quiz.' using errcode = '42501';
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
declare v_quiz_id bigint; v_item jsonb; v_position integer := 0; v_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in to manage your quiz.' using errcode = '42501'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode = '42501'; end if;
  if not exists (select 1 from public.stories where id = p_story_id and author_id = auth.uid()) then
    raise exception 'Only the book author can manage its quiz.' using errcode = '42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120 then raise exception 'Quiz title must be 1–120 characters.' using errcode = '22023'; end if;
  if p_questions is null or jsonb_typeof(p_questions) is distinct from 'array' or jsonb_array_length(p_questions) not between 1 and 30 then raise exception 'A quiz needs 1–30 questions.' using errcode = '22023'; end if;
  insert into public.book_quizzes(story_id, title) values (p_story_id, btrim(p_title))
    on conflict (story_id) do update set title = excluded.title, updated_at = now() returning id into v_quiz_id;
  delete from public.book_quiz_questions where quiz_id = v_quiz_id;
  for v_item in select value from jsonb_array_elements(p_questions) loop
    v_position := v_position + 1;
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item->'options') <> 'array' then raise exception 'Each question must include text and answer options.' using errcode = '22023'; end if;
    if char_length(btrim(coalesce(v_item->>'prompt', ''))) not between 1 and 500 then raise exception 'Question text must be 1–500 characters.' using errcode = '22023'; end if;
    if jsonb_array_length(v_item->'options') not between 2 and 6 then raise exception 'Each question needs 2–6 answer options.' using errcode = '22023'; end if;
    if (v_item->>'correct_option') !~ '^[1-6]$' then raise exception 'Choose a valid correct answer.' using errcode = '22023'; end if;
    select count(*) into v_count from jsonb_array_elements(v_item->'options') as x(opt)
      where jsonb_typeof(opt) <> 'string' or char_length(btrim(opt #>> '{}')) not between 1 and 200;
    if v_count > 0 or (v_item->>'correct_option')::integer > jsonb_array_length(v_item->'options') then raise exception 'Answer options or correct answer are invalid.' using errcode = '22023'; end if;
    insert into public.book_quiz_questions(quiz_id, position, prompt, options, correct_option)
      values (v_quiz_id, v_position, btrim(v_item->>'prompt'), v_item->'options', (v_item->>'correct_option')::integer);
  end loop;
  return v_quiz_id;
end;
$$;

create or replace function public.public_book_quiz(p_story_id integer)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_quiz public.book_quizzes%rowtype; v_questions jsonb;
begin
  if not exists (select 1 from public.stories where id = p_story_id and status = 'published') then return null; end if;
  select * into v_quiz from public.book_quizzes where story_id = p_story_id;
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'position', q.position, 'prompt', q.prompt, 'options', q.options) order by q.position), '[]'::jsonb)
    into v_questions from public.book_quiz_questions q where q.quiz_id = v_quiz.id;
  return jsonb_build_object('id', v_quiz.id, 'story_id', v_quiz.story_id, 'title', v_quiz.title, 'questions', v_questions);
end;
$$;

create or replace function public.submit_book_quiz(p_quiz_id bigint, p_answers jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid := auth.uid(); v_story_id integer; v_total integer; v_score integer := 0; v_answer integer; v_row record;
begin
  if v_user is null then raise exception 'Sign in to submit your quiz.' using errcode = '42501'; end if;
  if jsonb_typeof(p_answers) <> 'array' then raise exception 'Submit one answer for each question.' using errcode = '22023'; end if;
  select bq.story_id into v_story_id from public.book_quizzes bq where bq.id = p_quiz_id;
  if not found or not exists (select 1 from public.stories where id = v_story_id and status = 'published') then raise exception 'This quiz is not available.' using errcode = '22023'; end if;
  select count(*) into v_total from public.book_quiz_questions where quiz_id = p_quiz_id;
  if v_total < 1 or v_total > 30 or jsonb_array_length(p_answers) <> v_total then raise exception 'Submit one answer for each question.' using errcode = '22023'; end if;
  for v_row in select position, options, correct_option from public.book_quiz_questions where quiz_id = p_quiz_id order by position loop
    if jsonb_typeof(p_answers->(v_row.position - 1)) is distinct from 'number' or coalesce((p_answers->>(v_row.position - 1)) !~ '^[1-6]$', true) then raise exception 'Choose an answer for every question.' using errcode = '22023'; end if;
    v_answer := (p_answers->>(v_row.position - 1))::integer;
    if v_answer > jsonb_array_length(v_row.options) then raise exception 'One of those answers is invalid.' using errcode = '22023'; end if;
    if v_answer = v_row.correct_option then v_score := v_score + 1; end if;
  end loop;
  insert into public.book_quiz_attempts(quiz_id, user_id, score, question_count) values (p_quiz_id, v_user, v_score, v_total);
  return jsonb_build_object('score', v_score, 'question_count', v_total, 'percent', round(100.0 * v_score / v_total));
end;
$$;

revoke all on function public.author_get_book_quiz(integer) from public, anon;
revoke all on function public.author_save_book_quiz(integer, text, jsonb) from public, anon;
revoke all on function public.public_book_quiz(integer) from public;
revoke all on function public.submit_book_quiz(bigint, jsonb) from public, anon;
grant execute on function public.author_get_book_quiz(integer) to authenticated;
grant execute on function public.author_save_book_quiz(integer, text, jsonb) to authenticated;
grant execute on function public.public_book_quiz(integer) to anon, authenticated;
grant execute on function public.submit_book_quiz(bigint, jsonb) to authenticated;
