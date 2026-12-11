-- Keep the generated-page RPC's markup checks independent of SQL backslash
-- string escaping, using POSIX character classes for whitespace.
create or replace function public.kfics_overwrite_create_generated_page(
  p_slug text,
  p_title text,
  p_content text
)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  base_slug text := lower(coalesce(p_slug, ''));
  candidate_slug text;
  chosen_slug text;
  suffix integer;
  page_data text;
begin
  if uid is null or not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;
  if base_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(base_slug) > 60 then
    raise exception 'Invalid generated-page slug.' using errcode = '22023';
  end if;
  if p_title is null or length(btrim(p_title)) < 1 or length(p_title) > 120 then
    raise exception 'Generated-page title must be 1 to 120 characters.' using errcode = '22023';
  end if;
  if p_content is null or length(btrim(p_content)) < 1 or length(p_content) > 8000 then
    raise exception 'Generated-page content must be 1 to 8,000 characters.' using errcode = '22023';
  end if;
  if p_content ~* '<[[:space:]]*(script|style|iframe|object|embed|form|input|textarea|select|svg|math|link|meta)([[:space:]>]|/|$)'
     or p_content ~* '[[:space:]]on[a-z]+[[:space:]]*='
     or p_content ~* '(javascript[[:space:]]*:|vbscript[[:space:]]*:|data[[:space:]]*:[[:space:]]*text/html)' then
    raise exception 'Generated-page content contains active or unsafe markup.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('kfics-generated-page:' || base_slug)::bigint);
  chosen_slug := base_slug;
  if exists (
    select 1 from public.kfics_overwrite_page_edits e
    where e.page_path = '/generated/page/' || chosen_slug
      and e.selector = '__generated_page__' and e.operation = 'generated_page'
  ) then
    for suffix in 2..9999 loop
      candidate_slug := left(base_slug, greatest(1, 60 - length(suffix::text) - 1)) || '-' || suffix::text;
      if not exists (
        select 1 from public.kfics_overwrite_page_edits e
        where e.page_path = '/generated/page/' || candidate_slug
          and e.selector = '__generated_page__' and e.operation = 'generated_page'
      ) then
        chosen_slug := candidate_slug;
        exit;
      end if;
    end loop;
    if chosen_slug = base_slug then
      raise exception 'No unused generated-page URL is available.' using errcode = '54000';
    end if;
  end if;

  page_data := jsonb_build_object('title', btrim(p_title), 'content', p_content)::text;
  if length(page_data) > 12000 then
    raise exception 'Generated-page data is too large.' using errcode = '22023';
  end if;
  insert into public.kfics_overwrite_page_edits(page_path, selector, operation, content, updated_by, updated_at)
  values ('/generated/page/' || chosen_slug, '__generated_page__', 'generated_page', page_data, uid, now());
  perform public.kfics_overwrite_audit_write('generated_page_create', left('/generated/page/' || chosen_slug, 240));
  return chosen_slug;
end;
$$;
revoke all on function public.kfics_overwrite_create_generated_page(text, text, text) from public, anon;
grant execute on function public.kfics_overwrite_create_generated_page(text, text, text) to authenticated;
