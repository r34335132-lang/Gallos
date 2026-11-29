-- Asegura que lo publicado desde el admin web se pueda subir y leer
-- en la app publica (misma base de datos / bucket img).

-- 1) Bucket publico de imagenes
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'img',
  'img',
  true,
  52428800,
  array[
    'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
    'video/mp4', 'video/quicktime', 'video/webm'
  ]
)
on conflict (id) do update
set public = excluded.public;

-- Lectura publica del bucket (la app y la web sin login).
drop policy if exists "public_read_img" on storage.objects;
create policy "public_read_img"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'img');

-- Staff puede subir / actualizar / borrar archivos del bucket.
drop policy if exists "staff_upload_img" on storage.objects;
create policy "staff_upload_img"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'img'
    and public.current_app_role() in ('admin', 'comunicacion', 'capturista', 'entrenador')
  );

drop policy if exists "staff_update_img" on storage.objects;
create policy "staff_update_img"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'img'
    and public.current_app_role() in ('admin', 'comunicacion', 'capturista', 'entrenador')
  )
  with check (
    bucket_id = 'img'
    and public.current_app_role() in ('admin', 'comunicacion', 'capturista', 'entrenador')
  );

drop policy if exists "staff_delete_img" on storage.objects;
create policy "staff_delete_img"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'img'
    and public.current_app_role() in ('admin', 'comunicacion')
  );

-- 2) Patrocinadores: lectura publica + gestion staff (por si falto la migracion anterior).
alter table if exists public.sponsors enable row level security;

drop policy if exists "public_can_read_sponsors" on public.sponsors;
create policy "public_can_read_sponsors"
  on public.sponsors
  for select
  to anon, authenticated
  using (true);

drop policy if exists "communication_can_manage_sponsors" on public.sponsors;
create policy "communication_can_manage_sponsors"
  on public.sponsors
  for all
  to authenticated
  using (public.current_app_role() in ('admin', 'comunicacion'))
  with check (public.current_app_role() in ('admin', 'comunicacion'));

-- 3) Noticias / galeria: asegurar update + insert para admin/comunicacion.
drop policy if exists "communication_can_insert_news" on public.news;
create policy "communication_can_insert_news"
  on public.news
  for insert
  to authenticated
  with check (public.current_app_role() in ('admin', 'comunicacion'));

drop policy if exists "communication_can_update_news" on public.news;
create policy "communication_can_update_news"
  on public.news
  for update
  to authenticated
  using (public.current_app_role() in ('admin', 'comunicacion'))
  with check (public.current_app_role() in ('admin', 'comunicacion'));

drop policy if exists "public_can_read_news" on public.news;
create policy "public_can_read_news"
  on public.news
  for select
  to anon, authenticated
  using (true);

drop policy if exists "public_can_read_gallery_photos" on public.gallery_photos;
create policy "public_can_read_gallery_photos"
  on public.gallery_photos
  for select
  to anon, authenticated
  using (true);

drop policy if exists "communication_can_insert_gallery_photos" on public.gallery_photos;
create policy "communication_can_insert_gallery_photos"
  on public.gallery_photos
  for insert
  to authenticated
  with check (public.current_app_role() in ('admin', 'comunicacion'));

drop policy if exists "communication_can_update_gallery_photos" on public.gallery_photos;
create policy "communication_can_update_gallery_photos"
  on public.gallery_photos
  for update
  to authenticated
  using (public.current_app_role() in ('admin', 'comunicacion'))
  with check (public.current_app_role() in ('admin', 'comunicacion'));

drop policy if exists "communication_can_delete_gallery_photos" on public.gallery_photos;
create policy "communication_can_delete_gallery_photos"
  on public.gallery_photos
  for delete
  to authenticated
  using (public.current_app_role() in ('admin', 'comunicacion'));
