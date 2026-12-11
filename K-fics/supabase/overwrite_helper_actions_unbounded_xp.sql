-- Allow confirmed, constrained AI-helper page actions and remove the arbitrary
-- 10,000 XP cap from Overwrite adjustments. Existing reset RPCs delete all rows
-- from kfics_overwrite_page_edits, so helper_actions are cleared by RESET too.
begin;

alter table public.kfics_overwrite_page_edits
  drop constraint if exists kfics_overwrite_page_edits_operation_check;
alter table public.kfics_overwrite_page_edits
  add constraint kfics_overwrite_page_edits_operation_check
  check (operation in ('text', 'hide', 'add', 'link', 'clear_page', 'helper_actions'));

create or replace function public.kfics_overwrite_save_page_edit(
  p_path text,
  p_selector text,
  p_operation text,
  p_content text default ''
)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  clean_content text := coalesce(p_content, '');
  link_payload jsonb;
  action_payload jsonb;
  action_item jsonb;
  link_href text;
begin
  if uid is null or not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;
  if p_path is null or p_path !~ '^/[A-Za-z0-9/_..-]*$' or p_path ~ '\.\.' then
    raise exception 'Invalid page path.' using errcode = '22023';
  end if;
  if p_selector is null or length(p_selector) < 1 or length(p_selector) > 700
     or p_selector !~ '^[A-Za-z0-9_#.() >:-]+$' then
    raise exception 'Invalid page target.' using errcode = '22023';
  end if;
  if p_operation not in ('text', 'hide', 'add', 'link', 'clear_page', 'helper_actions') then
    raise exception 'Unsupported page edit.' using errcode = '22023';
  end if;
  if p_operation = 'add' and p_selector !~ '^#kfics-overwrite-block-[A-Za-z0-9-]+$' then
    raise exception 'Invalid added block identifier.' using errcode = '22023';
  end if;
  if p_operation in ('hide', 'clear_page') then clean_content := ''; end if;
  if p_operation = 'clear_page' and p_selector <> '__clear_page__' then
    raise exception 'Invalid page-clear marker.' using errcode = '22023';
  end if;
  if p_operation = 'helper_actions' then
    if p_selector !~ '^__helper_actions__[A-Za-z0-9-]+$' then
      raise exception 'Invalid helper action marker.' using errcode = '22023';
    end if;
    begin
      action_payload := clean_content::jsonb;
    exception when others then
      raise exception 'Invalid helper page-action data.' using errcode = '22023';
    end;
    if jsonb_typeof(action_payload) <> 'array' or jsonb_array_length(action_payload) < 1
       or jsonb_array_length(action_payload) > 20 then
      raise exception 'Helper page actions must contain between 1 and 20 operations.' using errcode = '22023';
    end if;
    for action_item in select value from jsonb_array_elements(action_payload) loop
      if jsonb_typeof(action_item) <> 'object'
         or coalesce(action_item->>'op', '') not in ('text', 'hide', 'remove', 'add_text', 'style')
         or coalesce(action_item->>'selector', '') = ''
         or length(action_item->>'selector') > 240
         or (action_item->>'selector') !~ '^[A-Za-z0-9_#.() >:-]+$'
         or (action_item->>'selector') ~* '(data-overwrite|:has\(|:root|^body\b|^html\b)'
         or coalesce(length(action_item->>'text'), 0) > 900
         or coalesce(length(action_item->>'value'), 0) > 160 then
        raise exception 'A helper page action is invalid.' using errcode = '22023';
      end if;
      if action_item->>'op' in ('text', 'add_text') and coalesce(length(btrim(action_item->>'text')), 0) = 0 then
        raise exception 'Helper text actions cannot be empty.' using errcode = '22023';
      end if;
      if action_item->>'op' = 'style' and (
          coalesce(action_item->>'property', '') not in ('color', 'backgroundColor', 'fontSize', 'fontWeight', 'fontFamily', 'textAlign', 'borderRadius', 'padding', 'margin', 'display', 'width', 'maxWidth', 'minHeight', 'opacity')
          or coalesce(action_item->>'value', '') = ''
          or (action_item->>'value') ~* '(url\s*\(|expression\s*\(|javascript:)') then
        raise exception 'A helper page style is not allowed.' using errcode = '22023';
      end if;
    end loop;
  end if;
  if p_operation = 'link' then
    begin
      link_payload := clean_content::jsonb;
    exception when others then
      raise exception 'Invalid link edit data.' using errcode = '22023';
    end;
    if jsonb_typeof(link_payload) <> 'object'
       or coalesce(jsonb_typeof(link_payload->'text'), '') <> 'string'
       or coalesce(jsonb_typeof(link_payload->'href'), '') <> 'string'
       or coalesce(length(btrim(link_payload->>'text')), 0) = 0
       or coalesce(length(link_payload->>'text'), 5001) > 4000 then
      raise exception 'Link text or destination is invalid.' using errcode = '22023';
    end if;
    link_href := btrim(link_payload->>'href');
    if link_href is null or length(link_href) > 900
       or not (link_href ~* '^(https?://|mailto:|tel:)'
               or link_href ~ '^/([^/]|$)'
               or link_href ~ '^#[A-Za-z0-9_.:-]*$') then
      raise exception 'Unsafe or unsupported link destination.' using errcode = '22023';
    end if;
  end if;
  if length(clean_content) > 12000 then
    raise exception 'Page edit data is too large.' using errcode = '22023';
  end if;
  if p_operation not in ('hide', 'link', 'clear_page') and length(btrim(clean_content)) = 0 then
    raise exception 'Page edit content cannot be empty.' using errcode = '22023';
  end if;

  insert into public.kfics_overwrite_page_edits(page_path, selector, operation, content, updated_by, updated_at)
  values (p_path, p_selector, p_operation, clean_content, uid, now())
  on conflict (page_path, selector) do update
    set operation = excluded.operation,
        content = excluded.content,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;
  perform public.kfics_overwrite_audit_write(
    case when p_operation = 'clear_page' then 'helper_page_clear'
         when p_operation = 'helper_actions' then 'helper_page_actions'
         else 'site_edit' end,
    left(p_path || ':' || p_selector, 240)
  );
  return true;
end;
$$;
revoke all on function public.kfics_overwrite_save_page_edit(text, text, text, text) from public, anon;
grant execute on function public.kfics_overwrite_save_page_edit(text, text, text, text) to authenticated;

-- Drop the integer overload so PostgREST cannot resolve calls to the capped RPC.
drop function if exists public.kfics_overwrite_adjust_xp(uuid, integer);
create or replace function public.kfics_overwrite_adjust_xp(p_user_id uuid, p_delta bigint)
returns bigint language plpgsql security definer set search_path = public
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
  return new_xp;
end;
$$;
revoke all on function public.kfics_overwrite_adjust_xp(uuid, bigint) from public, anon;
grant execute on function public.kfics_overwrite_adjust_xp(uuid, bigint) to authenticated;

commit;
