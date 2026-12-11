-- Remove the arbitrary 10,000 limit from Owner XP adjustments while retaining
-- the floor needed for nonnegative XP and exact future Overwrite reversals.
begin;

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
revoke all on function public.admin_adjust_xp(uuid, bigint) from public, anon;
revoke all on function public.admin_adjust_xp(uuid, bigint) from authenticated;
grant execute on function public.admin_adjust_xp(uuid, bigint) to authenticated;

commit;
