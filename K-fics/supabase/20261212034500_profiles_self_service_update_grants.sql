-- Restore self-service profile editing without reopening role, XP, or identity columns.
-- RLS continues to restrict UPDATE rows to auth.uid() = profiles.id.

revoke all privileges on table public.profiles from anon, authenticated;
revoke update (display_name, bio, username, avatar_path, avatar_emoji, avatar_design, avatar_animation)
  on table public.profiles from anon, authenticated;

grant select on table public.profiles to anon, authenticated;
grant update (display_name, bio, username, avatar_path, avatar_emoji, avatar_design, avatar_animation)
  on table public.profiles to authenticated;
