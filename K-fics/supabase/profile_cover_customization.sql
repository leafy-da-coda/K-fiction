-- K-fics profile pictures and customizable book covers.
-- Additive only: keeps existing table policies and public story/profile reads intact.

alter table public.profiles add column if not exists avatar_path text;
alter table public.stories add column if not exists cover_image_path text;
alter table public.stories add column if not exists cover_font text not null default 'serif';

alter table public.stories drop constraint if exists stories_cover_font_allowed;
alter table public.stories add constraint stories_cover_font_allowed
  check (cover_font in ('serif', 'sans', 'display'));

-- social_features.sql revokes table-wide profile UPDATE, so grant only the new self-editable field.
grant update (avatar_path) on public.profiles to authenticated;

-- Public read URLs are intentional for profile pictures and published-book covers.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kfics-media', 'kfics-media', true, 5242880, array['image/jpeg','image/png','image/webp']::text[])
on conflict (id) do update set
  name = excluded.name,
  public = true,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Objects are stored as {auth.uid()}/{avatars|covers}/{random-file}.{jpg|png|webp}.
drop policy if exists kfics_media_owner_insert on storage.objects;
create policy kfics_media_owner_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'kfics-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] in ('avatars', 'covers')
);

drop policy if exists kfics_media_owner_update on storage.objects;
create policy kfics_media_owner_update on storage.objects
for update to authenticated
using (
  bucket_id = 'kfics-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] in ('avatars', 'covers')
)
with check (
  bucket_id = 'kfics-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] in ('avatars', 'covers')
);

drop policy if exists kfics_media_owner_delete on storage.objects;
create policy kfics_media_owner_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'kfics-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] in ('avatars', 'covers')
);
