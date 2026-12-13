-- Deleting a whole book cascades to its chapters. By then the story row is gone, so the
-- chapter guard couldn't find an owner and blocked the delete with
-- "You are not an active collaborator on this story." Allow that cascade, and let admins through.
CREATE OR REPLACE FUNCTION public.kfics_guard_collaborator_chapter_edit()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); owner_id uuid; target_story integer;
begin
  if tg_op = 'UPDATE' then
    if new.story_id is distinct from old.story_id then
      raise exception 'A chapter cannot be moved to a different story.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then target_story := old.story_id; else target_story := new.story_id; end if;
  if coalesce(auth.role(), '') = 'service_role' or (uid is not null and public.is_admin()) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  select author_id into owner_id from public.stories where id = target_story;
  if tg_op = 'DELETE' and not found then return old; end if;
  if uid is distinct from owner_id then
    if not public.kfics_is_story_collaborator(target_story, uid) then
      raise exception 'You are not an active collaborator on this story.' using errcode = '42501';
    end if;
    update public.stories set status = 'draft' where id = target_story and status = 'published';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;
