-- Make the global reset's exhaustive target predicate explicit.
-- page_path is NOT NULL, so this deletes edits by every author for every page.
create or replace function public.kfics_overwrite_reset_page_edits()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  changed integer;
begin
  if uid is null or not public.kfics_overwrite_has_access() then
    raise exception 'Overwrite access required.' using errcode = '42501';
  end if;

  delete from public.kfics_overwrite_page_edits
  where page_path is not null;
  get diagnostics changed = row_count;
  if changed > 0 then
    perform public.kfics_overwrite_audit_write('site_edit_reset', 'All Overwrite page edits reset');
  end if;
  return changed;
end;
$$;
revoke all on function public.kfics_overwrite_reset_page_edits() from public, anon;
grant execute on function public.kfics_overwrite_reset_page_edits() to authenticated;
