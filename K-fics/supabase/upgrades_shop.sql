-- K-fics XP upgrades: server-priced, single-purchase unlocks and chapter media gate.
begin;

alter table public.kfics_xp_ledger drop constraint if exists kfics_xp_ledger_event_type_check;
alter table public.kfics_xp_ledger add constraint kfics_xp_ledger_event_type_check
  check (event_type in ('book_publish','chapter_publish','overwrite_adjust','owner_adjust','admin_adjust','xp_purchase','overwrite_adjust_reversal'));

create table if not exists public.kfics_xp_unlocks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  upgrade_key text not null check (upgrade_key in ('chapter_images','font_colors','extra_fonts','text_effects','clock')),
  purchased_at timestamptz not null default now(),
  primary key (user_id, upgrade_key)
);
alter table public.kfics_xp_unlocks enable row level security;
revoke all on public.kfics_xp_unlocks from public, anon, authenticated;
drop policy if exists kfics_xp_unlocks_private on public.kfics_xp_unlocks;
create policy kfics_xp_unlocks_private on public.kfics_xp_unlocks for all to anon, authenticated using (false) with check (false);

create or replace function public.kfics_get_upgrades()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); result jsonb;
begin
  if uid is null then raise exception 'Sign in to view XP upgrades.' using errcode='42501'; end if;
  select jsonb_build_object(
    'xp', coalesce((select p.xp from public.profiles p where p.id=uid),0),
    'upgrades', jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'description', c.description, 'price', c.price, 'owned', exists(select 1 from public.kfics_xp_unlocks u where u.user_id=uid and u.upgrade_key=c.key)) order by c.sort_order)
  ) into result
  from (values
    ('chapter_images','Chapter pictures', 'Upload JPG, PNG, or WebP images from your files into book chapters.', 100, 1),
    ('font_colors','Font colors', 'Unlock text color choices in the chapter editor.', 50, 2),
    ('extra_fonts','Extra fonts', 'Unlock additional reader-safe font choices for chapter text.', 75, 3),
    ('text_effects','Text effects', 'Unlock extra safe text formatting options for your chapters.', 100, 4),
    ('clock','Local clock', 'Show your local time in a small clock across K-fics pages.', 25, 5)
  ) as c(key,name,description,price,sort_order);
  return result;
end; $$;

create or replace function public.kfics_purchase_upgrade(p_upgrade_key text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); cost integer; label text; new_xp bigint;
begin
  if uid is null then raise exception 'Sign in before buying an upgrade.' using errcode='42501'; end if;
  select price, name into cost, label from (values
    ('chapter_images',100,'Chapter pictures'), ('font_colors',50,'Font colors'),
    ('extra_fonts',75,'Extra fonts'), ('text_effects',100,'Text effects'), ('clock',25,'Local clock')
  ) as c(key,price,name) where key=p_upgrade_key;
  if cost is null then raise exception 'That upgrade is not available.' using errcode='22023'; end if;
  if exists(select 1 from public.kfics_xp_unlocks where user_id=uid and upgrade_key=p_upgrade_key) then raise exception 'You already own this upgrade.' using errcode='23505'; end if;
  update public.profiles set xp=xp-cost where id=uid and xp>=cost returning xp into new_xp;
  if not found then raise exception 'You do not have enough XP.' using errcode='22023'; end if;
  insert into public.kfics_xp_unlocks(user_id,upgrade_key) values(uid,p_upgrade_key);
  insert into public.kfics_xp_ledger(user_id,actor_id,delta,event_type,source_key)
    values(uid,uid,-cost,'xp_purchase','upgrade:'||uid::text||':'||p_upgrade_key);
  return jsonb_build_object('xp',new_xp,'upgrade_key',p_upgrade_key,'name',label);
end; $$;

create or replace function public.kfics_has_upgrade(p_upgrade_key text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists(select 1 from public.kfics_xp_unlocks where user_id=auth.uid() and upgrade_key=p_upgrade_key)
$$;
revoke all on function public.kfics_get_upgrades(), public.kfics_purchase_upgrade(text), public.kfics_has_upgrade(text) from public, anon;
grant execute on function public.kfics_get_upgrades(), public.kfics_purchase_upgrade(text), public.kfics_has_upgrade(text) to authenticated;

-- Admins and owners can adjust XP from the target member's public profile.
create or replace function public.kfics_admin_adjust_profile_xp(p_user_id uuid, p_delta bigint)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare new_xp bigint; target_name text;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Admin access required.' using errcode='42501'; end if;
  if p_user_id is null or p_delta is null or p_delta=0 then raise exception 'Enter a nonzero XP adjustment.' using errcode='22023'; end if;
  update public.profiles set xp=xp+p_delta where id=p_user_id and xp+p_delta>=0 returning xp,display_name into new_xp,target_name;
  if not found then
    if not exists(select 1 from public.profiles where id=p_user_id) then raise exception 'That profile was not found.' using errcode='P0002'; end if;
    raise exception 'XP cannot be reduced below zero.' using errcode='22023';
  end if;
  insert into public.kfics_xp_ledger(user_id,actor_id,delta,event_type) values(p_user_id,auth.uid(),p_delta,'admin_adjust');
  perform public.log_admin_action('xp_adjust','Adjusted '||target_name||' by '||p_delta::text||' XP; new total '||new_xp::text);
  return new_xp;
end; $$;
revoke all on function public.kfics_admin_adjust_profile_xp(uuid,bigint) from public,anon;
grant execute on function public.kfics_admin_adjust_profile_xp(uuid,bigint) to authenticated;

-- Only an account with the permanent unlock can upload to its own chapters/ folder.
drop policy if exists kfics_media_owner_insert on storage.objects;
drop policy if exists kfics_media_owner_update on storage.objects;
drop policy if exists kfics_media_owner_delete on storage.objects;
create policy kfics_media_owner_insert on storage.objects for insert to authenticated
with check (bucket_id='kfics-media' and (storage.foldername(name))[1]=(select auth.uid())::text and (
  (storage.foldername(name))[2] in ('avatars','covers') or
  ((storage.foldername(name))[2]='chapters' and public.kfics_has_upgrade('chapter_images'))));
create policy kfics_media_owner_update on storage.objects for update to authenticated
using (bucket_id='kfics-media' and (storage.foldername(name))[1]=(select auth.uid())::text and (
  (storage.foldername(name))[2] in ('avatars','covers') or ((storage.foldername(name))[2]='chapters' and public.kfics_has_upgrade('chapter_images'))))
with check (bucket_id='kfics-media' and (storage.foldername(name))[1]=(select auth.uid())::text and (
  (storage.foldername(name))[2] in ('avatars','covers') or ((storage.foldername(name))[2]='chapters' and public.kfics_has_upgrade('chapter_images'))));
create policy kfics_media_owner_delete on storage.objects for delete to authenticated
using (bucket_id='kfics-media' and (storage.foldername(name))[1]=(select auth.uid())::text and (
  (storage.foldername(name))[2] in ('avatars','covers') or ((storage.foldername(name))[2]='chapters' and public.kfics_has_upgrade('chapter_images'))));

-- Reject chapter images unless the saving user owns the upgrade and uses their own canonical media path.
create or replace function public.kfics_guard_chapter_images()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if new.content ~* '<img([[:space:]>])' then
    if uid is null or not public.kfics_has_upgrade('chapter_images') then raise exception 'Buy the Chapter pictures upgrade before adding images.' using errcode='42501'; end if;
    if new.content !~* ('<img[^>]*src=["'']kfics-media:'||uid::text||'/chapters/[A-Za-z0-9_-]+[.](jpg|png|webp)["''][^>]*>') then
      raise exception 'Chapter images must use your own uploaded K-fics chapter media.' using errcode='22023';
    end if;
  end if;
  if new.content ~* 'style=[^>]*color[[:space:]]*:' and not public.kfics_has_upgrade('font_colors') then raise exception 'Unlock Font colors to use text colors.' using errcode='42501'; end if;
  if new.content ~* 'style=[^>]*font-family[[:space:]]*:' and not public.kfics_has_upgrade('extra_fonts') then raise exception 'Unlock Extra fonts to use font choices.' using errcode='42501'; end if;
  if new.content ~* '<marquee([[:space:]>])' and not public.kfics_has_upgrade('text_effects') then raise exception 'Unlock Text effects to use scrolling text.' using errcode='42501'; end if;
  return new;
end; $$;
revoke all on function public.kfics_guard_chapter_images() from public, anon, authenticated;
drop trigger if exists kfics_guard_chapter_images on public.chapters;
create trigger kfics_guard_chapter_images before insert or update of content on public.chapters for each row execute function public.kfics_guard_chapter_images();

commit;
