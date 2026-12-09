-- K-fics reader pagination limits. Run after schema.sql and admin.sql in Supabase SQL Editor.
-- Defaults: 750 words per page, 10 pages per chapter. Admin changes are bounded below.

-- Stop before changing the database if existing content would exceed the initial limit.
do $$
declare
  offending_ids text;
begin
  select string_agg(id::text, ', ')
    into offending_ids
    from (
      select c.id
      from public.chapters c
      where cardinality(
        regexp_split_to_array(
          nullif(btrim(regexp_replace(coalesce(c.content, ''), '<[^>]*>', ' ', 'g')), ''),
          '[[:space:]]+'
        )
      ) > 7500
      order by c.id
      limit 20
    ) oversized;
  if offending_ids is not null then
    raise exception 'Existing chapters exceed the initial limit of 7,500 words. Edit or split chapter IDs before applying this migration: %', offending_ids;
  end if;
end;
$$;

create table if not exists public.reader_settings (
  id integer primary key default 1 check (id = 1),
  words_per_page integer not null default 750 check (words_per_page between 100 and 2000),
  max_pages_per_chapter integer not null default 10 check (max_pages_per_chapter between 1 and 50),
  updated_at timestamptz not null default now()
);

insert into public.reader_settings (id, words_per_page, max_pages_per_chapter)
values (1, 750, 10)
on conflict (id) do nothing;

alter table public.reader_settings enable row level security;
revoke all on table public.reader_settings from public, anon, authenticated;
grant select on table public.reader_settings to anon, authenticated;

drop policy if exists "Reader limits are publicly readable" on public.reader_settings;
create policy "Reader limits are publicly readable" on public.reader_settings
for select to anon, authenticated using (true);

create or replace function public.enforce_chapter_reader_limit()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_words_per_page integer := 750;
  v_max_pages integer := 10;
  v_word_count integer;
  v_word_limit integer;
  v_text text;
begin
  select words_per_page, max_pages_per_chapter
    into v_words_per_page, v_max_pages
    from public.reader_settings
    where id = 1;
  if not found then
    v_words_per_page := 750;
    v_max_pages := 10;
  end if;

  v_word_limit := v_words_per_page * v_max_pages;
  v_text := btrim(regexp_replace(coalesce(new.content, ''), '<[^>]*>', ' ', 'g'));
  if v_text = '' then
    v_word_count := 0;
  else
    v_word_count := cardinality(regexp_split_to_array(v_text, '[[:space:]]+'));
  end if;

  if v_word_count > v_word_limit then
    raise exception 'This chapter has % words; the current limit is % words (% pages at % words per page). Shorten it before saving. No text was removed.',
      v_word_count, v_word_limit, v_max_pages, v_words_per_page
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_chapter_reader_limit() from public, anon, authenticated;

drop trigger if exists chapters_enforce_reader_limit on public.chapters;
create trigger chapters_enforce_reader_limit
before insert or update of content on public.chapters
for each row execute function public.enforce_chapter_reader_limit();

create or replace function public.admin_update_reader_settings(
  p_words_per_page integer,
  p_max_pages_per_chapter integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_word_limit integer;
  offending_ids text;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if p_words_per_page is null or p_words_per_page < 100 or p_words_per_page > 2000 then
    raise exception 'Words per page must be between 100 and 2,000.';
  end if;
  if p_max_pages_per_chapter is null or p_max_pages_per_chapter < 1 or p_max_pages_per_chapter > 50 then
    raise exception 'Pages per chapter must be between 1 and 50.';
  end if;

  v_word_limit := p_words_per_page * p_max_pages_per_chapter;
  select string_agg(id::text, ', ')
    into offending_ids
    from (
      select c.id
      from public.chapters c
      where cardinality(
        regexp_split_to_array(
          nullif(btrim(regexp_replace(coalesce(c.content, ''), '<[^>]*>', ' ', 'g')), ''),
          '[[:space:]]+'
        )
      ) > v_word_limit
      order by c.id
      limit 20
    ) oversized;
  if offending_ids is not null then
    raise exception 'These limits would place existing chapters over the new word cap. Edit those chapters first (IDs: %). No text was removed.', offending_ids;
  end if;

  update public.reader_settings
     set words_per_page = p_words_per_page,
         max_pages_per_chapter = p_max_pages_per_chapter,
         updated_at = now()
   where id = 1;
  if not found then raise exception 'Reader settings are missing. Re-run reader_limits.sql.'; end if;

  perform public.log_admin_action(
    'reader_limits_update',
    format('Set reader limits to %s words per page and %s pages per chapter.', p_words_per_page, p_max_pages_per_chapter)
  );
end;
$$;
revoke all on function public.admin_update_reader_settings(integer, integer) from public, anon, authenticated;
grant execute on function public.admin_update_reader_settings(integer, integer) to authenticated;
