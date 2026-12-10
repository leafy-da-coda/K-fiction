-- K-fics community chat and feature-scoped network/device bans.
-- Run after schema.sql, admin.sql, presence.sql, accounts.sql, inactive.sql,
-- suggestions.sql and reader_limits.sql. No Orbit token or service-role key is used.
-- IPs are personal data. Explain IP/device-token collection in the site privacy notice.
-- Device tokens identify a browser profile, not hardware; they can be reset or spoofed.

-- Remove the earlier draft's global ban guard if that draft was ever applied.
do $drop_old_global_guard$
declare t record;
begin
  for t in select tablename from pg_policies where schemaname = 'public' and policyname = 'kfics_site_access_ban_guard'
  loop execute format('drop policy if exists %I on public.%I', 'kfics_site_access_ban_guard', t.tablename); end loop;
end;
$drop_old_global_guard$;
do $drop_old_chat_policies$
begin
  if to_regclass('public.chat_messages') is not null then
    execute 'drop policy if exists "Community chat is publicly readable" on public.chat_messages';
    execute 'drop policy if exists "Signed-in members post as themselves" on public.chat_messages';
  end if;
  if to_regclass('public.chat_settings') is not null then
    execute 'drop policy if exists "Chat availability is publicly readable" on public.chat_settings';
  end if;
end;
$drop_old_chat_policies$;
drop function if exists public.is_chat_banned();
drop function if exists public.is_request_banned();

-- Parse the random device token from the standard Supabase X-Client-Info header.
create or replace function public.request_device_id()
returns text language plpgsql stable set search_path = public, pg_temp as $$
declare h jsonb; found_match text[];
begin
  begin h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then return null; end;
  if h is null then return null; end if;
  found_match := regexp_match(lower(coalesce(h->>'x-client-info', '')), 'device=([0-9a-f]{32})');
  return found_match[1];
end;
$$;
revoke all on function public.request_device_id() from public, anon, authenticated;

create table if not exists public.site_ip_bans (
  network cidr not null,
  scope text not null default 'all',
  reason text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.site_ip_bans add column if not exists scope text not null default 'all';
alter table public.site_ip_bans drop constraint if exists site_ip_bans_pkey;
alter table public.site_ip_bans drop constraint if exists site_ip_bans_scope_check;
alter table public.site_ip_bans add constraint site_ip_bans_scope_check check (scope in ('chat', 'writing', 'suggestions', 'all'));
alter table public.site_ip_bans add constraint site_ip_bans_pkey primary key (network, scope);
alter table public.site_ip_bans enable row level security;
revoke all on table public.site_ip_bans from public, anon, authenticated;

create table if not exists public.site_device_bans (
  device_id text not null check (device_id ~ '^[0-9a-f]{32}$'),
  scope text not null default 'all',
  user_id uuid references public.profiles(id) on delete set null,
  reason text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.site_device_bans add column if not exists scope text not null default 'all';
alter table public.site_device_bans drop constraint if exists site_device_bans_pkey;
alter table public.site_device_bans drop constraint if exists site_device_bans_scope_check;
alter table public.site_device_bans add constraint site_device_bans_scope_check check (scope in ('chat', 'writing', 'suggestions', 'all'));
alter table public.site_device_bans add constraint site_device_bans_pkey primary key (device_id, scope);
alter table public.site_device_bans enable row level security;
revoke all on table public.site_device_bans from public, anon, authenticated;

-- Device and latest-IP observations are admin-only. They are recorded when chat is used.
create table if not exists public.site_devices (
  device_id text not null check (device_id ~ '^[0-9a-f]{32}$'),
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_ip inet,
  last_seen timestamptz not null default now(),
  primary key (device_id, user_id)
);
create index if not exists site_devices_seen_idx on public.site_devices(last_seen desc);
alter table public.site_devices enable row level security;
revoke all on table public.site_devices from public, anon, authenticated;

create or replace function public.is_feature_banned(p_scope text)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_ip inet := public.request_ip(); v_device text := public.request_device_id();
begin
  if p_scope is null or p_scope not in ('chat', 'writing', 'suggestions', 'all') then
    raise exception 'Choose chat, writing, suggestions, or all.' using errcode = '22023';
  end if;
  -- Staff can always reach the admin tools and remove an accidental ban.
  if auth.uid() is not null and public.is_admin() then return false; end if;
  return
    (v_ip is not null and exists (select 1 from public.site_ip_bans b where b.scope in (p_scope, 'all') and v_ip <<= b.network))
    or (v_device is not null and exists (select 1 from public.site_device_bans b where b.scope in (p_scope, 'all') and b.device_id = v_device));
end;
$$;
revoke all on function public.is_feature_banned(text) from public;
grant execute on function public.is_feature_banned(text) to anon, authenticated;

create or replace function public.is_chat_banned()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_feature_banned('chat');
$$;
revoke all on function public.is_chat_banned() from public;
grant execute on function public.is_chat_banned() to anon, authenticated;

-- The writer remains readable to ordinary readers, but banned profiles cannot create or change stories/chapters.
drop policy if exists kfics_writing_ban_insert on public.stories;
drop policy if exists kfics_writing_ban_update on public.stories;
drop policy if exists kfics_writing_ban_delete on public.stories;
create policy kfics_writing_ban_insert on public.stories as restrictive for insert to authenticated
  with check (not public.is_feature_banned('writing'));
create policy kfics_writing_ban_update on public.stories as restrictive for update to authenticated
  using (not public.is_feature_banned('writing')) with check (not public.is_feature_banned('writing'));
create policy kfics_writing_ban_delete on public.stories as restrictive for delete to authenticated
  using (not public.is_feature_banned('writing'));

drop policy if exists kfics_writing_ban_insert on public.chapters;
drop policy if exists kfics_writing_ban_update on public.chapters;
drop policy if exists kfics_writing_ban_delete on public.chapters;
create policy kfics_writing_ban_insert on public.chapters as restrictive for insert to authenticated
  with check (not public.is_feature_banned('writing'));
create policy kfics_writing_ban_update on public.chapters as restrictive for update to authenticated
  using (not public.is_feature_banned('writing')) with check (not public.is_feature_banned('writing'));
create policy kfics_writing_ban_delete on public.chapters as restrictive for delete to authenticated
  using (not public.is_feature_banned('writing'));

-- Suggestions use SECURITY DEFINER RPCs, so add guards to their tables as well as the page-level check.
drop policy if exists kfics_suggestions_ban_guard on public.suggestions;
create policy kfics_suggestions_ban_guard on public.suggestions as restrictive for all to authenticated
  using (not public.is_feature_banned('suggestions')) with check (not public.is_feature_banned('suggestions'));
drop policy if exists kfics_suggestion_votes_ban_guard on public.suggestion_votes;
create policy kfics_suggestion_votes_ban_guard on public.suggestion_votes as restrictive for all to authenticated
  using (not public.is_feature_banned('suggestions')) with check (not public.is_feature_banned('suggestions'));

-- Chat tables are created after the shared feature-check function.
create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 1000),
  created_at timestamptz not null default now(),
  device_id text
);
alter table public.chat_messages add column if not exists device_id text;
create index if not exists chat_messages_created_idx on public.chat_messages(id desc);
create index if not exists chat_messages_user_idx on public.chat_messages(user_id, id desc);

create table if not exists public.chat_settings (
  id integer primary key default 1 check (id = 1),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
insert into public.chat_settings (id, enabled) values (1, true) on conflict (id) do nothing;
alter table public.chat_settings enable row level security;
revoke all on table public.chat_settings from public, anon, authenticated;
grant select on public.chat_settings to anon, authenticated;
drop policy if exists "Chat availability is publicly readable" on public.chat_settings;
create policy "Chat availability is publicly readable" on public.chat_settings
for select to anon, authenticated using (not public.is_feature_banned('chat'));

alter table public.chat_messages enable row level security;
revoke all on table public.chat_messages from public, anon, authenticated;
grant select (id, user_id, content, created_at) on public.chat_messages to anon, authenticated;
grant insert (user_id, content) on public.chat_messages to authenticated;
grant usage, select on sequence public.chat_messages_id_seq to authenticated;
drop policy if exists "Community chat is publicly readable" on public.chat_messages;
create policy "Community chat is publicly readable" on public.chat_messages
for select to anon, authenticated using (not public.is_feature_banned('chat'));
drop policy if exists "Signed-in members post as themselves" on public.chat_messages;
create policy "Signed-in members post as themselves" on public.chat_messages
for insert to authenticated with check (user_id = (select auth.uid()) and not public.is_feature_banned('chat'));

create or replace function public.enforce_chat_post_rate_limit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_recent timestamptz; v_enabled boolean; v_device text; v_ip inet;
begin
  if auth.uid() is null or new.user_id is distinct from auth.uid() then
    raise exception 'Sign in to send a message as yourself.' using errcode = '42501';
  end if;
  if public.is_feature_banned('chat') then raise exception 'This network or device is blocked from chat.' using errcode = '42501'; end if;
  select enabled into v_enabled from public.chat_settings where id = 1;
  if not coalesce(v_enabled, false) then raise exception 'Chat posting is paused by a site admin.' using errcode = '42501'; end if;
  if char_length(btrim(new.content)) < 1 or char_length(new.content) > 1000 then raise exception 'Messages must contain 1–1,000 characters.' using errcode = '22023'; end if;
  v_device := public.request_device_id(); v_ip := public.request_ip(); new.device_id := v_device;
  if v_device is not null then
    insert into public.site_devices(device_id, user_id, last_ip, last_seen) values (v_device, new.user_id, v_ip, now())
    on conflict (device_id, user_id) do update set last_ip = coalesce(excluded.last_ip, public.site_devices.last_ip), last_seen = now();
  end if;
  perform pg_advisory_xact_lock(0, hashtext(new.user_id::text));
  select created_at into v_recent from public.chat_messages where user_id = new.user_id order by id desc limit 1;
  if v_recent is not null and v_recent > now() - interval '2 seconds' then raise exception 'Please wait two seconds between chat messages.' using errcode = '22023'; end if;
  return new;
end;
$$;
revoke all on function public.enforce_chat_post_rate_limit() from public, anon, authenticated;
drop trigger if exists chat_messages_rate_limit on public.chat_messages;
create trigger chat_messages_rate_limit before insert on public.chat_messages for each row execute function public.enforce_chat_post_rate_limit();

create table if not exists public.chat_reports (
  id bigint generated always as identity primary key,
  message_id bigint references public.chat_messages(id) on delete set null,
  reporter_id uuid references public.profiles(id) on delete set null,
  reported_user_id uuid references public.profiles(id) on delete set null,
  message_content text not null,
  reason text not null check (reason in ('spam', 'harassment', 'inappropriate', 'other')),
  created_at timestamptz not null default now(), resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null
);
create unique index if not exists chat_reports_reporter_message_unique on public.chat_reports(reporter_id, message_id) where message_id is not null;
create index if not exists chat_reports_open_idx on public.chat_reports(created_at) where resolved_at is null;
alter table public.chat_reports enable row level security;
revoke all on table public.chat_reports from public, anon, authenticated;

create or replace function public.submit_chat_report(p_message_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_author uuid; v_content text; v_recent_reports integer;
begin
  if auth.uid() is null then raise exception 'Sign in to report a message.' using errcode = '42501'; end if;
  if public.is_feature_banned('chat') then raise exception 'This network or device is blocked from chat.' using errcode = '42501'; end if;
  if p_reason not in ('spam', 'harassment', 'inappropriate', 'other') then raise exception 'Choose a valid report reason.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(1, hashtext(auth.uid()::text));
  select count(*) into v_recent_reports from public.chat_reports where reporter_id = auth.uid() and created_at > now() - interval '1 hour';
  if v_recent_reports >= 10 then raise exception 'You have reached the hourly report limit.' using errcode = '22023'; end if;
  select user_id, content into v_author, v_content from public.chat_messages where id = p_message_id;
  if not found then raise exception 'That message is no longer available.'; end if;
  if v_author = auth.uid() then raise exception 'You cannot report your own message.'; end if;
  insert into public.chat_reports(message_id, reporter_id, reported_user_id, message_content, reason) values (p_message_id, auth.uid(), v_author, v_content, p_reason);
exception when unique_violation then raise exception 'You have already reported that message.' using errcode = '23505';
end;
$$;
revoke all on function public.submit_chat_report(bigint, text) from public, anon;
grant execute on function public.submit_chat_report(bigint, text) to authenticated;

create or replace function public.admin_set_chat_enabled(p_enabled boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  if p_enabled is null then raise exception 'Choose whether chat is enabled.' using errcode = '22023'; end if;
  update public.chat_settings set enabled = p_enabled, updated_at = now(), updated_by = auth.uid() where id = 1;
  if not found then raise exception 'Chat settings are missing. Re-run chat.sql.'; end if;
  perform public.log_admin_action('chat_toggle', case when p_enabled then 'Enabled community chat posting.' else 'Disabled community chat posting.' end);
end;
$$;
revoke all on function public.admin_set_chat_enabled(boolean) from public, anon;
grant execute on function public.admin_set_chat_enabled(boolean) to authenticated;

-- Replace signatures from the first un-applied draft if the migration was tested manually.
drop function if exists public.admin_set_site_network_ban(text, boolean, text);
drop function if exists public.admin_set_site_device_ban(text, boolean, text);
drop function if exists public.admin_remove_site_ban(text, text);
drop function if exists public.admin_list_site_bans();
drop function if exists public.admin_list_site_devices();
drop function if exists public.admin_set_site_network_ban(text, text, boolean, text);
drop function if exists public.admin_set_site_device_ban(text, text, boolean, text);
drop function if exists public.admin_remove_site_ban(text, text, text);

create function public.admin_set_site_network_ban(p_network text, p_scope text, p_banned boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_network cidr;
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  if p_banned is null or p_scope is null or p_scope not in ('chat', 'writing', 'suggestions', 'all') or nullif(btrim(coalesce(p_network, '')), '') is null then
    raise exception 'Enter an IP/network and choose a feature scope.' using errcode = '22023';
  end if;
  begin v_network := btrim(p_network)::cidr;
  exception when others then raise exception 'Enter a valid IP address or CIDR network.' using errcode = '22023'; end;
  if p_banned then
    if (family(v_network) = 4 and masklen(v_network) < 24) or (family(v_network) = 6 and masklen(v_network) < 48) then
      raise exception 'For safety, IPv4 networks must be /24 or narrower and IPv6 networks must be /48 or narrower.' using errcode = '22023';
    end if;
    insert into public.site_ip_bans(network, scope, reason, created_by) values (v_network, p_scope, left(coalesce(btrim(p_reason), ''), 200), auth.uid())
    on conflict (network, scope) do update set reason = excluded.reason, created_by = excluded.created_by, created_at = now();
    perform public.log_admin_action('site_network_ban', format('Blocked IP/network %s from %s.', v_network, p_scope));
  else
    delete from public.site_ip_bans where network = v_network and scope = p_scope;
    perform public.log_admin_action('site_network_unban', format('Removed %s ban for IP/network %s.', p_scope, v_network));
  end if;
end;
$$;
revoke all on function public.admin_set_site_network_ban(text, text, boolean, text) from public, anon;
grant execute on function public.admin_set_site_network_ban(text, text, boolean, text) to authenticated;

create function public.admin_set_site_device_ban(p_device_id text, p_scope text, p_banned boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_device text := lower(btrim(coalesce(p_device_id, ''))); v_user uuid;
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  if v_device !~ '^[0-9a-f]{32}$' or p_scope is null or p_scope not in ('chat', 'writing', 'suggestions', 'all') or p_banned is null then
    raise exception 'Enter a valid 32-character device token and choose a feature scope.' using errcode = '22023';
  end if;
  if p_banned then
    select d.user_id into v_user from public.site_devices d where d.device_id = v_device order by d.last_seen desc limit 1;
    insert into public.site_device_bans(device_id, scope, user_id, reason, created_by) values (v_device, p_scope, v_user, left(coalesce(btrim(p_reason), ''), 200), auth.uid())
    on conflict (device_id, scope) do update set user_id = excluded.user_id, reason = excluded.reason, created_by = excluded.created_by, created_at = now();
    perform public.log_admin_action('site_device_ban', format('Blocked browser-profile device token %s from %s.', v_device, p_scope));
  else
    delete from public.site_device_bans where device_id = v_device and scope = p_scope;
    perform public.log_admin_action('site_device_unban', format('Removed %s ban for device token %s.', p_scope, v_device));
  end if;
end;
$$;
revoke all on function public.admin_set_site_device_ban(text, text, boolean, text) from public, anon;
grant execute on function public.admin_set_site_device_ban(text, text, boolean, text) to authenticated;

create function public.admin_list_site_bans()
returns table (ban_type text, target text, scope text, details text, created_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    select q.ban_type,
           case when q.ban_type = 'network' and not public.is_owner() then null::text else q.target end,
           q.scope,
           case when q.ban_type = 'network' and not public.is_owner() then 'IP/network ban details hidden'::text else q.details end,
           q.created_at from (
      select 'network'::text as ban_type, b.network::text as target, b.scope, coalesce(nullif(b.reason, ''), 'IP/network ban') as details, b.created_at
        from public.site_ip_bans b
      union all
      select 'device'::text, b.device_id, b.scope,
             coalesce(nullif(b.reason, ''), 'Device ban') || case when p.display_name is null then '' else ' · ' || p.display_name end,
             b.created_at
        from public.site_device_bans b left join public.profiles p on p.id = b.user_id
    ) q order by q.created_at desc limit 500;
end;
$$;
revoke all on function public.admin_list_site_bans() from public, anon;
grant execute on function public.admin_list_site_bans() to authenticated;

create function public.admin_list_site_devices()
returns table (device_id text, user_id uuid, display_name text, last_seen timestamptz, last_ip text, banned_scopes text)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query
    select d.device_id, d.user_id, coalesce(p.display_name, 'Deleted account'), d.last_seen,
           case when public.is_owner() then host(d.last_ip) else null::text end,
           coalesce((select string_agg(b.scope, ', ' order by b.scope) from public.site_device_bans b where b.device_id = d.device_id), '')
      from public.site_devices d left join public.profiles p on p.id = d.user_id order by d.last_seen desc limit 100;
end;
$$;
revoke all on function public.admin_list_site_devices() from public, anon;
grant execute on function public.admin_list_site_devices() to authenticated;

create function public.admin_remove_site_ban(p_ban_type text, p_target text, p_scope text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  if p_ban_type = 'network' then perform public.admin_set_site_network_ban(p_target, p_scope, false, null);
  elsif p_ban_type = 'device' then perform public.admin_set_site_device_ban(p_target, p_scope, false, null);
  else raise exception 'Choose a network or device ban.' using errcode = '22023'; end if;
end;
$$;
revoke all on function public.admin_remove_site_ban(text, text, text) from public, anon;
grant execute on function public.admin_remove_site_ban(text, text, text) to authenticated;

create or replace function public.admin_list_chat_reports()
returns table (report_id bigint, message_id bigint, reporter_name text, author_name text, reason text, message_content text, reported_at timestamptz)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  return query select r.id, r.message_id, coalesce(reporter.display_name, 'Deleted account'), coalesce(author.display_name, 'Deleted account'), r.reason, r.message_content, r.created_at
    from public.chat_reports r left join public.profiles reporter on reporter.id = r.reporter_id left join public.profiles author on author.id = r.reported_user_id
   where r.resolved_at is null order by r.created_at asc limit 100;
end;
$$;
revoke all on function public.admin_list_chat_reports() from public, anon;
grant execute on function public.admin_list_chat_reports() to authenticated;

create or replace function public.admin_review_chat_report(p_report_id bigint, p_remove_message boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_message_id bigint;
begin
  if not public.is_admin() then raise exception 'Admins only.' using errcode = '42501'; end if;
  select message_id into v_message_id from public.chat_reports where id = p_report_id and resolved_at is null for update;
  if not found then raise exception 'That open report was not found.'; end if;
  if coalesce(p_remove_message, false) and v_message_id is not null then delete from public.chat_messages where id = v_message_id; end if;
  update public.chat_reports set resolved_at = now(), resolved_by = auth.uid() where id = p_report_id;
  perform public.log_admin_action('chat_report_review', format('Reviewed chat report %s; %s.', p_report_id, case when coalesce(p_remove_message, false) then 'message removed' else 'report dismissed' end));
end;
$$;
revoke all on function public.admin_review_chat_report(bigint, boolean) from public, anon;
grant execute on function public.admin_review_chat_report(bigint, boolean) to authenticated;

-- SECURITY DEFINER suggestion RPCs bypass RLS, so reject banned feature scopes here too.
create or replace function public.submit_suggestion(p_category text, p_message text)
returns integer language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); msg text := trim(coalesce(p_message, '')); nm text; new_id integer;
begin
  if uid is null then raise exception 'Sign in to send a suggestion.'; end if;
  if public.is_feature_banned('suggestions') then raise exception 'This network or device is blocked from suggestions.' using errcode = '42501'; end if;
  if p_category is null or p_category not in ('feature', 'bug', 'stories', 'other') then raise exception 'Choose a category.'; end if;
  if char_length(msg) < 10 then raise exception 'Please write at least 10 characters.'; end if;
  if char_length(msg) > 2000 then raise exception 'Please keep it under 2000 characters.'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text), 0);
  if (select count(*) from public.suggestions where user_id = uid and created_at > now() - interval '24 hours') >= 5 then raise exception 'You have sent 5 suggestions in the last 24 hours. Please try again later.'; end if;
  if exists (select 1 from public.suggestions where user_id = uid and message = msg and created_at > now() - interval '24 hours') then raise exception 'You already sent that suggestion.'; end if;
  select display_name into nm from public.profiles where id = uid;
  insert into public.suggestions (user_id, author_name, category, message) values (uid, coalesce(nm, 'member'), p_category, msg) returning id into new_id;
  return new_id;
end;
$$;
revoke all on function public.submit_suggestion(text, text) from public, anon;
grant execute on function public.submit_suggestion(text, text) to authenticated;

create or replace function public.community_suggestions(p_limit integer default 100, p_offset integer default 0)
returns table (id integer, category text, message text, status text, created_at timestamptz, likes bigint, dislikes bigint, my_vote text)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in to view community suggestions.'; end if;
  if public.is_feature_banned('suggestions') then raise exception 'This network or device is blocked from suggestions.' using errcode = '42501'; end if;
  return query select s.id, s.category, s.message, s.status, s.created_at,
    count(v.user_id) filter (where v.vote = 'like'), count(v.user_id) filter (where v.vote = 'dislike'),
    case when s.user_id = auth.uid() then 'own' else (select mine.vote from public.suggestion_votes mine where mine.suggestion_id = s.id and mine.user_id = auth.uid()) end
  from public.suggestions s left join public.suggestion_votes v on v.suggestion_id = s.id
  group by s.id order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 100), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.community_suggestions(integer, integer) from public, anon;
grant execute on function public.community_suggestions(integer, integer) to authenticated;

create or replace function public.vote_suggestion(p_id integer, p_vote text)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to vote on a suggestion.'; end if;
  if public.is_feature_banned('suggestions') then raise exception 'This network or device is blocked from suggestions.' using errcode = '42501'; end if;
  if p_vote is not null and p_vote not in ('like', 'dislike') then raise exception 'Choose like or dislike.'; end if;
  if not exists (select 1 from public.suggestions where id = p_id) then raise exception 'That suggestion no longer exists.'; end if;
  if exists (select 1 from public.suggestions where id = p_id and user_id = uid) then raise exception 'You cannot vote on your own suggestion.'; end if;
  if p_vote is null then delete from public.suggestion_votes where suggestion_id = p_id and user_id = uid;
  else insert into public.suggestion_votes (suggestion_id, user_id, vote) values (p_id, uid, p_vote) on conflict (suggestion_id, user_id) do update set vote = excluded.vote;
  end if;
end;
$$;
revoke all on function public.vote_suggestion(integer, text) from public, anon;
grant execute on function public.vote_suggestion(integer, text) to authenticated;
