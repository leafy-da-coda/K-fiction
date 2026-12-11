-- K-fics: atomic book drafts, standalone quizzes/polls, and retirement of the R18 feature.
-- Existing R18 records are preserved, but are no longer publicly readable or shareable.

alter table public.stories add column if not exists content_type text not null default 'book';
alter table public.stories drop constraint if exists stories_content_type_check;
alter table public.stories add constraint stories_content_type_check check (content_type in ('book','quiz','poll'));

-- Keep legacy R18 records intact. No new stories can be created or relabeled R18.
create or replace function public.kfics_block_new_r18_label()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if (tg_op = 'INSERT' and new.age_label = 'R18') or (tg_op = 'UPDATE' and old.age_label = 'R18' and new.age_label is distinct from 'R18') then
    raise exception 'R18 is no longer available; legacy R18 records cannot be republished or relabeled.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.kfics_block_new_r18_label() from public, anon, authenticated;
drop trigger if exists kfics_block_new_r18_label on public.stories;
create trigger kfics_block_new_r18_label before insert or update of age_label on public.stories
for each row execute function public.kfics_block_new_r18_label();

-- Save the story row and chapter in one transaction. A rejected chapter write rolls back metadata too.
create or replace function public.kfics_save_book_draft(
  p_story_id integer, p_chapter_id integer, p_title text, p_summary text, p_genre text,
  p_age_label text, p_cover_style text, p_cover_font text, p_cover_image_path text,
  p_chapter_title text, p_chapter_content text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); sid integer := p_story_id; owner_id uuid; chapter_order_value integer; cid integer;
begin
  if uid is null then raise exception 'Sign in before saving.' using errcode = '42501'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_title,''))) not between 1 and 160 or char_length(btrim(coalesce(p_summary,''))) not between 1 and 3000 then raise exception 'Add a title and summary before saving.' using errcode = '22023'; end if;
  if p_age_label is null or p_age_label not in ('G','PG','T','Mature') then raise exception 'Choose an available age label.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_chapter_content,''))) < 1 then raise exception 'Add chapter text before saving.' using errcode = '22023'; end if;
  if sid is null then
    insert into public.stories(author_id,title,summary,genre,age_label,status,cover_style,cover_font,cover_image_path,content_type)
    values(uid,btrim(p_title),btrim(p_summary),coalesce(nullif(btrim(p_genre),''),'Other'),p_age_label,'draft',coalesce(p_cover_style,'coral'),coalesce(p_cover_font,'serif'),p_cover_image_path,'book') returning id into sid;
  else
    select author_id into owner_id from public.stories where id=sid for update;
    if not found then raise exception 'This draft could not be found.' using errcode = '22023'; end if;
    if owner_id is distinct from uid and not public.kfics_is_story_collaborator(sid,uid) then raise exception 'You cannot edit this book.' using errcode = '42501'; end if;
    if owner_id is distinct from uid and exists(select 1 from public.stories where id=sid and age_label='R18') then raise exception 'Legacy R18 books are owner-only.' using errcode='42501'; end if;
    if not exists (select 1 from public.stories where id=sid and content_type='book') then raise exception 'This is not a book draft.' using errcode = '22023'; end if;
    update public.stories set title=btrim(p_title),summary=btrim(p_summary),genre=coalesce(nullif(btrim(p_genre),''),'Other'),
      age_label=p_age_label,cover_style=coalesce(p_cover_style,'coral'),cover_font=coalesce(p_cover_font,'serif'),cover_image_path=p_cover_image_path,status='draft'
      where id=sid;
  end if;
  if p_chapter_id is null then
    select coalesce(max(chapter_order),0)+1 into chapter_order_value from public.chapters where story_id=sid;
    insert into public.chapters(story_id,title,content,chapter_order)
      values(sid,coalesce(nullif(btrim(p_chapter_title),''),'Chapter '||chapter_order_value),p_chapter_content,chapter_order_value) returning id into cid;
  else
    update public.chapters set title=coalesce(nullif(btrim(p_chapter_title),''),'Chapter '||coalesce((select chapter_order from public.chapters where id=p_chapter_id and story_id=sid),1)),content=p_chapter_content
      where id=p_chapter_id and story_id=sid returning id,chapter_order into cid,chapter_order_value;
    if cid is null then raise exception 'This chapter no longer exists. Your text is still in the editor.' using errcode = '22023'; end if;
  end if;
  return jsonb_build_object('story_id',sid,'chapter_id',cid,'chapter_order',chapter_order_value);
end;
$$;
revoke all on function public.kfics_save_book_draft(integer,integer,text,text,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.kfics_save_book_draft(integer,integer,text,text,text,text,text,text,text,text,text) to authenticated;

-- Standalone poll data is private except through the narrowly scoped public/vote RPCs.
create table if not exists public.kfics_polls (
  story_id integer primary key references public.stories(id) on delete cascade,
  question text not null check (char_length(btrim(question)) between 1 and 500),
  options jsonb not null check (jsonb_typeof(options)='array' and jsonb_array_length(options) between 2 and 8),
  updated_at timestamptz not null default now()
);
create table if not exists public.kfics_poll_votes (
  story_id integer not null references public.kfics_polls(story_id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  option_index integer not null check (option_index between 1 and 8),
  updated_at timestamptz not null default now(),
  primary key(story_id,user_id)
);
alter table public.kfics_polls enable row level security;
alter table public.kfics_poll_votes enable row level security;
revoke all on public.kfics_polls, public.kfics_poll_votes from public,anon,authenticated;
grant select,insert,update,delete on public.kfics_polls, public.kfics_poll_votes to authenticated;

create or replace function public.kfics_author_get_poll(p_story_id integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); result jsonb;
begin
  if uid is null then raise exception 'Sign in before editing a poll.' using errcode='42501'; end if;
  select jsonb_build_object('story_id',p.story_id,'question',p.question,'options',p.options) into result
    from public.kfics_polls p join public.stories s on s.id=p.story_id
    where p.story_id=p_story_id and s.content_type='poll' and s.author_id=uid;
  if result is null and exists(select 1 from public.stories where id=p_story_id and (author_id=uid or public.kfics_is_story_collaborator(id,uid))) then return null; end if;
  if result is null then raise exception 'You cannot edit this poll.' using errcode='42501'; end if;
  return result;
end;
$$;

create or replace function public.kfics_save_poll(p_story_id integer,p_title text,p_summary text,p_question text,p_options jsonb)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid:=auth.uid(); sid integer:=p_story_id; owner_id uuid; invalid_count integer; clean_options jsonb;
begin
  if uid is null then raise exception 'Sign in before saving a poll.' using errcode='42501'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode='42501'; end if;
  if char_length(btrim(coalesce(p_title,''))) not between 1 and 160 or char_length(btrim(coalesce(p_summary,''))) not between 1 and 3000 then raise exception 'Add a title and summary.' using errcode='22023'; end if;
  if char_length(btrim(coalesce(p_question,''))) not between 1 and 500 then raise exception 'Add a poll question.' using errcode='22023'; end if;
  if jsonb_typeof(p_options) is distinct from 'array' then raise exception 'A poll needs 2–8 choices.' using errcode='22023'; end if;
  if jsonb_array_length(p_options) not between 2 and 8 then raise exception 'A poll needs 2–8 choices.' using errcode='22023'; end if;
  select count(*) into invalid_count from jsonb_array_elements(p_options) x(opt) where jsonb_typeof(opt)<>'string' or char_length(btrim(opt #>> '{}')) not between 1 and 120;
  if invalid_count>0 then raise exception 'Each poll choice must contain 1–120 characters.' using errcode='22023'; end if;
  select jsonb_agg(to_jsonb(btrim(opt #>> '{}')) order by ordinality) into clean_options from jsonb_array_elements(p_options) with ordinality t(opt,ordinality);
  select count(*)-count(distinct lower(value #>> '{}')) into invalid_count from jsonb_array_elements(clean_options);
  if invalid_count>0 then raise exception 'Poll choices must be unique.' using errcode='22023'; end if;
  if sid is null then
    insert into public.stories(author_id,title,summary,genre,age_label,status,content_type) values(uid,btrim(p_title),btrim(p_summary),'Poll','G','draft','poll') returning id into sid;
  else
    select author_id into owner_id from public.stories where id=sid and content_type='poll' for update;
    if not found then raise exception 'This poll draft could not be found.' using errcode='22023'; end if;
    if owner_id is distinct from uid then raise exception 'Only the poll owner can edit it.' using errcode='42501'; end if;
    if exists(select 1 from public.kfics_poll_votes where story_id=sid and option_index>jsonb_array_length(clean_options)) then raise exception 'Choices with votes cannot be removed.' using errcode='22023'; end if;
    update public.stories set title=btrim(p_title),summary=btrim(p_summary),status='draft' where id=sid;
  end if;
  insert into public.kfics_polls(story_id,question,options) values(sid,btrim(p_question),clean_options)
    on conflict(story_id) do update set question=excluded.question,options=excluded.options,updated_at=now();
  return sid;
end;
$$;

create or replace function public.kfics_public_poll(p_story_id integer)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_poll public.kfics_polls%rowtype; v_options jsonb; v_my integer; uid uuid:=auth.uid();
begin
  if not exists(select 1 from public.stories where id=p_story_id and status='published' and content_type='poll' and age_label<>'R18') then return null; end if;
  select * into v_poll from public.kfics_polls where story_id=p_story_id;
  if not found then return null; end if;
  select option_index into v_my from public.kfics_poll_votes where story_id=p_story_id and user_id=uid;
  select jsonb_agg(jsonb_build_object('text',o.value #>> '{}','votes',coalesce(v.n,0)) order by o.ordinality) into v_options
    from jsonb_array_elements(v_poll.options) with ordinality o(value,ordinality)
    left join lateral (select count(*)::integer n from public.kfics_poll_votes pv where pv.story_id=p_story_id and pv.option_index=o.ordinality) v on true;
  return jsonb_build_object('story_id',p_story_id,'question',v_poll.question,'options',coalesce(v_options,'[]'::jsonb),'my_vote',v_my);
end;
$$;

create or replace function public.kfics_vote_poll(p_story_id integer,p_option_index integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_poll public.kfics_polls%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to vote.' using errcode='42501'; end if;
  select p.* into v_poll from public.kfics_polls p join public.stories s on s.id=p.story_id
    where p.story_id=p_story_id and s.status='published' and s.content_type='poll' and s.age_label<>'R18' for update of p;
  if not found or p_option_index<1 or p_option_index>jsonb_array_length(v_poll.options) then raise exception 'This poll is not available.' using errcode='22023'; end if;
  insert into public.kfics_poll_votes(story_id,user_id,option_index) values(p_story_id,auth.uid(),p_option_index)
    on conflict(story_id,user_id) do update set option_index=excluded.option_index,updated_at=now();
  return public.kfics_public_poll(p_story_id);
end;
$$;
revoke all on function public.kfics_author_get_poll(integer),public.kfics_save_poll(integer,text,text,text,jsonb),public.kfics_public_poll(integer),public.kfics_vote_poll(integer,integer) from public,anon;
grant execute on function public.kfics_author_get_poll(integer) to authenticated;
grant execute on function public.kfics_save_poll(integer,text,text,text,jsonb) to authenticated;
grant execute on function public.kfics_public_poll(integer) to anon,authenticated;
grant execute on function public.kfics_vote_poll(integer,integer) to authenticated;

-- Books still require a chapter; standalone quizzes/polls validate their own persisted content before publication.
create or replace function public.validate_story_publication()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if new.status='published' then
    if length(trim(new.title))=0 or length(trim(new.summary))=0 then raise exception 'Add a title and description before publishing.'; end if;
    if new.age_label='R18' then raise exception 'R18-marked content cannot be published.' using errcode='22023'; end if;
    if new.content_type='book' and not exists(select 1 from public.chapters c where c.story_id=new.id) then raise exception 'Add at least one chapter before publishing.'; end if;
    if new.content_type='quiz' and not exists(select 1 from public.book_quizzes q join public.book_quiz_questions x on x.quiz_id=q.id where q.story_id=new.id) then raise exception 'Save at least one quiz question before publishing.'; end if;
    if new.content_type='poll' and not exists(select 1 from public.kfics_polls p where p.story_id=new.id) then raise exception 'Save the poll question and choices before publishing.'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists stories_validate_publication on public.stories;
create trigger stories_validate_publication before insert or update of status,title,summary,content_type on public.stories
for each row execute function public.validate_story_publication();

-- Restrict every permissive public/shared read path for legacy R18 stories. Owner-only author policies remain intact.
drop policy if exists "Published stories or own stories are readable" on public.stories;
create policy "Published stories or own stories are readable" on public.stories for select to anon,authenticated
using ((status='published' and age_label<>'R18') or author_id=(select auth.uid()));
drop policy if exists "Admins read all stories" on public.stories;
create policy "Admins read all stories" on public.stories for select to authenticated using (public.is_admin() and age_label<>'R18');
drop policy if exists kfics_collaborators_read_stories on public.stories;
create policy kfics_collaborators_read_stories on public.stories for select to authenticated
using (age_label<>'R18' and public.kfics_is_story_collaborator(id,(select auth.uid())));
drop policy if exists kfics_accepted_friends_read_shared_drafts on public.stories;
create policy kfics_accepted_friends_read_shared_drafts on public.stories for select to authenticated using (
  age_label<>'R18' and status='draft' and exists (
    select 1 from public.kfics_draft_shares sh join public.kfics_friendships f on f.status='accepted'
      and ((f.requester_id=sh.granted_by and f.addressee_id=sh.recipient_id) or (f.addressee_id=sh.granted_by and f.requester_id=sh.recipient_id))
    where sh.story_id=stories.id and sh.recipient_id=(select auth.uid()) and sh.granted_by=stories.author_id));

drop policy if exists "Published chapters or own chapters are readable" on public.chapters;
create policy "Published chapters or own chapters are readable" on public.chapters for select to anon,authenticated using (
  exists(select 1 from public.stories s where s.id=chapters.story_id and ((s.status='published' and s.age_label<>'R18' and s.content_type='book') or s.author_id=(select auth.uid()))));
drop policy if exists kfics_collaborators_read_chapters on public.chapters;
create policy kfics_collaborators_read_chapters on public.chapters for select to authenticated
using (exists(select 1 from public.stories s where s.id=chapters.story_id and s.age_label<>'R18' and public.kfics_is_story_collaborator(s.id,(select auth.uid()))));
drop policy if exists kfics_accepted_friends_read_shared_chapters on public.chapters;
create policy kfics_accepted_friends_read_shared_chapters on public.chapters for select to authenticated using (
  exists(select 1 from public.stories s where s.id=chapters.story_id and s.age_label<>'R18' and s.status='draft' and exists (
    select 1 from public.kfics_draft_shares sh join public.kfics_friendships f on f.status='accepted'
      and ((f.requester_id=sh.granted_by and f.addressee_id=sh.recipient_id) or (f.addressee_id=sh.granted_by and f.requester_id=sh.recipient_id))
    where sh.story_id=s.id and sh.recipient_id=(select auth.uid()) and sh.granted_by=s.author_id)));

drop policy if exists "Published book comments or own book moderation read" on public.story_comments;
create policy "Published book comments or own book moderation read" on public.story_comments for select to anon,authenticated using (
  exists(select 1 from public.stories s where s.id=story_comments.story_id and ((s.status='published' and s.age_label<>'R18' and s.content_type='book') or s.author_id=(select auth.uid()))));
drop policy if exists "Signed-in readers comment on published books" on public.story_comments;
create policy "Signed-in readers comment on published books" on public.story_comments for insert to authenticated with check (
  author_id=(select auth.uid()) and exists(select 1 from public.stories s where s.id=story_comments.story_id and s.status='published' and s.age_label<>'R18' and s.content_type='book'));

-- Old attached book quizzes remain readable, while new standalone quizzes use content_type='quiz'.
create or replace function public.author_get_book_quiz(p_story_id integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_quiz public.book_quizzes%rowtype; v_questions jsonb; uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in to manage your quiz.' using errcode='42501'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode='42501'; end if;
  if not exists(select 1 from public.stories where id=p_story_id and content_type in ('book','quiz') and (author_id=uid or (age_label<>'R18' and public.kfics_is_story_collaborator(id,uid)))) then raise exception 'Only the book owner or a collaborator can manage this quiz.' using errcode='42501'; end if;
  select * into v_quiz from public.book_quizzes where story_id=p_story_id;
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'position',q.position,'prompt',q.prompt,'options',q.options,'correct_option',q.correct_option) order by q.position),'[]'::jsonb) into v_questions from public.book_quiz_questions q where q.quiz_id=v_quiz.id;
  return jsonb_build_object('id',v_quiz.id,'story_id',v_quiz.story_id,'title',v_quiz.title,'questions',v_questions);
end;
$$;
create or replace function public.author_save_book_quiz(p_story_id integer,p_title text,p_questions jsonb)
returns bigint language plpgsql security definer set search_path=public,pg_temp as $$
declare v_quiz_id bigint; v_item jsonb; v_position integer:=0; v_count integer; uid uuid:=auth.uid(); owner_id uuid; current_status text;
begin
  if uid is null then raise exception 'Sign in to manage your quiz.' using errcode='42501'; end if;
  if public.is_feature_banned('writing') then raise exception 'Writing access is blocked for this account.' using errcode='42501'; end if;
  select author_id,status into owner_id,current_status from public.stories where id=p_story_id and content_type in ('book','quiz') and (author_id=uid or age_label<>'R18') for update;
  if not found or (owner_id is distinct from uid and not public.kfics_is_story_collaborator(p_story_id,uid)) then raise exception 'Only the owner or an invited collaborator can manage this quiz.' using errcode='42501'; end if;
  if current_status='published' then update public.stories set status='draft' where id=p_story_id; end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120 then raise exception 'Quiz title must be 1–120 characters.' using errcode='22023'; end if;
  if p_questions is null or jsonb_typeof(p_questions) is distinct from 'array' then raise exception 'A quiz needs 1–30 questions.' using errcode='22023'; end if;
  if jsonb_array_length(p_questions) not between 1 and 30 then raise exception 'A quiz needs 1–30 questions.' using errcode='22023'; end if;
  insert into public.book_quizzes(story_id,title) values(p_story_id,btrim(p_title)) on conflict(story_id) do update set title=excluded.title,updated_at=now() returning id into v_quiz_id;
  delete from public.book_quiz_questions where quiz_id=v_quiz_id;
  for v_item in select value from jsonb_array_elements(p_questions) loop
    v_position:=v_position+1;
    if jsonb_typeof(v_item)<>'object' or jsonb_typeof(v_item->'options')<>'array' then raise exception 'Each question must include text and answer options.' using errcode='22023'; end if;
    if char_length(btrim(coalesce(v_item->>'prompt',''))) not between 1 and 500 then raise exception 'Question text must be 1–500 characters.' using errcode='22023'; end if;
    if jsonb_array_length(v_item->'options') not between 2 and 6 then raise exception 'Each question needs 2–6 answer options.' using errcode='22023'; end if;
    if coalesce(v_item->>'correct_option','') !~ '^[1-6]$' then raise exception 'Choose a valid correct answer.' using errcode='22023'; end if;
    select count(*) into v_count from jsonb_array_elements(v_item->'options') x(opt) where jsonb_typeof(opt)<>'string' or char_length(btrim(opt #>> '{}')) not between 1 and 200;
    if v_count>0 or (v_item->>'correct_option')::integer>jsonb_array_length(v_item->'options') then raise exception 'Answer options or correct answer are invalid.' using errcode='22023'; end if;
    insert into public.book_quiz_questions(quiz_id,position,prompt,options,correct_option) values(v_quiz_id,v_position,btrim(v_item->>'prompt'),v_item->'options',(v_item->>'correct_option')::integer);
  end loop;
  return v_quiz_id;
end;
$$;
create or replace function public.public_book_quiz(p_story_id integer)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_quiz public.book_quizzes%rowtype; v_questions jsonb;
begin
  if not exists(select 1 from public.stories where id=p_story_id and status='published' and content_type in ('book','quiz') and age_label<>'R18') then return null; end if;
  select * into v_quiz from public.book_quizzes where story_id=p_story_id;
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'position',q.position,'prompt',q.prompt,'options',q.options) order by q.position),'[]'::jsonb) into v_questions from public.book_quiz_questions q where q.quiz_id=v_quiz.id;
  return jsonb_build_object('id',v_quiz.id,'story_id',v_quiz.story_id,'title',v_quiz.title,'questions',v_questions);
end;
$$;
create or replace function public.submit_book_quiz(p_quiz_id bigint,p_answers jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_user uuid:=auth.uid(); v_story_id integer; v_total integer; v_score integer:=0; v_answer integer; v_row record;
begin
  if v_user is null then raise exception 'Sign in to submit your quiz.' using errcode='42501'; end if;
  if jsonb_typeof(p_answers)<>'array' then raise exception 'Submit one answer for each question.' using errcode='22023'; end if;
  select bq.story_id into v_story_id from public.book_quizzes bq where bq.id=p_quiz_id;
  if not found or not exists(select 1 from public.stories where id=v_story_id and status='published' and content_type in ('book','quiz') and age_label<>'R18') then raise exception 'This quiz is not available.' using errcode='22023'; end if;
  select count(*) into v_total from public.book_quiz_questions where quiz_id=p_quiz_id;
  if v_total<1 or v_total>30 or jsonb_array_length(p_answers)<>v_total then raise exception 'Submit one answer for each question.' using errcode='22023'; end if;
  for v_row in select position,options,correct_option from public.book_quiz_questions where quiz_id=p_quiz_id order by position loop
    if jsonb_typeof(p_answers->(v_row.position-1)) is distinct from 'number' or coalesce((p_answers->>(v_row.position-1)) !~ '^[1-6]$',true) then raise exception 'Choose an answer for every question.' using errcode='22023'; end if;
    v_answer:=(p_answers->>(v_row.position-1))::integer;
    if v_answer>jsonb_array_length(v_row.options) then raise exception 'One of those answers is invalid.' using errcode='22023'; end if;
    if v_answer=v_row.correct_option then v_score:=v_score+1; end if;
  end loop;
  insert into public.book_quiz_attempts(quiz_id,user_id,score,question_count) values(p_quiz_id,v_user,v_score,v_total);
  return jsonb_build_object('score',v_score,'question_count',v_total,'percent',round(100.0*v_score/v_total));
end;
$$;
revoke all on function public.author_get_book_quiz(integer),public.author_save_book_quiz(integer,text,jsonb),public.public_book_quiz(integer),public.submit_book_quiz(bigint,jsonb) from public,anon;
grant execute on function public.author_get_book_quiz(integer),public.author_save_book_quiz(integer,text,jsonb) to authenticated;
grant execute on function public.public_book_quiz(integer) to anon,authenticated;
grant execute on function public.submit_book_quiz(bigint,jsonb) to authenticated;

-- Remove non-owner shared-draft disclosure through the SECURITY DEFINER helper routes as well.
create or replace function public.social_list_shared_drafts()
returns table(story_id integer,author_id uuid,author_username text,title text,summary text,age_label text,updated_at timestamptz)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  return query select s.id,s.author_id,p.username,s.title::text,s.summary,s.age_label,s.updated_at from public.stories s join public.profiles p on p.id=s.author_id
    where s.status='draft' and s.age_label<>'R18' and exists(select 1 from public.kfics_draft_shares sh join public.kfics_friendships f on f.status='accepted'
      and ((f.requester_id=sh.granted_by and f.addressee_id=sh.recipient_id) or (f.addressee_id=sh.granted_by and f.requester_id=sh.recipient_id))
      where sh.story_id=s.id and sh.recipient_id=uid and sh.granted_by=s.author_id) order by s.updated_at desc;
end;
$$;
create or replace function public.social_get_shared_draft_chapters(p_story_id integer)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid(); v_chapters jsonb;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if not exists(select 1 from public.stories s join public.kfics_draft_shares sh on sh.story_id=s.id and sh.granted_by=s.author_id and sh.recipient_id=uid
    join public.kfics_friendships f on f.status='accepted' and ((f.requester_id=sh.granted_by and f.addressee_id=sh.recipient_id) or (f.addressee_id=sh.granted_by and f.requester_id=sh.recipient_id))
    where s.id=p_story_id and s.status='draft' and s.age_label<>'R18') then raise exception 'This draft is no longer shared with you.' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'content',c.content,'chapter_order',c.chapter_order) order by c.chapter_order),'[]'::jsonb) into v_chapters from public.chapters c where c.story_id=p_story_id;
  return v_chapters;
end;
$$;
revoke all on function public.social_list_shared_drafts(),public.social_get_shared_draft_chapters(integer) from public,anon;
grant execute on function public.social_list_shared_drafts(),public.social_get_shared_draft_chapters(integer) to authenticated;

-- Keep legacy R18 records private even through SECURITY DEFINER collaboration helpers.
create or replace function public.social_list_collaborative_stories()
returns table(id integer,author_id uuid,title text,summary text,genre text,status text,age_label text,cover_style text,cover_font text,cover_image_path text,updated_at timestamptz)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  return query select s.id,s.author_id,s.title::text,s.summary,s.genre::text,s.status,s.age_label,s.cover_style::text,s.cover_font::text,s.cover_image_path,s.updated_at
    from public.stories s join public.kfics_story_collaborators c on c.story_id=s.id
    where c.collaborator_id=uid and s.age_label<>'R18' and public.kfics_is_story_collaborator(s.id,uid) order by s.updated_at desc;
end;
$$;
create or replace function public.social_set_draft_share(p_story_id integer,p_friend_id uuid,p_share boolean)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare uid uuid:=auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if not exists(select 1 from public.stories where id=p_story_id and author_id=uid and status='draft' and age_label<>'R18') then raise exception 'Only non-R18 drafts you own can be shared'; end if;
  if p_share then
    if not exists(select 1 from public.kfics_friendships f where f.status='accepted' and ((f.requester_id=uid and f.addressee_id=p_friend_id) or (f.addressee_id=uid and f.requester_id=p_friend_id))) then raise exception 'Drafts can only be shared with accepted friends'; end if;
    insert into public.kfics_draft_shares(story_id,recipient_id,granted_by) values(p_story_id,p_friend_id,uid) on conflict(story_id,recipient_id) do update set granted_by=excluded.granted_by;
  else delete from public.kfics_draft_shares where story_id=p_story_id and recipient_id=p_friend_id and granted_by=uid; end if;
  return true;
end;
$$;
revoke all on function public.social_list_collaborative_stories(),public.social_set_draft_share(integer,uuid,boolean) from public,anon;
grant execute on function public.social_list_collaborative_stories(),public.social_set_draft_share(integer,uuid,boolean) to authenticated;
