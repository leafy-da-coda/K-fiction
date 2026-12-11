-- Persisted, page-scoped AI-helper clear action. RESET already removes page edits;
-- this operation is limited to the fixed marker and can only be written by Overwrite roles.
alter table public.kfics_overwrite_page_edits
  drop constraint if exists kfics_overwrite_page_edits_operation_check;
alter table public.kfics_overwrite_page_edits
  add constraint kfics_overwrite_page_edits_operation_check
  check (operation in ('text', 'hide', 'add', 'link', 'clear_page'));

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
  if p_operation not in ('text', 'hide', 'add', 'link', 'clear_page') then
    raise exception 'Unsupported page edit.' using errcode = '22023';
  end if;
  if p_operation = 'add' and p_selector !~ '^#kfics-overwrite-block-[A-Za-z0-9-]+$' then
    raise exception 'Invalid added block identifier.' using errcode = '22023';
  end if;
  if p_operation in ('hide', 'clear_page') then clean_content := ''; end if;
  if p_operation = 'clear_page' and p_selector <> '__clear_page__' then
    raise exception 'Invalid page-clear marker.' using errcode = '22023';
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
  if length(clean_content) > 5000 then
    raise exception 'Page text is limited to 5,000 characters.' using errcode = '22023';
  end if;
  if p_operation not in ('hide', 'link', 'clear_page') and length(btrim(clean_content)) = 0 then
    raise exception 'Page text cannot be empty.' using errcode = '22023';
  end if;

  insert into public.kfics_overwrite_page_edits(page_path, selector, operation, content, updated_by, updated_at)
  values (p_path, p_selector, p_operation, clean_content, uid, now())
  on conflict (page_path, selector) do update
    set operation = excluded.operation,
        content = excluded.content,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;
  perform public.kfics_overwrite_audit_write(case when p_operation = 'clear_page' then 'helper_page_clear' else 'site_edit' end, left(p_path || ':' || p_selector, 240));
  return true;
end;
$$;
revoke all on function public.kfics_overwrite_save_page_edit(text, text, text, text) from public, anon;
grant execute on function public.kfics_overwrite_save_page_edit(text, text, text, text) to authenticated;
