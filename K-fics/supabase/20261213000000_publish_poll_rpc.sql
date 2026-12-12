-- Keep poll publishing on the same validated story path, but make it an explicit
-- owner-checked operation instead of exposing a generic status PATCH in the editor.
create or replace function public.kfics_publish_poll(p_story_id integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  result jsonb;
begin
  if uid is null then
    raise exception 'Sign in before publishing a poll.' using errcode = '42501';
  end if;
  if public.is_feature_banned('writing') then
    raise exception 'Writing access is blocked for this account.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.stories
    where id = p_story_id and author_id = uid and content_type = 'poll'
  ) then
    raise exception 'Only the poll owner can publish this poll.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.kfics_polls where story_id = p_story_id) then
    raise exception 'Save the poll question and choices before publishing.' using errcode = '22023';
  end if;

  update public.stories
  set status = 'published'
  where id = p_story_id and author_id = uid and content_type = 'poll'
  returning jsonb_build_object('id', id, 'status', status) into result;

  if result is null then
    raise exception 'The poll could not be published.' using errcode = '40001';
  end if;
  return result;
end;
$$;

revoke all on function public.kfics_publish_poll(integer) from public, anon;
grant execute on function public.kfics_publish_poll(integer) to authenticated;
