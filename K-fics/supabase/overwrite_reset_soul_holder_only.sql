-- The ultimate reset belongs to the unique claimed soul, not Creator's separate
-- testing access. Replaces only the authorization guard in the reset RPC.
create or replace function public.kfics_overwrite_ultimate_reset_step(p_step integer, p_phrase text)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  expected text[] := array[
    'RESET ALL K-FICS',
    'DELETE STORIES, CHAPTERS, AND USER CONTENT',
    'DELETE ALL ACCOUNTS INCLUDING MINE',
    'I UNDERSTAND THIS CANNOT BE UNDONE',
    'PERMANENTLY RESET K-FICS'
  ];
  current_step integer;
  table_list text;
begin
  if uid is null or not exists (
    select 1 from public.kfics_overwrite_claim c
    join public.profiles p on p.id = c.claimed_by
    where c.singleton and not c.revoked and c.claimed_by = uid
      and not p.is_creator and not (p.is_admin and not p.is_owner)
  ) then
    raise exception 'The active non-Creator Overwrite soul holder is required for ultimate reset.' using errcode = '42501';
  end if;
  if p_step is null or p_step < 1 or p_step > 5 or p_phrase is distinct from expected[p_step] then
    delete from public.kfics_overwrite_ultimate_reset_challenges where actor_id = uid;
    raise exception 'Confirmation did not match. The five-step reset sequence has been cancelled.' using errcode = '22023';
  end if;

  if p_step = 1 then
    insert into public.kfics_overwrite_ultimate_reset_challenges(actor_id, current_step, expires_at)
      values (uid, 1, now() + interval '10 minutes')
      on conflict (actor_id) do update set current_step = 1, expires_at = excluded.expires_at;
  else
    select c.current_step into current_step
    from public.kfics_overwrite_ultimate_reset_challenges c
    where c.actor_id = uid and c.expires_at > now()
    for update;
    if not found or current_step <> p_step then
      delete from public.kfics_overwrite_ultimate_reset_challenges where actor_id = uid;
      raise exception 'The reset sequence expired or was out of order. Start again.' using errcode = '22023';
    end if;
  end if;

  if p_step < 5 then
    update public.kfics_overwrite_ultimate_reset_challenges
      set current_step = p_step + 1, expires_at = now() + interval '10 minutes'
      where actor_id = uid;
    return true;
  end if;

  -- Empty K-fics uploads before invalidating all accounts.
  if to_regclass('storage.objects') is not null then
    execute 'delete from storage.objects where bucket_id = ''kfics-media''';
  end if;
  select string_agg(format('%I.%I', table_schema, table_name), ', ' order by table_name)
    into table_list
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE';
  if table_list is not null then
    execute 'truncate table ' || table_list || ' restart identity cascade';
  end if;
  if to_regclass('auth.scim_users') is not null then
    execute 'delete from auth.scim_users';
  end if;
  execute 'truncate table auth.users restart identity cascade';

  -- Restore only the site defaults needed for new visitors.
  insert into public.reader_settings(id, words_per_page, max_pages_per_chapter)
    values (1, 750, 10) on conflict (id) do nothing;
  insert into public.chat_settings(id, enabled)
    values (1, true) on conflict (id) do nothing;
  return true;
end;
$$;
revoke all on function public.kfics_overwrite_ultimate_reset_step(integer, text) from public, anon;
revoke all on function public.kfics_overwrite_ultimate_reset_step(integer, text) from authenticated;
grant execute on function public.kfics_overwrite_ultimate_reset_step(integer, text) to authenticated;
