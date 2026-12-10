-- Persist the complete drawn avatar animation while keeping the existing RLS
-- policies and per-column profile update grants unchanged.
alter table public.profiles add column if not exists avatar_animation jsonb;

alter table public.profiles drop constraint if exists profiles_avatar_animation_format;
alter table public.profiles add constraint profiles_avatar_animation_format
  check (
    avatar_animation is null
    or (
      jsonb_typeof(avatar_animation) = 'object'
      and avatar_animation->'version' = '1'::jsonb
      and avatar_animation->'frame_ms' = '400'::jsonb
      and case
        when jsonb_typeof(avatar_animation->'frames') = 'array'
          then jsonb_array_length(avatar_animation->'frames') between 1 and 12
        else false
      end
      and octet_length(avatar_animation::text) <= 16000
    )
  );

-- Existing social_features policies and column grants restrict profile edits
-- to a user's own row. This grants access only to the new animation column.
grant update (avatar_animation) on public.profiles to authenticated;
