-- PostgREST/JSON numbers can exceed JavaScript's exact-integer range. Return
-- Overwrite XP values as decimal text so the Kobo-safe client can calculate and
-- display levels without converting an int8 balance through Number.
begin;

drop function if exists public.kfics_overwrite_search_xp_profiles(text, integer);
create function public.kfics_overwrite_search_xp_profiles(p_query text default '', p_limit integer default 20)
returns table(id uuid, username text, display_name text, xp text)
language plpgsql stable security definer set search_path = public
as $$
declare term text := left(btrim(coalesce(p_query, '')), 80);
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.display_name, p.xp::text
    from public.profiles p
    where not coalesce(p.is_creator, false)
      and (term = '' or position(lower(term) in lower(coalesce(p.username, '') || ' ' || p.display_name)) > 0)
    order by p.display_name, p.id
    limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;

-- Recreate the latest unbounded-XP adjustment semantics, changing only its
-- return type so the exact post-adjustment balance survives JSON serialization.
drop function if exists public.kfics_overwrite_adjust_xp(uuid, bigint);
create function public.kfics_overwrite_adjust_xp(p_user_id uuid, p_delta bigint)
returns text language plpgsql security definer set search_path = public
as $$
declare new_xp bigint; target_name text;
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;
  if auth.uid() is null or p_user_id is null or p_delta is null or p_delta = 0 then
    raise exception 'A signed-in Overwrite user and nonzero XP adjustment are required.' using errcode = '22023';
  end if;
  update public.profiles p set xp = p.xp + p_delta
    where p.id = p_user_id and not coalesce(p.is_creator, false) and p.xp + p_delta >= 0
    returning p.xp, p.display_name into new_xp, target_name;
  if not found then
    if exists (select 1 from public.profiles p where p.id = p_user_id and p.is_creator) then
      raise exception 'Creator XP is protected from Overwrite.' using errcode = '42501';
    elsif not exists (select 1 from public.profiles p where p.id = p_user_id) then
      raise exception 'That profile was not found.' using errcode = 'P0002';
    else
      raise exception 'XP cannot be reduced below zero.' using errcode = '22023';
    end if;
  end if;
  insert into public.kfics_xp_ledger(user_id, actor_id, delta, event_type)
    values (p_user_id, auth.uid(), p_delta, 'overwrite_adjust');
  perform public.kfics_overwrite_audit_write('adjust_xp', p_user_id::text || ':' || p_delta::text);
  return new_xp::text;
end;
$$;

revoke all on function public.kfics_overwrite_search_xp_profiles(text, integer) from public, anon, authenticated;
revoke all on function public.kfics_overwrite_adjust_xp(uuid, bigint) from public, anon, authenticated;
grant execute on function public.kfics_overwrite_search_xp_profiles(text, integer) to authenticated;
grant execute on function public.kfics_overwrite_adjust_xp(uuid, bigint) to authenticated;

-- The owner admin page uses parallel XP RPCs; preserve the same exact-text
-- contract there so a Creator-level adjustment does not reintroduce rounding.
drop function if exists public.admin_search_xp_profiles(text, integer);
create function public.admin_search_xp_profiles(p_query text default '', p_limit integer default 20)
returns table(id uuid, username text, display_name text, xp text, is_creator boolean)
language plpgsql stable security definer set search_path = public
as $$
declare term text := left(btrim(coalesce(p_query, '')), 80);
begin
  if not public.is_owner() then
    raise exception 'Only the owner can manage XP for all accounts.' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.display_name, p.xp::text, coalesce(p.is_creator, false)
    from public.profiles p
    where term = '' or position(lower(term) in lower(coalesce(p.username, '') || ' ' || p.display_name)) > 0
    order by p.display_name, p.id
    limit greatest(1, least(coalesce(p_limit, 20), 50));
end;
$$;

drop function if exists public.admin_adjust_xp(uuid, bigint);
create function public.admin_adjust_xp(p_user uuid, p_delta bigint)
returns text language plpgsql security definer set search_path = public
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
  return new_xp::text;
end;
$$;

revoke all on function public.admin_search_xp_profiles(text, integer) from public, anon, authenticated;
revoke all on function public.admin_adjust_xp(uuid, bigint) from public, anon, authenticated;
grant execute on function public.admin_search_xp_profiles(text, integer) to authenticated;
grant execute on function public.admin_adjust_xp(uuid, bigint) to authenticated;

commit;
