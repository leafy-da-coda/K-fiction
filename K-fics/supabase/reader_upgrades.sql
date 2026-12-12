-- Add two server-priced reader customization upgrades.
begin;

alter table public.kfics_xp_unlocks
  drop constraint if exists kfics_xp_unlocks_upgrade_key_check;
alter table public.kfics_xp_unlocks
  add constraint kfics_xp_unlocks_upgrade_key_check
  check (upgrade_key in ('chapter_images','font_colors','extra_fonts','text_effects','orbitchat_dropdown','reader_themes','reader_spacing','name_colors','clock'));

create or replace function public.kfics_get_upgrades()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); result jsonb;
begin
  if uid is null then raise exception 'Sign in to view XP upgrades.' using errcode='42501'; end if;
  select jsonb_build_object(
    'xp', coalesce((select p.xp from public.profiles p where p.id=uid),0),
    'upgrades', jsonb_agg(jsonb_build_object(
      'key', c.key, 'name', c.name, 'description', c.description, 'price', c.price,
      'owned', case when c.owner_only then public.kfics_orbitchat_enabled()
                    else exists(select 1 from public.kfics_xp_unlocks u where u.user_id=uid and u.upgrade_key=c.key) end,
      'owner_only', c.owner_only,
      'can_unlock', case when c.owner_only then public.is_owner() else true end
    ) order by c.sort_order)
  ) into result
  from (values
    ('chapter_images','Chapter pictures', 'Upload JPG, PNG, or WebP images from your files into book chapters.', 100, 1, false),
    ('font_colors','Font colors', 'Unlock text color choices in the chapter editor.', 50, 2, false),
    ('extra_fonts','Extra fonts', 'Unlock additional reader-safe font choices for chapter text.', 75, 3, false),
    ('text_effects','Text effects', 'Unlock extra safe text formatting options for your chapters.', 100, 4, false),
    ('orbitchat_dropdown','OrbitChat dropdown', 'Enable a floating OrbitChat iframe panel site-wide. OrbitChat must allow K-fics to frame it.', 0, 5, true),
    ('reader_themes','Reader backgrounds', 'Choose a paper, sepia, or night background for your own reader.', 50, 6, false),
    ('reader_spacing','Reader spacing', 'Choose roomier line spacing or larger chapter text while you read.', 40, 7, false),
    ('name_colors','Name colors', 'Choose a safe color for your name on your public profile, story pages, and comments.', 35, 8, false),
    ('clock','Local clock', 'Show your local time in a small clock across K-fics pages.', 25, 9, false)
  ) as c(key,name,description,price,sort_order,owner_only);
  return result;
end; $$;
revoke all on function public.kfics_get_upgrades() from public, anon;
grant execute on function public.kfics_get_upgrades() to authenticated;

create or replace function public.kfics_purchase_upgrade(p_upgrade_key text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); cost integer; label text; new_xp bigint;
begin
  if uid is null then raise exception 'Sign in before buying an upgrade.' using errcode='42501'; end if;
  select price, name into cost, label from (values
    ('chapter_images',100,'Chapter pictures'), ('font_colors',50,'Font colors'),
    ('extra_fonts',75,'Extra fonts'), ('text_effects',100,'Text effects'),
    ('reader_themes',50,'Reader backgrounds'), ('reader_spacing',40,'Reader spacing'),
    ('name_colors',35,'Name colors'), ('clock',25,'Local clock')
  ) as c(key,price,name) where key=p_upgrade_key;
  if cost is null then raise exception 'That upgrade is not available for purchase.' using errcode='22023'; end if;
  if exists(select 1 from public.kfics_xp_unlocks where user_id=uid and upgrade_key=p_upgrade_key) then raise exception 'You already own this upgrade.' using errcode='23505'; end if;
  update public.profiles set xp=xp-cost where id=uid and xp>=cost returning xp into new_xp;
  if not found then raise exception 'You do not have enough XP.' using errcode='22023'; end if;
  insert into public.kfics_xp_unlocks(user_id,upgrade_key) values(uid,p_upgrade_key);
  insert into public.kfics_xp_ledger(user_id,actor_id,delta,event_type,source_key)
    values(uid,uid,-cost,'xp_purchase','upgrade:'||uid::text||':'||p_upgrade_key);
  return jsonb_build_object('xp',new_xp,'upgrade_key',p_upgrade_key,'name',label);
end; $$;
revoke all on function public.kfics_purchase_upgrade(text) from public, anon;
grant execute on function public.kfics_purchase_upgrade(text) to authenticated;

-- Public profiles expose only a constrained palette value; changing it is gated by the purchased unlock.
alter table public.profiles add column if not exists name_color text not null default '#333333';
alter table public.profiles drop constraint if exists profiles_name_color_check;
alter table public.profiles add constraint profiles_name_color_check
  check (name_color = any (array['#8b3f31','#315d78','#42664a','#694477','#8a5a17','#8a4261','#3e5960','#333333']::text[]));

create or replace function public.kfics_set_name_color(p_color text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in to change your name color.' using errcode='42501'; end if;
  if not public.kfics_has_upgrade('name_colors') then raise exception 'Unlock Name colors first.' using errcode='42501'; end if;
  if p_color is null or p_color not in ('#8b3f31','#315d78','#42664a','#694477','#8a5a17','#8a4261','#3e5960','#333333') then
    raise exception 'Choose one of the available name colors.' using errcode='22023';
  end if;
  update public.profiles set name_color=p_color where id=uid;
  if not found then raise exception 'Profile not found.' using errcode='P0002'; end if;
  return p_color;
end; $$;
revoke all on function public.kfics_set_name_color(text) from public, anon;
grant execute on function public.kfics_set_name_color(text) to authenticated;

commit;
