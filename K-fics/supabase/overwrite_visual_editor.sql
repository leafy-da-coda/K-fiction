-- In-place Overwrite edits for ordinary K-fics pages.
-- Public reads are necessary so edits are applied consistently to every visitor;
-- only the server-verified Overwrite/Creator role may write or remove them.

create table if not exists public.kfics_overwrite_page_edits (
  page_path text not null,
  selector text not null,
  operation text not null check (operation in ('text', 'hide', 'add')),
  content text not null default '',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (page_path, selector),
  constraint kfics_overwrite_page_edits_path_check
    check (page_path ~ '^/[A-Za-z0-9/_..-]*$' and page_path !~ '\.\.'),
  constraint kfics_overwrite_page_edits_selector_check
    check (length(selector) between 1 and 700),
  constraint kfics_overwrite_page_edits_content_check
    check (length(content) <= 5000)
);

alter table public.kfics_overwrite_page_edits enable row level security;
revoke all on table public.kfics_overwrite_page_edits from public, anon, authenticated;

create or replace function public.kfics_overwrite_read_page_edits(p_path text)
returns table(selector text, operation text, content text)
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_path is null or p_path !~ '^/[A-Za-z0-9/_..-]*$' or p_path ~ '\.\.' then
    raise exception 'Invalid page path.' using errcode = '22023';
  end if;
  return query
    select e.selector, e.operation, e.content
    from public.kfics_overwrite_page_edits e
    where e.page_path = p_path
    order by e.updated_at, e.selector;
end;
$$;
revoke all on function public.kfics_overwrite_read_page_edits(text) from public;
grant execute on function public.kfics_overwrite_read_page_edits(text) to anon, authenticated;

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
  if p_operation not in ('text', 'hide', 'add') then
    raise exception 'Unsupported page edit.' using errcode = '22023';
  end if;
  if p_operation = 'add' and p_selector !~ '^#kfics-overwrite-block-[A-Za-z0-9-]+$' then
    raise exception 'Invalid added block identifier.' using errcode = '22023';
  end if;
  if p_operation = 'hide' then clean_content := ''; end if;
  if length(clean_content) > 5000 then
    raise exception 'Page text is limited to 5,000 characters.' using errcode = '22023';
  end if;
  if p_operation <> 'hide' and length(btrim(clean_content)) = 0 then
    raise exception 'Page text cannot be empty.' using errcode = '22023';
  end if;

  insert into public.kfics_overwrite_page_edits(page_path, selector, operation, content, updated_by, updated_at)
  values (p_path, p_selector, p_operation, clean_content, uid, now())
  on conflict (page_path, selector) do update
    set operation = excluded.operation,
        content = excluded.content,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;
  perform public.kfics_overwrite_audit_write('site_edit', left(p_path || ':' || p_selector, 240));
  return true;
end;
$$;
revoke all on function public.kfics_overwrite_save_page_edit(text, text, text, text) from public, anon;
grant execute on function public.kfics_overwrite_save_page_edit(text, text, text, text) to authenticated;

create or replace function public.kfics_overwrite_delete_page_edit(p_path text, p_selector text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  changed integer;
begin
  if uid is null or not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;
  if p_path is null or p_path !~ '^/[A-Za-z0-9/_..-]*$' or p_path ~ '\.\.'
     or p_selector is null or length(p_selector) < 1 or length(p_selector) > 700 then
    raise exception 'Invalid page edit target.' using errcode = '22023';
  end if;
  delete from public.kfics_overwrite_page_edits where page_path = p_path and selector = p_selector;
  get diagnostics changed = row_count;
  if changed > 0 then perform public.kfics_overwrite_audit_write('site_edit_remove', left(p_path || ':' || p_selector, 240)); end if;
  return changed > 0;
end;
$$;
revoke all on function public.kfics_overwrite_delete_page_edit(text, text) from public, anon;
grant execute on function public.kfics_overwrite_delete_page_edit(text, text) to authenticated;
