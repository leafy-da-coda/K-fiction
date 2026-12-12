-- K-fics comment social features; PostgreSQL 17 / Supabase.
-- Apply after the existing book comments, content_type/age gates, public avatar
-- fields, and public.is_feature_banned(text) migrations. No historical reads or
-- notifications are fabricated. Existing story/comment RLS policies are unchanged.
-- Counters are derived from private rows: no counter columns or UPDATE grants on
-- stories are introduced. All new actions honor the existing 'all' ban helper
-- (including its existing administrator exemption). Scoped writing/chat bans do
-- not independently prohibit passive reading or these new book-social actions.

BEGIN;

-- 1. Replies. A deleted parent leaves its replies as ordinary book comments.
ALTER TABLE public.story_comments
  ADD COLUMN IF NOT EXISTS parent_id bigint;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.story_comments'::regclass
      AND conname = 'story_comments_parent_id_fkey'
  ) THEN
    ALTER TABLE public.story_comments
      ADD CONSTRAINT story_comments_parent_id_fkey
      FOREIGN KEY (parent_id) REFERENCES public.story_comments(id)
      ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.story_comments'::regclass
      AND conname = 'story_comments_parent_not_self'
  ) THEN
    ALTER TABLE public.story_comments
      ADD CONSTRAINT story_comments_parent_not_self
      CHECK (parent_id IS NULL OR parent_id <> id);
  END IF;
END;
$migration$;

CREATE INDEX IF NOT EXISTS story_comments_parent_idx
  ON public.story_comments(parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS story_comments_story_created_idx
  ON public.story_comments(story_id, created_at ASC, id ASC);

-- Replace the existing BEFORE INSERT helper without changing comment RLS.
CREATE OR REPLACE FUNCTION public.prepare_story_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_name text;
BEGIN
  IF v_uid IS NULL OR NEW.author_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Sign in to comment as yourself.' USING ERRCODE = '42501';
  END IF;
  IF public.is_feature_banned('all') THEN
    RAISE EXCEPTION 'Book social access is blocked.' USING ERRCODE = '42501';
  END IF;

  -- Keep eligibility stable through the insert, including concurrent unpublishing.
  PERFORM s.id FROM public.stories AS s
  WHERE s.id = NEW.story_id
    AND s.status = 'published'
    AND s.age_label <> 'R18'
    AND s.content_type = 'book'
  FOR SHARE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Comments are available only on published non-R18 books.'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION 'A comment cannot reply to itself.' USING ERRCODE = '22023';
    END IF;
    -- Do not disclose whether an unavailable parent exists on another book.
    PERFORM c.id FROM public.story_comments AS c
    WHERE c.id = NEW.parent_id AND c.story_id = NEW.story_id
    FOR KEY SHARE OF c;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The reply target is not available on this book.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT p.display_name INTO v_name FROM public.profiles AS p WHERE p.id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A reader profile is required to comment.' USING ERRCODE = '42501';
  END IF;
  NEW.username := coalesce(nullif(btrim(v_name), ''), 'K-fics reader');
  NEW.body := btrim(NEW.body);
  IF NEW.body IS NULL OR char_length(NEW.body) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Comments must contain 1 to 2000 characters.' USING ERRCODE = '22023';
  END IF;
  -- Only newly inserted comments receive server timestamps; old rows are untouched.
  NEW.created_at := now();
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.prepare_story_comment() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER story_comments_prepare
BEFORE INSERT ON public.story_comments
FOR EACH ROW EXECUTE FUNCTION public.prepare_story_comment();

-- 2. Private like identities. No public SELECT or direct client mutation route.
CREATE TABLE IF NOT EXISTS public.story_comment_likes (
  comment_id bigint NOT NULL REFERENCES public.story_comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE INDEX IF NOT EXISTS story_comment_likes_user_idx
  ON public.story_comment_likes(user_id);
ALTER TABLE public.story_comment_likes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.story_comment_likes FROM PUBLIC, anon, authenticated;
-- Intentionally no policies: only the guarded definer RPCs access these rows.

-- 3. Private unique-reader receipts, starting when this migration is deployed.
-- Account and anonymous-browser namespaces cannot collide. A browser token can
-- be cleared/reset; this is browser-level deduplication, not proof of a human.
CREATE TABLE IF NOT EXISTS public.story_read_receipts (
  story_id integer NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  reader_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, reader_key),
  CONSTRAINT story_read_receipts_reader_key_format CHECK (
    reader_key ~ '^(u:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|a:[0-9a-f]{32})$'
  )
);
ALTER TABLE public.story_read_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.story_read_receipts FROM PUBLIC, anon, authenticated;
-- The primary key indexes each book's receipts for counts and atomic deduplication.

CREATE OR REPLACE FUNCTION public.kfics_record_story_read(
  p_story_id integer,
  p_chapter_id integer,
  p_reader_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_key text;
  v_inserted integer;
  v_count bigint;
BEGIN
  IF public.is_feature_banned('all') THEN
    RAISE EXCEPTION 'Book social access is blocked.' USING ERRCODE = '42501';
  END IF;
  SELECT s.author_id INTO v_owner FROM public.stories AS s
  WHERE s.id = p_story_id
    AND s.status = 'published' AND s.age_label <> 'R18' AND s.content_type = 'book'
  FOR SHARE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This book is not available.' USING ERRCODE = '42501';
  END IF;

  PERFORM c.id FROM public.chapters AS c
  WHERE c.id = p_chapter_id AND c.story_id = p_story_id
  FOR KEY SHARE OF c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This chapter is not available on this book.' USING ERRCODE = '22023';
  END IF;

  IF v_uid IS NOT NULL AND v_uid = v_owner THEN
    SELECT count(*) INTO v_count FROM public.story_read_receipts AS r
    WHERE r.story_id = p_story_id;
    RETURN jsonb_build_object('recorded', false, 'read_count', v_count, 'owner_read', true);
  END IF;

  IF v_uid IS NOT NULL THEN
    -- A signed-in reader cannot switch browser tokens to count again.
    v_key := 'u:' || v_uid::text;
  ELSE
    IF p_reader_token IS NULL OR lower(p_reader_token) !~ '^[0-9a-f]{32}$' THEN
      RAISE EXCEPTION 'An anonymous read requires a 32-character hexadecimal browser token.'
        USING ERRCODE = '22023';
    END IF;
    v_key := 'a:' || md5(lower(p_reader_token));
  END IF;

  INSERT INTO public.story_read_receipts(story_id, reader_key)
  VALUES (p_story_id, v_key)
  ON CONFLICT (story_id, reader_key) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  SELECT count(*) INTO v_count FROM public.story_read_receipts AS r
  WHERE r.story_id = p_story_id;
  RETURN jsonb_build_object('recorded', v_inserted = 1, 'read_count', v_count, 'owner_read', false);
END;
$function$;

-- 4. No count can be forged through stories or a client-supplied count field.
-- A missing/ineligible ID yields no row, never even a zero-valued draft disclosure.
CREATE OR REPLACE FUNCTION public.kfics_story_stats(p_story_ids integer[])
RETURNS TABLE(story_id integer, read_count bigint, comment_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF public.is_feature_banned('all') THEN
    RAISE EXCEPTION 'Book social access is blocked.' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_story_ids), 0) > 100 THEN
    RAISE EXCEPTION 'Request statistics for at most 100 books.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT s.id,
      (SELECT count(*) FROM public.story_read_receipts AS r WHERE r.story_id = s.id),
      (SELECT count(*) FROM public.story_comments AS c WHERE c.story_id = s.id)
    FROM public.stories AS s
    WHERE s.id = ANY(p_story_ids)
      AND s.content_type = 'book'
      AND ((s.status = 'published' AND s.age_label <> 'R18') OR s.author_id = v_uid)
    ORDER BY s.id;
END;
$function$;

-- 5. Public-safe comment page. Profile fields are explicitly whitelisted; like
-- identities never leave the database. Replies count as real comments.
CREATE OR REPLACE FUNCTION public.kfics_list_story_comments(
  p_story_id integer,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(
  id bigint,
  story_id integer,
  author_id uuid,
  username text,
  body text,
  created_at timestamptz,
  parent_id bigint,
  reply_to text,
  like_count bigint,
  liked_by_me boolean,
  profiles jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, least(coalesce(p_offset, 0), 100000));
BEGIN
  IF public.is_feature_banned('all') THEN
    RAISE EXCEPTION 'Book social access is blocked.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.stories AS s
    WHERE s.id = p_story_id AND s.content_type = 'book'
      AND ((s.status = 'published' AND s.age_label <> 'R18') OR s.author_id = v_uid)
  ) THEN
    RAISE EXCEPTION 'Comments for this book are not available.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
    WITH page AS MATERIALIZED (
      SELECT c.id, c.story_id, c.author_id, c.username, c.body, c.created_at, c.parent_id
      FROM public.story_comments AS c
      WHERE c.story_id = p_story_id
      ORDER BY c.created_at ASC, c.id ASC
      LIMIT v_limit OFFSET v_offset
    )
    SELECT c.id, c.story_id, c.author_id, c.username, c.body, c.created_at, c.parent_id,
      parent.username AS reply_to,
      likes.n AS like_count,
      coalesce(likes.mine, false) AS liked_by_me,
      jsonb_build_object(
        'id', p.id,
        'display_name', p.display_name,
        'name_color', p.name_color,
        'avatar_path', p.avatar_path,
        'avatar_emoji', p.avatar_emoji,
        'avatar_design', p.avatar_design,
        'avatar_animation', p.avatar_animation
      ) AS profiles
    FROM page AS c
    JOIN public.profiles AS p ON p.id = c.author_id
    LEFT JOIN public.story_comments AS parent
      ON parent.id = c.parent_id AND parent.story_id = c.story_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS n, bool_or(l.user_id = v_uid) AS mine
      FROM public.story_comment_likes AS l WHERE l.comment_id = c.id
    ) AS likes
    ORDER BY c.created_at ASC, c.id ASC;
END;
$function$;

-- 6. Idempotent own-user like mutation. Locking the comment serializes mutations
-- for this comment, stabilizes the returned aggregate, and prevents delete races.
CREATE OR REPLACE FUNCTION public.kfics_set_comment_like(
  p_comment_id bigint,
  p_liked boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_story_id integer;
  v_count bigint;
  v_liked boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to like a comment.' USING ERRCODE = '42501';
  END IF;
  IF public.is_feature_banned('all') THEN
    RAISE EXCEPTION 'Book social access is blocked.' USING ERRCODE = '42501';
  END IF;
  IF p_liked IS NULL THEN
    RAISE EXCEPTION 'Specify whether this comment should be liked.' USING ERRCODE = '22023';
  END IF;
  SELECT c.story_id INTO v_story_id
  FROM public.story_comments AS c
  JOIN public.stories AS s ON s.id = c.story_id
  WHERE c.id = p_comment_id
    AND s.status = 'published' AND s.age_label <> 'R18' AND s.content_type = 'book'
  FOR NO KEY UPDATE OF c FOR SHARE OF s;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This comment is not available.' USING ERRCODE = '42501';
  END IF;

  IF p_liked THEN
    INSERT INTO public.story_comment_likes(comment_id, user_id)
    VALUES (p_comment_id, v_uid)
    ON CONFLICT (comment_id, user_id) DO NOTHING;
  ELSE
    DELETE FROM public.story_comment_likes AS l
    WHERE l.comment_id = p_comment_id AND l.user_id = v_uid;
  END IF;

  SELECT count(*), coalesce(bool_or(l.user_id = v_uid), false)
    INTO v_count, v_liked
  FROM public.story_comment_likes AS l WHERE l.comment_id = p_comment_id;
  RETURN jsonb_build_object('liked', v_liked, 'like_count', v_count);
END;
$function$;

-- 7. Notifications are created only for newly inserted comments, not backfilled.
CREATE TABLE IF NOT EXISTS public.kfics_notifications (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  story_id integer NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  comment_id bigint NOT NULL REFERENCES public.story_comments(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('comment', 'reply')),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (recipient_id, comment_id)
);
CREATE INDEX IF NOT EXISTS kfics_notifications_recipient_created_idx
  ON public.kfics_notifications(recipient_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS kfics_notifications_unread_idx
  ON public.kfics_notifications(recipient_id, story_id) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS kfics_notifications_actor_idx
  ON public.kfics_notifications(actor_id);
CREATE INDEX IF NOT EXISTS kfics_notifications_story_idx
  ON public.kfics_notifications(story_id);
CREATE INDEX IF NOT EXISTS kfics_notifications_comment_idx
  ON public.kfics_notifications(comment_id);

ALTER TABLE public.kfics_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.kfics_notifications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.kfics_notifications_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.kfics_notifications TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.kfics_notifications TO authenticated;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'kfics_notifications'
      AND policyname = 'kfics_notifications_select_own_eligible'
  ) THEN
    CREATE POLICY kfics_notifications_select_own_eligible
    ON public.kfics_notifications FOR SELECT TO authenticated
    USING (
      recipient_id = (SELECT auth.uid())
      AND NOT public.is_feature_banned('all')
      AND EXISTS (
        SELECT 1 FROM public.stories AS s
        WHERE s.id = kfics_notifications.story_id AND s.content_type = 'book'
          AND ((s.status = 'published' AND s.age_label <> 'R18') OR s.author_id = (SELECT auth.uid()))
      )
    );
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'kfics_notifications'
      AND policyname = 'kfics_notifications_update_own_eligible'
  ) THEN
    CREATE POLICY kfics_notifications_update_own_eligible
    ON public.kfics_notifications FOR UPDATE TO authenticated
    USING (
      recipient_id = (SELECT auth.uid())
      AND NOT public.is_feature_banned('all')
      AND EXISTS (
        SELECT 1 FROM public.stories AS s
        WHERE s.id = kfics_notifications.story_id AND s.content_type = 'book'
          AND ((s.status = 'published' AND s.age_label <> 'R18') OR s.author_id = (SELECT auth.uid()))
      )
    )
    WITH CHECK (
      recipient_id = (SELECT auth.uid())
      AND NOT public.is_feature_banned('all')
      AND EXISTS (
        SELECT 1 FROM public.stories AS s
        WHERE s.id = kfics_notifications.story_id AND s.content_type = 'book'
          AND ((s.status = 'published' AND s.age_label <> 'R18') OR s.author_id = (SELECT auth.uid()))
      )
    );
  END IF;
END;
$migration$;

CREATE OR REPLACE FUNCTION public.kfics_notify_story_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_owner uuid;
  v_parent_author uuid;
BEGIN
  SELECT s.author_id INTO v_owner FROM public.stories AS s WHERE s.id = NEW.story_id;
  IF v_owner IS NOT NULL AND v_owner <> NEW.author_id THEN
    INSERT INTO public.kfics_notifications(recipient_id, actor_id, story_id, comment_id, kind)
    VALUES (v_owner, NEW.author_id, NEW.story_id, NEW.id, 'comment')
    ON CONFLICT (recipient_id, comment_id) DO NOTHING;
  END IF;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT c.author_id INTO v_parent_author FROM public.story_comments AS c
    WHERE c.id = NEW.parent_id AND c.story_id = NEW.story_id;
    IF v_parent_author IS NOT NULL AND v_parent_author <> NEW.author_id THEN
      INSERT INTO public.kfics_notifications(recipient_id, actor_id, story_id, comment_id, kind)
      VALUES (v_parent_author, NEW.author_id, NEW.story_id, NEW.id, 'reply')
      ON CONFLICT (recipient_id, comment_id) DO NOTHING;
    END IF;
  END IF;
  -- If the book owner also authored the parent, the first notification wins:
  -- one 'comment' notification, never two rows for the same recipient/comment.
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.kfics_notify_story_comment() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER kfics_story_comments_notify
AFTER INSERT ON public.story_comments
FOR EACH ROW EXECUTE FUNCTION public.kfics_notify_story_comment();

CREATE OR REPLACE FUNCTION public.kfics_list_notifications(
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(
  id bigint,
  story_id integer,
  comment_id bigint,
  kind text,
  created_at timestamptz,
  read_at timestamptz,
  actor_name text,
  story_title text,
  body text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, least(coalesce(p_offset, 0), 100000));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to read notifications.' USING ERRCODE = '42501';
  END IF;
  IF public.is_feature_banned('all') THEN
    RAISE EXCEPTION 'Book social access is blocked.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT n.id, n.story_id, n.comment_id, n.kind, n.created_at, n.read_at,
      coalesce(nullif(btrim(a.display_name), ''), c.username) AS actor_name,
      s.title::text AS story_title, c.body
    FROM public.kfics_notifications AS n
    JOIN public.stories AS s ON s.id = n.story_id
    JOIN public.story_comments AS c ON c.id = n.comment_id AND c.story_id = n.story_id
    JOIN public.profiles AS a ON a.id = n.actor_id
    WHERE n.recipient_id = v_uid
      AND s.content_type = 'book'
      AND ((s.status = 'published' AND s.age_label <> 'R18') OR s.author_id = v_uid)
    ORDER BY n.created_at DESC, n.id DESC
    LIMIT v_limit OFFSET v_offset;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kfics_notification_count()
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_count bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to read notifications.' USING ERRCODE = '42501';
  END IF;
  IF public.is_feature_banned('all') THEN
    RAISE EXCEPTION 'Book social access is blocked.' USING ERRCODE = '42501';
  END IF;
  SELECT count(*) INTO v_count
  FROM public.kfics_notifications AS n
  JOIN public.stories AS s ON s.id = n.story_id
  JOIN public.story_comments AS c ON c.id = n.comment_id AND c.story_id = n.story_id
  JOIN public.profiles AS a ON a.id = n.actor_id
  WHERE n.recipient_id = v_uid AND n.read_at IS NULL
    AND s.content_type = 'book'
    AND ((s.status = 'published' AND s.age_label <> 'R18') OR s.author_id = v_uid);
  RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.kfics_mark_notifications_read(p_ids bigint[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_changed integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to mark notifications read.' USING ERRCODE = '42501';
  END IF;
  IF public.is_feature_banned('all') THEN
    RAISE EXCEPTION 'Book social access is blocked.' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_ids), 0) > 100 THEN
    RAISE EXCEPTION 'Mark at most 100 notification IDs, or omit IDs to mark all.'
      USING ERRCODE = '22023';
  END IF;
  -- NULL marks ALL own currently eligible unread rows, not only a fetched page.
  -- Empty arrays mark none. Foreign IDs can never affect another recipient.
  UPDATE public.kfics_notifications AS n
  SET read_at = now()
  FROM public.stories AS s, public.story_comments AS c, public.profiles AS a
  WHERE n.recipient_id = v_uid AND n.read_at IS NULL
    AND (p_ids IS NULL OR n.id = ANY(p_ids))
    AND s.id = n.story_id AND s.content_type = 'book'
    AND ((s.status = 'published' AND s.age_label <> 'R18') OR s.author_id = v_uid)
    AND c.id = n.comment_id AND c.story_id = n.story_id
    AND a.id = n.actor_id;
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  RETURN v_changed;
END;
$function$;

-- Explicit function ACLs, including revoking any prior default/public grants.
REVOKE ALL ON FUNCTION public.kfics_record_story_read(integer, integer, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kfics_story_stats(integer[])
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kfics_list_story_comments(integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kfics_set_comment_like(bigint, boolean)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kfics_list_notifications(integer, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kfics_notification_count()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.kfics_mark_notifications_read(bigint[])
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.kfics_record_story_read(integer, integer, text)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kfics_story_stats(integer[])
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kfics_list_story_comments(integer, integer, integer)
  TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kfics_set_comment_like(bigint, boolean)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.kfics_list_notifications(integer, integer)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.kfics_notification_count()
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.kfics_mark_notifications_read(bigint[])
  TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
