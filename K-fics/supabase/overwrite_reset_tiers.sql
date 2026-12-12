-- K-fics RESET tiers. Apply after overwrite_visual_editor.sql,
-- overwrite_reset_explicit_where.sql, overwrite.sql, and xp.sql.
-- Normal resets only remove Overwrite edits and reverse Overwrite XP adjustments.
-- Ultimate reset belongs only to the active non-Creator soul holder and destroys all app data, uploaded
-- media, and every Supabase Auth account after five server-verified phrases.

begin;

-- Preserve the precise provenance of each Overwrite XP change so a reset can
-- reverse it once, and only once. Earned and owner-managed XP is not reversed.
alter table public.kfics_xp_ledger
  add column if not exists reversal_of bigint references public.kfics_xp_ledger(id) on delete cascade;
create unique index if not exists kfics_xp_ledger_reversal_once_idx
  on public.kfics_xp_ledger(reversal_of) where reversal_of is not null;
alter table public.kfics_xp_ledger drop constraint if exists kfics_xp_ledger_event_type_check;
alter table public.kfics_xp_ledger add constraint kfics_xp_ledger_event_type_check
  check (event_type in ('book_publish', 'chapter_publish', 'overwrite_adjust', 'owner_adjust', 'admin_adjust', 'xp_purchase', 'overwrite_adjust_reversal'));

-- RESET belongs to the one active, non-Creator claimant. Creator's separate
-- testing access can use Overwrite editing but cannot reset data or XP.
create or replace function public.kfics_overwrite_is_soul_holder()
returns boolean language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1 from public.kfics_overwrite_claim c
    join public.profiles p on p.id = c.claimed_by
    where c.singleton and not c.revoked and c.claimed_by = auth.uid()
      and not p.is_creator and not (p.is_admin and not p.is_owner)
  );
$$;
revoke all on function public.kfics_overwrite_is_soul_holder() from public, anon, authenticated;

create or replace function public.kfics_overwrite_reverse_xp_adjustments()
returns integer language plpgsql security definer set search_path = public
as $$
declare reversed_count integer;
begin
  if not public.kfics_overwrite_is_soul_holder() then
    raise exception 'The active non-Creator Overwrite soul holder is required.' using errcode = '42501';
  end if;

  -- Do not partially reverse if later owner actions would make an exact reversal
  -- put anyone below zero. The entire reset transaction is rejected instead.
  if exists (
    select 1
    from public.profiles p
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

-- Keep future owner reductions above the amount of XP that will be removed by
-- reversing outstanding Overwrite adjustments. This preserves both XP >= 0
-- and the ability to reverse the exact original deltas later.
drop function if exists public.admin_adjust_xp(uuid, integer);
create or replace function public.admin_adjust_xp(p_user uuid, p_delta bigint)
returns bigint language plpgsql security definer set search_path = public
as $$
declare new_xp bigint; target_name text;
begin
  if not public.is_owner() then
    raise exception 'Only the owner can adjust XP for everyone.' using errcode = '42501';
  end if;
  if auth.uid() is null or p_user is null or p_delta is null or p_delta = 0 then
    raise exception 'A signed-in owner and nonzero XP adjustment are required.' using errcode = '22023';
  end if;
  update public.profiles p set xp = p.xp + p_delta
    where p.id = p_user and p.xp + p_delta >= coalesce((
      select sum(l.delta) from public.kfics_xp_ledger l
      where l.user_id = p.id and l.event_type = 'overwrite_adjust'
        and not exists (select 1 from public.kfics_xp_ledger r where r.reversal_of = l.id)
    ), 0)
    returning p.xp, p.display_name into new_xp, target_name;
  if not found then
    if not exists (select 1 from public.profiles p where p.id = p_user) then
      raise exception 'That profile was not found.' using errcode = 'P0002';
    else
      raise exception 'XP cannot be reduced below zero or below the amount required for exact Overwrite reversals.' using errcode = '22023';
    end if;
  end if;
  insert into public.kfics_xp_ledger(user_id, actor_id, delta, event_type)
    values (p_user, auth.uid(), p_delta, 'owner_adjust');
  perform public.log_admin_action('xp_adjust', 'Adjusted ' || target_name || ' by ' || p_delta::text || ' XP; new total ' || new_xp::text);
  return new_xp;
end;
$$;

create or replace function public.kfics_overwrite_reset_current_page_edits(p_path text)
returns integer language plpgsql security definer set search_path = public
as $$
declare changed integer;
begin
  if auth.uid() is null or not public.kfics_overwrite_is_soul_holder() then
    raise exception 'The active non-Creator Overwrite soul holder is required.' using errcode = '42501';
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
  if auth.uid() is null or not public.kfics_overwrite_is_soul_holder() then
    raise exception 'The active non-Creator Overwrite soul holder is required.' using errcode = '42501';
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

-- The challenge is private and server-persisted, so skipping the five UI screens
-- does not bypass the reset sequence. Only the unique active non-Creator soul
-- holder can advance or complete it. Phrases are case-sensitive and expire in 10 min.
create table if not exists public.kfics_overwrite_ultimate_reset_challenges (
  actor_id uuid primary key references public.profiles(id) on delete cascade,
  current_step integer not null check (current_step between 1 and 5),
  expires_at timestamptz not null
);
alter table public.kfics_overwrite_ultimate_reset_challenges enable row level security;
revoke all on public.kfics_overwrite_ultimate_reset_challenges from public, anon, authenticated;
drop policy if exists kfics_overwrite_ultimate_reset_challenges_private on public.kfics_overwrite_ultimate_reset_challenges;
create policy kfics_overwrite_ultimate_reset_challenges_private on public.kfics_overwrite_ultimate_reset_challenges
  for all to anon, authenticated using (false) with check (false);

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
  if uid is null or not public.kfics_overwrite_is_soul_holder() then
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

  -- Remove user-uploaded K-fics files as well as relational records. Keep the
  -- bucket and schema so the site remains operational after a fresh sign-up.
  if to_regclass('storage.objects') is not null then
    execute 'delete from storage.objects where bucket_id = ''kfics-media''';
  end if;

  -- Clear every application table without dropping schema, policies, or RPCs.
  -- CASCADE also clears dependent relations and the Overwrite claim, allowing
  -- deletion of the soul holder's own Auth identity below.
  select string_agg(format('%I.%I', table_schema, table_name), ', ' order by table_name)
    into table_list
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE';
  if table_list is not null then
    execute 'truncate table ' || table_list || ' restart identity cascade';
  end if;

  -- Auth account removal invalidates every user's sessions and deletes identities.
  if to_regclass('auth.scim_users') is not null then
    execute 'delete from auth.scim_users';
  end if;
  execute 'truncate table auth.users restart identity cascade';

  -- Restore the two site-wide defaults required for readers and chat to work.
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
  from public, anon;
revoke all on function public.kfics_overwrite_reset_current_page_edits(text),
  public.kfics_overwrite_reset_page_edits(),
  public.kfics_overwrite_ultimate_reset_step(integer, text)
  from authenticated;
grant execute on function public.kfics_overwrite_reset_current_page_edits(text),
  public.kfics_overwrite_reset_page_edits(),
  public.kfics_overwrite_ultimate_reset_step(integer, text)
  to authenticated;

commit;
