-- R18 confirmation must also protect chapter text shared through Community.
-- Return draft metadata only; chapter text is fetched on deliberate expansion.
drop function if exists public.social_list_shared_drafts();
create function public.social_list_shared_drafts()
returns table(story_id integer, author_id uuid, author_username text, title text, summary text, age_label text, updated_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in required'; end if;
  return query select s.id, s.author_id, p.username, s.title::text, s.summary, s.age_label, s.updated_at
    from public.stories s join public.profiles p on p.id = s.author_id
    where s.status = 'draft' and exists (
      select 1 from public.kfics_draft_shares sh join public.kfics_friendships f on f.status = 'accepted'
        and ((f.requester_id = sh.granted_by and f.addressee_id = sh.recipient_id)
          or (f.addressee_id = sh.granted_by and f.requester_id = sh.recipient_id))
      where sh.story_id = s.id and sh.recipient_id = uid and sh.granted_by = s.author_id
    )
    order by s.updated_at desc;
end;
$$;
revoke all on function public.social_list_shared_drafts() from public, anon;
grant execute on function public.social_list_shared_drafts() to authenticated;

create or replace function public.social_get_shared_draft_chapters(p_story_id integer)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); v_chapters jsonb;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if not exists (
    select 1 from public.stories s
    join public.kfics_draft_shares sh on sh.story_id = s.id and sh.granted_by = s.author_id and sh.recipient_id = uid
    join public.kfics_friendships f on f.status = 'accepted'
      and ((f.requester_id = sh.granted_by and f.addressee_id = sh.recipient_id)
        or (f.addressee_id = sh.granted_by and f.requester_id = sh.recipient_id))
    where s.id = p_story_id and s.status = 'draft'
  ) then raise exception 'This draft is no longer shared with you.' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'content', c.content, 'chapter_order', c.chapter_order) order by c.chapter_order), '[]'::jsonb)
    into v_chapters from public.chapters c where c.story_id = p_story_id;
  return v_chapters;
end;
$$;
revoke all on function public.social_get_shared_draft_chapters(integer) from public, anon;
grant execute on function public.social_get_shared_draft_chapters(integer) to authenticated;

-- Avoid touching OLD fields on INSERT or NEW fields on DELETE.
create or replace function public.kfics_guard_collaborator_chapter_edit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); owner_id uuid; target_story integer;
begin
  if tg_op = 'UPDATE' then
    if new.story_id is distinct from old.story_id then
      raise exception 'A chapter cannot be moved to a different story.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then
    target_story := old.story_id;
  else
    target_story := new.story_id;
  end if;
  select author_id into owner_id from public.stories where id = target_story;
  if uid is distinct from owner_id then
    if not public.kfics_is_story_collaborator(target_story, uid) then
      raise exception 'You are not an active collaborator on this story.' using errcode = '42501';
    end if;
    update public.stories set status = 'draft' where id = target_story and status = 'published';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
