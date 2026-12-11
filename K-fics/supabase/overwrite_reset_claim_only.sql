-- Reset (including the associated XP reversal) is usable only by the unique
-- active non-Creator Overwrite soul holder. Creator keeps edit/testing access.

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

revoke all on function public.kfics_overwrite_reset_current_page_edits(text),
  public.kfics_overwrite_reset_page_edits() from public, anon;
revoke all on function public.kfics_overwrite_reset_current_page_edits(text),
  public.kfics_overwrite_reset_page_edits() from authenticated;
grant execute on function public.kfics_overwrite_reset_current_page_edits(text),
  public.kfics_overwrite_reset_page_edits() to authenticated;
