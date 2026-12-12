-- Make XP easier to earn from an existing real action: opening a published book.
-- One signed-in account can earn this once per book; anonymous reads do not award XP.

alter table public.kfics_xp_ledger
  drop constraint if exists kfics_xp_ledger_event_type_check;
alter table public.kfics_xp_ledger
  add constraint kfics_xp_ledger_event_type_check
  check (event_type in (
    'book_publish', 'chapter_publish', 'story_read', 'overwrite_adjust',
    'owner_adjust', 'admin_adjust', 'xp_purchase', 'overwrite_adjust_reversal'
  ));

create or replace function public.kfics_xp_award_once(
  p_user_id uuid, p_event_type text, p_source_key text, p_points integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted integer;
begin
  if p_user_id is null
     or p_event_type is null
     or p_event_type not in ('book_publish', 'chapter_publish', 'story_read')
     or p_source_key is null
     or p_points <= 0 then
    raise exception 'Invalid XP award.' using errcode = '22023';
  end if;

  insert into public.kfics_xp_ledger(user_id, actor_id, delta, event_type, source_key)
    values (p_user_id, auth.uid(), p_points, p_event_type, p_source_key)
    on conflict (source_key) do nothing;
  get diagnostics inserted = row_count;
  if inserted > 0 then
    update public.profiles set xp = xp + p_points where id = p_user_id;
  end if;
end;
$$;
revoke all on function public.kfics_xp_award_once(uuid, text, text, integer)
  from public, anon, authenticated;

create or replace function public.kfics_record_story_read(
  p_story_id integer,
  p_chapter_id integer,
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
  if public.is_feature_banned('all') then
    raise exception 'Book social access is blocked.' using errcode = '42501';
  end if;

  select s.author_id into v_owner
  from public.stories as s
  where s.id = p_story_id
    and s.status = 'published'
    and s.age_label <> 'R18'
    and s.content_type = 'book'
  for share of s;
  if not found then
    raise exception 'This book is not available.' using errcode = '42501';
  end if;

  perform c.id from public.chapters as c
  where c.id = p_chapter_id and c.story_id = p_story_id
  for key share of c;
  if not found then
    raise exception 'This chapter is not available on this book.' using errcode = '22023';
  end if;

  if v_uid is not null and v_uid = v_owner then
    select count(*) into v_count
    from public.story_read_receipts as r
    where r.story_id = p_story_id;
    return jsonb_build_object(
      'recorded', false, 'read_count', v_count, 'owner_read', true,
      'xp_awarded', false
    );
  end if;

  if v_uid is not null then
    -- Account reads remain deduplicated even if the reader changes browsers.
    v_key := 'u:' || v_uid::text;
  else
    if p_reader_token is null
       or lower(p_reader_token) !~ '^[0-9a-f]{32}$' then
      raise exception 'An anonymous read requires a 32-character hexadecimal browser token.'
        using errcode = '22023';
    end if;
    v_key := 'a:' || md5(lower(p_reader_token));
  end if;

  insert into public.story_read_receipts(story_id, reader_key)
  values (p_story_id, v_key)
  on conflict (story_id, reader_key) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 1 and v_uid is not null then
    perform public.kfics_xp_award_once(
      v_uid,
      'story_read',
      'story_read:' || v_uid::text || ':' || p_story_id::text,
      1
    );
  end if;

  select count(*) into v_count
  from public.story_read_receipts as r
  where r.story_id = p_story_id;
  return jsonb_build_object(
    'recorded', v_inserted = 1,
    'read_count', v_count,
    'owner_read', false,
    'xp_awarded', v_inserted = 1 and v_uid is not null
  );
end;
$$;
