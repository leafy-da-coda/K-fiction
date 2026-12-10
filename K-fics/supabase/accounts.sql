-- K-fics: account list with IP addresses for admins + a second layer of admin-only protection.
-- Run once in Supabase SQL Editor, after schema.sql, admin.sql, presence.sql and inactive.sql. Safe to re-run.
--
-- PRIVACY: IP addresses are personal data. Only the owner can read them; admins receive null IP fields.
-- Every account-list view is written to the admin log, and only each member's most
-- recent IP is kept. Mention IP logging in your privacy policy.

-- 1. Record each signed-in member's most recent IP (taken from the request headers on the heartbeat) ----
alter table public.presence add column if not exists ip inet;

create or replace function public.request_ip()
returns inet language plpgsql stable set search_path = public as $$
declare h json; raw text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then return null; end;
  if h is null then return null; end if;
  -- cf-connecting-ip is set by Cloudflare (which fronts Supabase) and cannot be forged by the client.
  raw := coalesce(nullif(h->>'cf-connecting-ip', ''), nullif(h->>'x-real-ip', ''), nullif(trim(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1)), ''));
  if raw is null then return null; end if;
  begin return trim(raw)::inet; exception when others then return null; end;
end;
$$;
revoke all on function public.request_ip() from public, anon, authenticated;

create or replace function public.touch_presence()
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return; end if;
  if exists (select 1 from public.presence where user_id = uid and last_seen > now() - interval '1 minute') then return; end if;
  insert into public.app_meta (key, value) values ('presence_started', now()) on conflict (key) do nothing;
  insert into public.presence (user_id, last_seen, ip) values (uid, now(), public.request_ip())
  on conflict (user_id) do update set last_seen = now(), ip = coalesce(excluded.ip, public.presence.ip)
  where public.presence.last_seen <= now() - interval '1 minute';
end;
$$;
revoke all on function public.touch_presence() from public, anon;
grant execute on function public.touch_presence() to authenticated;

-- 2. Admin-only account list (every account, staff included) -------------------------------------------
create or replace function public.admin_list_users(p_search text default null, p_limit integer default 10, p_offset integer default 0)
returns table (id uuid, display_name text, is_admin boolean, is_owner boolean, created_at timestamptz,
               last_active timestamptz, last_ip text, last_ip_seen timestamptz, signin_ip text, story_count integer)
language plpgsql security definer set search_path = public as $$
declare term text;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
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
           -- Supabase keeps the sign-in IP on auth.sessions; read it by name so a missing column just yields null.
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

-- 3. Second layer: nobody but the owner can change roles, whatever the table grants say ---------------
-- (schema.sql grants UPDATE on profiles to every signed-in user; re-running it would reopen that.
--  This trigger keeps roles locked even then. Direct SQL-editor / service-role work is unaffected.)
create or replace function public.guard_profile_roles()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- not an API request from a signed-in member
  if tg_op = 'INSERT' then
    if new.is_admin or new.is_owner then raise exception 'Roles can only be changed by the owner.'; end if;
  elsif new.is_admin is distinct from old.is_admin or new.is_owner is distinct from old.is_owner then
    if not (coalesce(current_setting('kfics.role_change', true), '') = 'on' and public.is_owner()) then
      raise exception 'Roles can only be changed by the owner.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_roles() from public, anon, authenticated;
drop trigger if exists profiles_guard_roles on public.profiles;
create trigger profiles_guard_roles before insert or update on public.profiles
for each row execute function public.guard_profile_roles();

-- admin_set_admin now flags its own change as the sanctioned path (and still requires the owner).
create or replace function public.admin_set_admin(p_user uuid, p_make_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare target record;
begin
  if not public.is_owner() then raise exception 'Only the owner can manage admins.'; end if;
  select id, display_name, is_owner into target from public.profiles where id = p_user;
  if not found then raise exception 'That account was not found.'; end if;
  if target.is_owner then raise exception 'The owner role cannot be changed here.'; end if;
  perform set_config('kfics.role_change', 'on', true);
  update public.profiles set is_admin = p_make_admin where id = p_user;
  perform set_config('kfics.role_change', 'off', true);
  perform public.log_admin_action(case when p_make_admin then 'add_admin' else 'remove_admin' end, (case when p_make_admin then 'Made ' else 'Removed admin from ' end) || target.display_name);
end;
$$;
revoke all on function public.admin_set_admin(uuid, boolean) from public, anon;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;

-- 4. Self-check: run in the SQL Editor any time:  select * from public.admin_security_check();
-- Every row should say ok = true. Anything false names exactly what to fix.
create or replace function public.admin_security_check()
returns table (check_name text, ok boolean, detail text)
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  select string_agg(c.relname, ', ') into v from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  check_name := 'Row-level security is on for every table'; ok := v is null; detail := coalesce('Missing on: ' || v, ''); return next;

  select string_agg(table_name || ':' || privilege_type, ', ') into v from information_schema.role_table_grants
    where grantee = 'anon' and table_schema = 'public' and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
  check_name := 'Signed-out visitors cannot write to any table'; ok := v is null; detail := coalesce('Found: ' || v, ''); return next;

  select string_agg(table_name || ':' || privilege_type, ', ') into v from information_schema.role_table_grants
    where grantee = 'authenticated' and table_schema = 'public' and table_name in ('admin_log', 'announcements', 'presence', 'app_meta', 'suggestions')
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE');
  check_name := 'Members cannot write to staff tables directly'; ok := v is null; detail := coalesce('Found: ' || v, 'Staff tables change only through admin functions'); return next;

  check_name := 'Members cannot edit their own role columns (grants)';
  ok := not (has_column_privilege('authenticated', 'public.profiles', 'is_admin', 'UPDATE') or has_column_privilege('authenticated', 'public.profiles', 'is_owner', 'UPDATE'));
  detail := case when ok then '' else 'Grants were reopened (re-running schema.sql does this). The trigger below still blocks it; re-run admin.sql to restore the grants.' end; return next;

  check_name := 'Role-guard trigger is installed and enabled';
  ok := exists (select 1 from pg_trigger where tgname = 'profiles_guard_roles' and tgrelid = 'public.profiles'::regclass and tgenabled <> 'D');
  detail := case when ok then '' else 'Run accounts.sql' end; return next;

  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.proname like 'admin\_%' or p.proname in ('touch_presence', 'log_admin_action', 'request_ip', 'guard_profile_roles'))
      and has_function_privilege('anon', p.oid, 'EXECUTE');
  check_name := 'Signed-out visitors cannot run admin functions'; ok := v is null; detail := coalesce('Executable by anon: ' || v, ''); return next;

  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('log_admin_action', 'request_ip', 'guard_profile_roles') and has_function_privilege('authenticated', p.oid, 'EXECUTE');
  check_name := 'Internal helper functions are not callable by members'; ok := v is null; detail := coalesce('Callable: ' || v, ''); return next;

  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'admin\_%' and p.proname <> 'admin_security_check' and p.prosrc !~ 'is_admin\(\)|is_owner\(\)';
  check_name := 'Every admin function checks the caller''s role'; ok := v is null; detail := coalesce('No role check in: ' || v, ''); return next;

  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'admin\_%' and not (p.prosecdef and exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%'));
  check_name := 'Admin functions run as definer with a fixed search_path'; ok := v is null; detail := coalesce('Check: ' || v, ''); return next;

  check_name := 'Only admins can read the admin log and presence data';
  ok := (select count(*) from pg_policies where schemaname = 'public' and tablename in ('admin_log', 'presence') and cmd = 'SELECT' and qual like '%is_admin%') = 2;
  detail := case when ok then '' else 'A SELECT policy on admin_log or presence is missing or not admin-only' end; return next;

  check_name := 'An owner account exists';
  ok := exists (select 1 from public.profiles where is_owner);
  detail := case when ok then '' else 'No owner yet: run the last block of admin.sql with your email' end; return next;
end;
$$;
revoke all on function public.admin_security_check() from public, anon, authenticated;   -- SQL Editor only
