-- RESET is available to the sole active non-Creator soul holder and the
-- independently authorized Creator. No admin/owner/editor role grants RESET.

create or replace function public.kfics_overwrite_can_reset()
returns boolean language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and coalesce(p.is_creator, false)
    )
    or public.kfics_overwrite_is_soul_holder()
  );
$$;
revoke all on function public.kfics_overwrite_can_reset() from public, anon, authenticated;

create or replace function public.kfics_overwrite_reverse_xp_adjustments()
returns integer language plpgsql security definer set search_path = public
as $$
declare reversed_count integer;
begin
  if not public.kfics_overwrite_can_reset() then
    raise exception 'The Creator or active non-Creator Overwrite soul holder is required.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.profiles p
    join (
      select o.user_id, sum(-o.delta) as reverse_delta
      from public.kfics_xp_ledger o
      where o.event_type = 'overwrite_adjust'
        and not exists (select 1 from public.kfics_xp_ledger r where r.reversal_of = o.id)
      group by o.user_id
    ) x on x.user_id = p.id
    where p.xp + x.reverse_delta < 0
  ) then
    raise exception 'An exact XP reversal would make an account negative. Ask the owner to correct that XP total first.' using errcode = '22023';
  end if;
  with reversed as (
    insert into public.kfics_xp_ledger(user_id, actor_id, delta, event_type, reversal_of)
    select o.user_id, auth.uid(), -o.delta, 'overwrite_adjust_reversal', o.id
    from public.kfics_xp_ledger o
    where o.event_type = 'overwrite_adjust'
      and not exists (select 1 from public.kfics_xp_ledger r where r.reversal_of = o.id)
    on conflict (reversal_of) where reversal_of is not null do nothing
    returning user_id, delta
  ), totals as (
    select user_id, sum(delta) as delta from reversed group by user_id
  )
  update public.profiles p set xp = p.xp + totals.delta
  from totals where p.id = totals.user_id;
  get diagnostics reversed_count = row_count;
  if reversed_count > 0 then
    perform public.kfics_overwrite_audit_write('reverse_overwrite_xp', 'Reversed every unreversed Overwrite XP adjustment exactly once');
  end if;
  return coalesce(reversed_count, 0);
end;
$$;
revoke all on function public.kfics_overwrite_reverse_xp_adjustments() from public, anon, authenticated;

create or replace function public.kfics_overwrite_reset_current_page_edits(p_path text)
returns integer language plpgsql security definer set search_path = public
as $$
declare changed integer;
begin
  if auth.uid() is null or not public.kfics_overwrite_can_reset() then
    raise exception 'The Creator or active non-Creator Overwrite soul holder is required.' using errcode = '42501';
  end if;
  if p_path is null or p_path !~ '^/[A-Za-z0-9/_..-]*$' or p_path ~ '\.\.' then
    raise exception 'Invalid page path.' using errcode = '22023';
  end if;
  delete from public.kfics_overwrite_page_edits where page_path = p_path;
  get diagnostics changed = row_count;
  perform public.kfics_overwrite_reverse_xp_adjustments();
  if changed > 0 then
    perform public.kfics_overwrite_audit_write('page_edit_reset', left(p_path, 120));
  end if;
  return changed;
end;
$$;

create or replace function public.kfics_overwrite_reset_page_edits()
returns integer language plpgsql security definer set search_path = public
as $$
declare changed integer;
begin
  if auth.uid() is null or not public.kfics_overwrite_can_reset() then
    raise exception 'The Creator or active non-Creator Overwrite soul holder is required.' using errcode = '42501';
  end if;
  delete from public.kfics_overwrite_page_edits where page_path is not null;
  get diagnostics changed = row_count;
  perform public.kfics_overwrite_reverse_xp_adjustments();
  if changed > 0 then
    perform public.kfics_overwrite_audit_write('site_edit_reset', 'All Overwrite page edits reset');
  end if;
  return changed;
end;
$$;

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
  if uid is null or not public.kfics_overwrite_can_reset() then
    raise exception 'The Creator or active non-Creator Overwrite soul holder is required for ultimate reset.' using errcode = '42501';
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
  insert into public.reader_settings(id, words_per_page, max_pages_per_chapter)
    values (1, 750, 10) on conflict (id) do nothing;
  insert into public.chat_settings(id, enabled)
    values (1, true) on conflict (id) do nothing;
  return true;
end;
$$;

revoke all on function public.kfics_overwrite_reset_current_page_edits(text),
  public.kfics_overwrite_reset_page_edits(),
  public.kfics_overwrite_ultimate_reset_step(integer, text)
  from public, anon, authenticated;
grant execute on function public.kfics_overwrite_reset_current_page_edits(text),
  public.kfics_overwrite_reset_page_edits(),
  public.kfics_overwrite_ultimate_reset_step(integer, text)
  to authenticated;
