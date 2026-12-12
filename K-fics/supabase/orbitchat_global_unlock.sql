-- Owner-only, site-wide OrbitChat dropdown unlock.
begin;

alter table public.kfics_xp_unlocks
  drop constraint if exists kfics_xp_unlocks_upgrade_key_check;
alter table public.kfics_xp_unlocks
  add constraint kfics_xp_unlocks_upgrade_key_check
  check (upgrade_key in ('chapter_images','font_colors','extra_fonts','text_effects','orbitchat_dropdown','reader_themes','reader_spacing','name_colors','clock'));

-- Publicly expose only the enabled/disabled bit; never expose the unlock inventory.
create or replace function public.kfics_orbitchat_enabled()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from public.kfics_xp_unlocks u
    join public.profiles p on p.id = u.user_id
    where u.upgrade_key = 'orbitchat_dropdown'
      and p.is_owner = true
  )
$$;
revoke all on function public.kfics_orbitchat_enabled() from public, anon, authenticated;
grant execute on function public.kfics_orbitchat_enabled() to anon, authenticated;

-- The owner activates this once, globally, without charging XP. Other users cannot call it successfully.
create or replace function public.kfics_owner_enable_orbitchat()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.is_owner() then
    raise exception 'Only the K-fics owner can enable OrbitChat.' using errcode='42501';
  end if;
  insert into public.kfics_xp_unlocks(user_id, upgrade_key)
    values(uid, 'orbitchat_dropdown')
    on conflict (user_id, upgrade_key) do nothing;
  return jsonb_build_object('enabled', true, 'site_wide', true);
end; $$;
revoke all on function public.kfics_owner_enable_orbitchat() from public, anon, authenticated;
grant execute on function public.kfics_owner_enable_orbitchat() to authenticated;

-- Keep the existing per-user shop model, but present this one item as globally owned and owner-activatable.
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
    ('clock','Local clock', 'Show your local time in a small clock across K-fics pages.', 25, 6, false),
    ('reader_themes','Reader backgrounds', 'Choose a paper, sepia, or night background for your own reader.', 50, 7, false),
    ('reader_spacing','Reader spacing', 'Choose roomier line spacing or larger chapter text while you read.', 40, 8, false),
    ('name_colors','Name colors', 'Choose a safe color for your name on your public profile, story pages, and comments.', 35, 9, false)
  ) as c(key,name,description,price,sort_order,owner_only);
  return result;
end; $$;
revoke all on function public.kfics_get_upgrades() from public, anon;
grant execute on function public.kfics_get_upgrades() to authenticated;

-- Prevent the ordinary XP purchase RPC from treating the owner-only item as a purchase.
create or replace function public.kfics_purchase_upgrade(p_upgrade_key text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); cost integer; label text; new_xp bigint;
begin
  if uid is null then raise exception 'Sign in before buying an upgrade.' using errcode='42501'; end if;
  select price, name into cost, label from (values
    ('chapter_images',100,'Chapter pictures'), ('font_colors',50,'Font colors'),
    ('extra_fonts',75,'Extra fonts'), ('text_effects',100,'Text effects'),
    ('clock',25,'Local clock'), ('reader_themes',50,'Reader backgrounds'),
    ('reader_spacing',40,'Reader spacing'), ('name_colors',35,'Name colors')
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

-- Other existing upgrades remain user-specific; OrbitChat is globally available once the owner enables it.
create or replace function public.kfics_has_upgrade(p_upgrade_key text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_upgrade_key = 'orbitchat_dropdown' then public.kfics_orbitchat_enabled()
    else auth.uid() is not null and exists(
      select 1 from public.kfics_xp_unlocks
      where user_id=auth.uid() and upgrade_key=p_upgrade_key
    )
  end
$$;
revoke all on function public.kfics_has_upgrade(text) from public, anon;
grant execute on function public.kfics_has_upgrade(text) to authenticated;

commit;
