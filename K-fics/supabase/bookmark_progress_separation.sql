-- Keep bookmarks and reading progress independent while reusing each reader/book row.
-- Existing library entries remain bookmarks; new progress-only rows default to false.
alter table public.library_entries
  add column if not exists is_bookmarked boolean not null default true;

create index if not exists library_entries_bookmarks_idx
  on public.library_entries(user_id, updated_at desc)
  where is_bookmarked = true;
