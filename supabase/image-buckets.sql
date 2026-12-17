-- ============================================================
-- مخازن الصور: الأغلفة وصور الفصول
-- قراءة عامة للصور، وكتابة للموظفين فقط (RLS على storage.objects).
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('covers', 'covers', true, 2097152, array['image/png','image/jpeg','image/webp']),
  ('chapter-images', 'chapter-images', true, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- قراءة: الصور عامة
drop policy if exists media_read on storage.objects;
create policy media_read on storage.objects
  for select to anon, authenticated
  using (bucket_id in ('covers','chapter-images'));

-- كتابة: الموظفون فقط (owner/admin/moderator)
drop policy if exists media_write_staff on storage.objects;
create policy media_write_staff on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('covers','chapter-images')
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('owner','admin','moderator')
    )
  );

drop policy if exists media_update_staff on storage.objects;
create policy media_update_staff on storage.objects
  for update to authenticated
  using (
    bucket_id in ('covers','chapter-images')
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('owner','admin','moderator')
    )
  );

drop policy if exists media_delete_staff on storage.objects;
create policy media_delete_staff on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('covers','chapter-images')
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('owner','admin','moderator')
    )
  );
