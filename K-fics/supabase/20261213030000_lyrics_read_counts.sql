-- Count real opens of published lyrics, deduplicated per signed-in account or browser token.
-- Existing lyrics start at zero because historical lyric opens were not tracked.

alter table public.lyrics
  add column if not exists read_count bigint not null default 0;

create table if not exists public.lyrics_read_receipts (
  lyrics_id bigint not null references public.lyrics(id) on delete cascade,
  reader_key text not null,
  created_at timestamptz not null default now(),
  primary key (lyrics_id, reader_key)
);
create index if not exists lyrics_read_receipts_lyrics_idx
  on public.lyrics_read_receipts (lyrics_id);

alter table public.lyrics_read_receipts enable row level security;
revoke all on public.lyrics_read_receipts from public, anon, authenticated;

drop policy if exists lyrics_read_receipts_no_direct_read on public.lyrics_read_receipts;

create or replace function public.kfics_record_lyrics_read(
  p_lyrics_id bigint,
  p_reader_token text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_key text;
  v_inserted integer;
  v_count bigint;
begin
  select l.author_id into v_owner
  from public.lyrics l
  where l.id = p_lyrics_id and l.status = 'published';
  if not found then
    raise exception 'These lyrics are not available.' using errcode = '42501';
  end if;

  if v_uid is not null and v_uid = v_owner then
    select l.read_count into v_count from public.lyrics l where l.id = p_lyrics_id;
    return jsonb_build_object('recorded', false, 'read_count', v_count, 'owner_read', true);
  end if;

  if v_uid is not null then
    v_key := 'u:' || v_uid::text;
  else
    if p_reader_token is null or lower(p_reader_token) !~ '^[0-9a-f]{32}$' then
      raise exception 'An anonymous read requires a 32-character hexadecimal browser token.'
        using errcode = '22023';
    end if;
    v_key := 'a:' || md5(lower(p_reader_token));
  end if;

  insert into public.lyrics_read_receipts(lyrics_id, reader_key)
  values (p_lyrics_id, v_key)
  on conflict (lyrics_id, reader_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    update public.lyrics
       set read_count = read_count + 1
     where id = p_lyrics_id and status = 'published';
  end if;

  select l.read_count into v_count from public.lyrics l where l.id = p_lyrics_id;
  return jsonb_build_object('recorded', v_inserted = 1, 'read_count', v_count, 'owner_read', false);
end;
$$;

revoke all on function public.kfics_record_lyrics_read(bigint, text) from public, anon, authenticated;
grant execute on function public.kfics_record_lyrics_read(bigint, text) to anon, authenticated;
