-- K-fics Overwrite/Creator security migration.
-- Apply after schema.sql, admin.sql, accounts.sql, social_features.sql,
-- book_reader_features.sql, story_collaboration.sql,
-- avatar_emoji_remove_ai_generator.sql, profile_avatar_animation.sql,
-- profile_cover_customization.sql, and drafts_polls_remove_r18.sql.
-- This migration is additive. No API/RPC is provided to grant Creator.
-- To grant Creator manually, run in Supabase Dashboard > SQL Editor (not the public API):
--   UPDATE public.profiles SET is_creator = true WHERE id = '<your-auth-user-uuid>'::uuid;
-- Revoke Creator in the same trusted SQL Editor with is_creator = false.

begin;

-- Creator, like admin/owner, is a protected server-controlled profile role.
alter table public.profiles add column if not exists is_creator boolean not null default false;
create unique index if not exists profiles_single_creator_idx on public.profiles ((1)) where is_creator;

create or replace function public.guard_profile_roles()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  -- SQL Editor/service context has no authenticated end-user uid; trusted manual
  -- administration can set Creator there. Authenticated API requests cannot.
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    if new.is_admin or new.is_owner or new.is_creator then
      raise exception 'Roles can only be changed by trusted administration.' using errcode = '42501';
    end if;
  elsif new.is_admin is distinct from old.is_admin
     or new.is_owner is distinct from old.is_owner
     or new.is_creator is distinct from old.is_creator then
    if not (coalesce(current_setting('kfics.role_change', true), '') = 'on' and public.is_owner()) then
      raise exception 'Roles can only be changed by trusted administration.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_profile_roles() from public, anon, authenticated;
drop trigger if exists profiles_guard_roles on public.profiles;
create trigger profiles_guard_roles before insert or update on public.profiles
for each row execute function public.guard_profile_roles();

-- A single, permanent record identifies the first eligible authenticated claimant.
-- The PK/check constraint ensure exactly one possible row; ON CONFLICT below
-- serializes concurrent first claims. Revoking Overwrite never deletes this row.
create table if not exists public.kfics_overwrite_claim (
  singleton boolean primary key default true check (singleton),
  claimed_by uuid not null references public.profiles(id) on delete restrict,
  claimed_at timestamptz not null default now(),
  revoked boolean not null default false
);
alter table public.kfics_overwrite_claim add column if not exists revoked boolean not null default false;
alter table public.kfics_overwrite_claim enable row level security;
revoke all on public.kfics_overwrite_claim from public, anon, authenticated;
drop policy if exists kfics_overwrite_claim_no_client_access on public.kfics_overwrite_claim;

-- Private audit trail: intentionally records action/target only, never IP/session data.
create table if not exists public.kfics_overwrite_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (char_length(action) between 1 and 48),
  target_id text not null default '',
  created_at timestamptz not null default now()
);
alter table public.kfics_overwrite_audit enable row level security;
revoke all on public.kfics_overwrite_audit from public, anon, authenticated;
drop policy if exists kfics_overwrite_audit_no_client_access on public.kfics_overwrite_audit;

create or replace function public.kfics_overwrite_audit_write(p_action text, p_target text default '')
returns void language plpgsql security definer set search_path = public
as $$
begin
  insert into public.kfics_overwrite_audit(actor_id, action, target_id)
  values (auth.uid(), left(coalesce(p_action, ''), 48), left(coalesce(p_target, ''), 120));
end;
$$;
revoke all on function public.kfics_overwrite_audit_write(text, text) from public, anon, authenticated;

-- Canonical authorization predicate shared by every Overwrite data RPC.
-- Creator is independently authorized; an active claimant is allowed unless they
-- are an ordinary non-owner admin. Owners are deliberately not excluded.
create or replace function public.kfics_overwrite_has_access()
returns boolean language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null and (
    exists(select 1 from public.profiles p where p.id = auth.uid() and p.is_creator)
    or exists(select 1 from public.kfics_overwrite_claim c join public.profiles p on p.id = c.claimed_by
      where c.singleton and not c.revoked and c.claimed_by = auth.uid() and not (p.is_admin and not p.is_owner))
  );
$$;
revoke all on function public.kfics_overwrite_has_access() from public, anon, authenticated;

-- Safe status payload: only four booleans. Ordinary admins (non-owners) cannot
-- claim or use a historical claim; owners may claim, while Creator remains separate.
create or replace function public.kfics_overwrite_status()
returns table(can_open_editor boolean, is_overwriter boolean, is_creator boolean, claimed boolean)
language plpgsql stable security definer set search_path = public
as $$
declare uid uuid := auth.uid(); admin_role boolean := false; creator_role boolean := false; claim_holder boolean := false;
begin
  if uid is not null then
    select coalesce(p.is_admin and not p.is_owner, false), coalesce(p.is_creator, false)
      into admin_role, creator_role from public.profiles p where p.id = uid;
    select exists(select 1 from public.kfics_overwrite_claim c join public.profiles p on p.id = c.claimed_by
      where c.singleton and c.claimed_by = uid and not c.revoked and not (p.is_admin and not p.is_owner))
      into claim_holder;
  end if;
  return query select
    (creator_role or (not admin_role and claim_holder)),
    (not admin_role and not creator_role and claim_holder),
    creator_role,
    exists(select 1 from public.kfics_overwrite_claim c where c.singleton);
end;
$$;
revoke all on function public.kfics_overwrite_status() from public, anon;
grant execute on function public.kfics_overwrite_status() to authenticated;

-- Atomic first authenticated Discover participant claim. Ordinary non-owner admins
-- and Creator are ineligible; owners may claim. The singleton arbitrates concurrent calls.
create or replace function public.kfics_claim_overwrite()
returns boolean language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); admin_role boolean; creator_role boolean; holder uuid;
begin
  if uid is null then raise exception 'Sign in required.' using errcode = '42501'; end if;
  select coalesce(p.is_admin and not p.is_owner, false), coalesce(p.is_creator, false)
    into admin_role, creator_role from public.profiles p where p.id = uid;
  if not found then raise exception 'Profile not found.' using errcode = '42501'; end if;
  if admin_role or creator_role then raise exception 'This account is not eligible to claim Overwrite.' using errcode = '42501'; end if;
  insert into public.kfics_overwrite_claim(singleton, claimed_by) values (true, uid)
    on conflict (singleton) do nothing;
  select claimed_by into holder from public.kfics_overwrite_claim where singleton = true and not revoked;
  if holder is distinct from uid then raise exception 'Overwrite has already been claimed.' using errcode = '42501'; end if;
  perform public.kfics_overwrite_audit_write('claim_overwrite', uid::text);
  return true;
end;
$$;
revoke all on function public.kfics_claim_overwrite() from public, anon;
grant execute on function public.kfics_claim_overwrite() to authenticated;

-- Only a manually designated Creator may revoke the original claimant. Keep the
-- singleton row, preserving the one-time claim permanently; revocation disables access.
create or replace function public.kfics_creator_revoke_overwrite()
returns boolean language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); changed integer;
begin
  if uid is null or not exists(select 1 from public.profiles p where p.id = uid and p.is_creator) then
    raise exception 'Creator access required.' using errcode = '42501';
  end if;
  update public.kfics_overwrite_claim set revoked = true
    where singleton = true and not revoked;
  get diagnostics changed = row_count;
  -- The original claimant remains recorded; the revoked flag preserves the one-time claim.
  if changed > 0 then perform public.kfics_overwrite_audit_write('revoke_overwrite', 'claim_revoked'); end if;
  return changed > 0;
end;
$$;
revoke all on function public.kfics_creator_revoke_overwrite() from public, anon;
grant execute on function public.kfics_creator_revoke_overwrite() to authenticated;

-- Comment moderation is restricted on every invocation to public, published,
-- non-R18 books (not quizzes, polls, drafts, or legacy R18 material).
create or replace function public.kfics_overwrite_list_comments(p_search text default '', p_limit integer default 50, p_offset integer default 0)
returns table(id bigint, story_id integer, story_title text, username text, body text, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
declare term text := left(btrim(coalesce(p_search,'')),100);
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;
  return query select c.id,c.story_id,s.title::text,c.username,c.body,c.created_at,c.updated_at from public.story_comments c
    join public.stories s on s.id=c.story_id where s.status='published' and s.age_label<>'R18' and s.content_type='book'
      and (term='' or position(lower(term) in lower(c.body))>0 or position(lower(term) in lower(c.username))>0 or position(lower(term) in lower(s.title))>0)
    order by c.created_at desc,c.id desc
    limit greatest(1,least(coalesce(p_limit,50),100)) offset greatest(0,least(coalesce(p_offset,0),100000));
end;
$$;

create or replace function public.kfics_overwrite_edit_comment(p_comment_id bigint, p_body text)
returns boolean language plpgsql security definer set search_path = public
as $$
declare sid integer; new_body text := btrim(coalesce(p_body,'')); changed integer;
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501'; end if;
  if p_comment_id is null or char_length(new_body) not between 1 and 2000 then raise exception 'Comment body must be 1–2000 characters.' using errcode = '22023'; end if;
  select c.story_id into sid from public.story_comments c where c.id=p_comment_id;
  if not found or not exists(select 1 from public.stories s where s.id=sid and s.status='published' and s.age_label<>'R18' and s.content_type='book') then
    raise exception 'Eligible public-book comment not found.' using errcode = '42501'; end if;
  update public.story_comments set body=new_body where id=p_comment_id;
  get diagnostics changed = row_count;
  if changed > 0 then perform public.kfics_overwrite_audit_write('edit_comment', p_comment_id::text); end if;
  return changed > 0;
end;
$$;

create or replace function public.kfics_overwrite_delete_comment(p_comment_id bigint)
returns boolean language plpgsql security definer set search_path = public
as $$
declare sid integer; changed integer;
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501'; end if;
  if p_comment_id is null then raise exception 'Comment id required.' using errcode = '22023'; end if;
  select c.story_id into sid from public.story_comments c where c.id=p_comment_id;
  if not found or not exists(select 1 from public.stories s where s.id=sid and s.status='published' and s.age_label<>'R18' and s.content_type='book') then
    raise exception 'Eligible public-book comment not found.' using errcode = '42501'; end if;
  delete from public.story_comments where id=p_comment_id;
  get diagnostics changed = row_count;
  if changed > 0 then perform public.kfics_overwrite_audit_write('delete_comment', p_comment_id::text); end if;
  return changed > 0;
end;
$$;

-- Bounded public profile listing; never selects private auth data or role values.
create or replace function public.kfics_overwrite_search_profiles(p_query text default '', p_limit integer default 50)
returns table(id uuid, username text, display_name text, avatar_path text, avatar_emoji text, avatar_design jsonb, avatar_animation jsonb)
language plpgsql stable security definer set search_path = public
as $$
declare term text := left(btrim(coalesce(p_query,'')),80);
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501'; end if;
  return query select p.id,p.username,p.display_name,p.avatar_path,p.avatar_emoji,p.avatar_design,p.avatar_animation
    from public.profiles p where coalesce(p.is_creator,false)=false
      and (term='' or position(lower(term) in lower(p.display_name))>0
        or position(lower(term) in lower(coalesce(p.username,'')))>0)
    order by p.created_at desc,p.id limit greatest(1,least(coalesce(p_limit,50),100));
end;
$$;

create or replace function public.kfics_overwrite_reset_avatar(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare changed integer;
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501'; end if;
  if p_user_id is null then raise exception 'Profile id required.' using errcode = '22023'; end if;
  update public.profiles set avatar_path=null,avatar_emoji=null,avatar_design=null,avatar_animation=null
    where id=p_user_id and not is_creator;
  get diagnostics changed = row_count;
  if changed > 0 then perform public.kfics_overwrite_audit_write('reset_avatar',p_user_id::text); end if;
  return changed > 0;
end;
$$;

-- Allowlisted ordinary-book operations. These only enumerate/update public, published,
-- non-R18 books, and never return drafts, R18 rows, quizzes, polls, or account data.
create or replace function public.kfics_overwrite_list_stories(p_query text default '', p_limit integer default 50, p_offset integer default 0)
returns table(id integer, title text, summary text, genre text, username text, updated_at timestamptz)
language plpgsql stable security definer set search_path = public
as $$
declare term text := left(btrim(coalesce(p_query,'')),100);
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode='42501'; end if;
  return query select s.id,s.title::text,s.summary,s.genre::text,p.username,s.updated_at from public.stories s
    join public.profiles p on p.id=s.author_id
    where s.status='published' and s.age_label<>'R18' and s.content_type='book'
      and (term='' or position(lower(term) in lower(s.title))>0 or position(lower(term) in lower(s.summary))>0
        or position(lower(term) in lower(p.username))>0 or position(lower(term) in lower(p.display_name))>0)
    order by s.updated_at desc,s.id limit greatest(1,least(coalesce(p_limit,50),100)) offset greatest(0,least(coalesce(p_offset,0),100000));
end;
$$;

create or replace function public.kfics_overwrite_update_story(p_story_id integer, p_title text, p_summary text, p_genre text)
returns boolean language plpgsql security definer set search_path = public
as $$
declare title_value text:=btrim(coalesce(p_title,'')); summary_value text:=btrim(coalesce(p_summary,'')); genre_value text:=btrim(coalesce(p_genre,'')); changed integer;
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode='42501'; end if;
  if p_story_id is null or char_length(title_value) not between 1 and 160 or char_length(summary_value) not between 1 and 3000
    or char_length(genre_value) not between 1 and 48 then raise exception 'Book fields exceed allowed bounds.' using errcode='22023'; end if;
  update public.stories set title=title_value,summary=summary_value,genre=genre_value
    where id=p_story_id and status='published' and age_label<>'R18' and content_type='book';
  get diagnostics changed=row_count;
  if changed>0 then perform public.kfics_overwrite_audit_write('edit_public_book',p_story_id::text); end if;
  return changed>0;
end;
$$;

create or replace function public.kfics_overwrite_hide_story(p_story_id integer)
returns boolean language plpgsql security definer set search_path = public
as $$
declare changed integer;
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode='42501'; end if;
  if p_story_id is null then raise exception 'Book id required.' using errcode='22023'; end if;
  update public.stories set status='draft'
    where id=p_story_id and status='published' and age_label<>'R18' and content_type='book';
  get diagnostics changed=row_count;
  if changed>0 then perform public.kfics_overwrite_audit_write('hide_public_book',p_story_id::text); end if;
  return changed>0;
end;
$$;

-- Existing announcements are public rows; insertion is the publication action.
-- Parameters are constrained to plain text and same-site relative link paths.
create or replace function public.kfics_overwrite_post_announcement(p_title text, p_body text, p_link_path text default null, p_link_label text default null)
returns integer language plpgsql security definer set search_path = public
as $$
declare new_id integer; title_value text := btrim(coalesce(p_title,'')); body_value text := btrim(coalesce(p_body,'')); path_value text := nullif(btrim(coalesce(p_link_path,'')),''); label_value text := nullif(btrim(coalesce(p_link_label,'')),'');
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501'; end if;
  if char_length(title_value) not between 1 and 120 or char_length(body_value) not between 1 and 2000
    or (path_value is not null and (char_length(path_value)>300 or path_value !~ '^/[A-Za-z0-9/_#?=&.-]*$' or path_value like '//%'))
    or (label_value is not null and char_length(label_value)>40) then raise exception 'Announcement fields exceed allowed bounds.' using errcode = '22023'; end if;
  insert into public.announcements(title,body,link_path,link_label,created_by)
    values(title_value,body_value,path_value,label_value,auth.uid()) returning id into new_id;
  perform public.kfics_overwrite_audit_write('publish_announcement',new_id::text);
  return new_id;
end;
$$;

create or replace function public.kfics_overwrite_delete_announcement(p_id integer)
returns boolean language plpgsql security definer set search_path = public
as $$
declare changed integer;
begin
  if not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501'; end if;
  if p_id is null then raise exception 'Announcement id required.' using errcode = '22023'; end if;
  delete from public.announcements where id=p_id;
  get diagnostics changed = row_count;
  if changed > 0 then perform public.kfics_overwrite_audit_write('delete_announcement',p_id::text); end if;
  return changed > 0;
end;
$$;

-- Explicit function ACLs close PostgreSQL's default PUBLIC EXECUTE exposure.
revoke all on function public.kfics_overwrite_list_comments(text,integer,integer),
  public.kfics_overwrite_edit_comment(bigint,text), public.kfics_overwrite_delete_comment(bigint),
  public.kfics_overwrite_search_profiles(text,integer), public.kfics_overwrite_reset_avatar(uuid),
  public.kfics_overwrite_post_announcement(text,text,text,text), public.kfics_overwrite_delete_announcement(integer),
  public.kfics_overwrite_list_stories(text,integer,integer), public.kfics_overwrite_update_story(integer,text,text,text),
  public.kfics_overwrite_hide_story(integer)
  from public, anon;
revoke all on function public.kfics_overwrite_list_comments(text,integer,integer),
  public.kfics_overwrite_edit_comment(bigint,text), public.kfics_overwrite_delete_comment(bigint),
  public.kfics_overwrite_search_profiles(text,integer), public.kfics_overwrite_reset_avatar(uuid),
  public.kfics_overwrite_post_announcement(text,text,text,text), public.kfics_overwrite_delete_announcement(integer),
  public.kfics_overwrite_list_stories(text,integer,integer), public.kfics_overwrite_update_story(integer,text,text,text),
  public.kfics_overwrite_hide_story(integer)
  from authenticated;
grant execute on function public.kfics_overwrite_list_comments(text,integer,integer),
  public.kfics_overwrite_edit_comment(bigint,text), public.kfics_overwrite_delete_comment(bigint),
  public.kfics_overwrite_search_profiles(text,integer), public.kfics_overwrite_reset_avatar(uuid),
  public.kfics_overwrite_post_announcement(text,text,text,text), public.kfics_overwrite_delete_announcement(integer),
  public.kfics_overwrite_list_stories(text,integer,integer), public.kfics_overwrite_update_story(integer,text,text,text),
  public.kfics_overwrite_hide_story(integer)
  to authenticated;

commit;
