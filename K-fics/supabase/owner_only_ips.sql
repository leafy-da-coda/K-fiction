-- Make every stored IP address and IP/network-ban target visible to the site owner only.
-- Admins retain account/device and feature-ban tools; IP fields are returned as NULL to them.
-- Apply once to projects that already ran accounts.sql and chat.sql. Safe to re-run.

begin;

create or replace function public.admin_list_users(p_search text default null, p_limit integer default 10, p_offset integer default 0)
returns table (id uuid, display_name text, is_admin boolean, is_owner boolean, created_at timestamptz,
               last_active timestamptz, last_ip text, last_ip_seen timestamptz, signin_ip text, story_count integer)
language plpgsql security definer set search_path = public, pg_temp as $$
declare term text;
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  term := nullif(trim(coalesce(p_search, '')), '');
  if coalesce(p_offset, 0) = 0 then
    perform public.log_admin_action('view_accounts', case when public.is_owner() then
      case when term is null then 'Viewed the account list and IP addresses' else 'Searched the account list and IP addresses: "' || left(term, 40) || '"' end
      else case when term is null then 'Viewed the account list (IP addresses hidden)' else 'Searched the account list (IP addresses hidden): "' || left(term, 40) || '"' end end);
  end if;
  return query
    select p.id, p.display_name, p.is_admin, p.is_owner, p.created_at,
           greatest(pr.last_seen, u.last_sign_in_at),
           case when public.is_owner() then host(pr.ip) else null::text end,
           case when public.is_owner() and pr.ip is not null then pr.last_seen else null::timestamptz end,
           case when public.is_owner() then (select host(nullif(to_jsonb(s)->>'ip', '')::inet) from auth.sessions s where s.user_id = p.id order by s.created_at desc limit 1) else null::text end,
           (select count(*)::integer from public.stories st where st.author_id = p.id)
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.presence pr on pr.user_id = p.id
    where term is null or p.display_name ilike '%' || replace(replace(replace(term, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    order by p.created_at desc, p.id
    limit greatest(least(coalesce(p_limit, 10), 50), 1) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.admin_list_users(text, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, integer, integer) to authenticated;

create or replace function public.admin_list_site_bans()
returns table (ban_type text, target text, scope text, details text, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    select q.ban_type,
           case when q.ban_type = 'network' and not public.is_owner() then null::text else q.target end,
           q.scope,
           case when q.ban_type = 'network' and not public.is_owner() then 'IP/network ban details hidden'::text else q.details end,
           q.created_at
      from (
        select 'network'::text as ban_type, b.network::text as target, b.scope,
               coalesce(nullif(b.reason, ''), 'IP/network ban') as details, b.created_at
          from public.site_ip_bans b
        union all
        select 'device'::text, b.device_id, b.scope,
               coalesce(nullif(b.reason, ''), 'Device ban') || case when p.display_name is null then '' else ' · ' || p.display_name end,
               b.created_at
          from public.site_device_bans b left join public.profiles p on p.id = b.user_id
      ) q
    order by q.created_at desc limit 500;
end;
$$;
revoke all on function public.admin_list_site_bans() from public, anon;
grant execute on function public.admin_list_site_bans() to authenticated;

create or replace function public.admin_list_site_devices()
returns table (device_id text, user_id uuid, display_name text, last_seen timestamptz, last_ip text, banned_scopes text)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    select d.device_id, d.user_id, coalesce(p.display_name, 'Deleted account'), d.last_seen,
           case when public.is_owner() then host(d.last_ip) else null::text end,
           coalesce((select string_agg(b.scope, ', ' order by b.scope) from public.site_device_bans b where b.device_id = d.device_id), '')
      from public.site_devices d left join public.profiles p on p.id = d.user_id
    order by d.last_seen desc limit 100;
end;
$$;
revoke all on function public.admin_list_site_devices() from public, anon;
grant execute on function public.admin_list_site_devices() to authenticated;

drop policy if exists "Admins read the log" on public.admin_log;
create policy "Admins read the log" on public.admin_log
  for select to authenticated using (public.is_admin() and (public.is_owner() or action not in ('site_network_ban', 'site_network_unban')));

commit;
