-- Profile emoji and face avatars are stored as plain text and small, validated JSON.
-- The image-upload path remains unchanged.
alter table public.profiles add column if not exists avatar_emoji text;
alter table public.profiles add column if not exists avatar_design jsonb;

alter table public.profiles drop constraint if exists profiles_avatar_emoji_length;
alter table public.profiles add constraint profiles_avatar_emoji_length
  check (avatar_emoji is null or char_length(avatar_emoji) <= 16);
alter table public.profiles drop constraint if exists profiles_avatar_design_object;
alter table public.profiles add constraint profiles_avatar_design_object
  check (avatar_design is null or jsonb_typeof(avatar_design) = 'object');

grant update (avatar_emoji, avatar_design) on public.profiles to authenticated;

-- The writer-facing generator and its allowance ledger have been retired.
drop function if exists public.reserve_ai_chapter_generation(integer);
drop function if exists public.get_ai_chapter_generation_context(uuid);
drop function if exists public.validate_ai_chapter_generation(uuid);
drop function if exists public.finish_ai_chapter_generation(uuid, text, text, text);
drop function if exists public.release_ai_chapter_generation(uuid);
drop table if exists public.ai_chapter_generations;
