-- ============================================================
-- تقوية أمنية حسب تقرير التدقيق: حدود المعدل، كتالوج الفصول، قيود الملف
-- ============================================================

-- 1) حد معدل التعليقات: تعليق كل 30 ثانية على الأكثر، و20 تعليقًا في اليوم
create or replace function public.comments_rate_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare last_at timestamptz; cnt int;
begin
  select max(created_at) into last_at from public.comments where user_id = new.user_id;
  if last_at is not null and now() - last_at < interval '30 seconds' then
    raise exception 'انتظر قليلًا قبل إرسال تعليق آخر' using errcode = '42901';
  end if;
  select count(*) into cnt from public.comments
   where user_id = new.user_id and created_at > now() - interval '1 day';
  if cnt >= 20 then
    raise exception 'وصلت للحد اليومي (20 تعليقًا)' using errcode = '42902';
  end if;
  return new;
end $$;

drop trigger if exists comments_rate_limit_trg on public.comments;
create trigger comments_rate_limit_trg before insert on public.comments
for each row execute function public.comments_rate_limit();

-- 2) سجل التدقيق: لا كتابة مباشرة من أي مستخدم
do $$
begin
  if to_regclass('public.admin_audit_log') is not null then
    execute 'revoke insert, update, delete on public.admin_audit_log from authenticated, anon';
  end if;
end $$;

-- 3) مخزن الصور: منع سرد المجلد للجميع، والقراءة المباشرة للأجسام تبقى تعمل
drop policy if exists avatars_read on storage.objects;
create policy avatars_read on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- 4) قيود على حقول الملف
alter table public.profiles drop constraint if exists profiles_display_name_len;
alter table public.profiles add constraint profiles_display_name_len
  check (display_name is null or char_length(display_name) <= 60);
alter table public.profiles drop constraint if exists profiles_bio_len;
alter table public.profiles add constraint profiles_bio_len
  check (bio is null or char_length(bio) <= 500);
alter table public.profiles drop constraint if exists profiles_avatar_url_host;
alter table public.profiles add constraint profiles_avatar_url_host
  check (avatar_url is null or avatar_url = '' or
         avatar_url like 'https://qckefrvwbsspldsjceod.supabase.co/storage/v1/object/public/avatars/%');

-- 5) كتالوج الفصول: لا تُقبل قراءة فصل غير موجود في المكتبة
create table if not exists public.chapter_catalog (
  novel_slug text not null,
  chapter_id text not null,
  primary key (novel_slug, chapter_id)
);
alter table public.chapter_catalog enable row level security;
grant select on public.chapter_catalog to anon, authenticated;
grant insert, update, delete on public.chapter_catalog to authenticated;

drop policy if exists catalog_read on public.chapter_catalog;
create policy catalog_read on public.chapter_catalog
  for select to anon, authenticated using (true);

drop policy if exists catalog_write_staff on public.chapter_catalog;
create policy catalog_write_staff on public.chapter_catalog
  for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

insert into public.chapter_catalog (novel_slug, chapter_id) values
  ('shadow-of-the-last-city','1'),
  ('shadow-of-the-last-city','2'),
  ('shadow-of-the-last-city','3'),
  ('shadow-of-the-last-city','4'),
  ('unread-letters','1'),
  ('unread-letters','2'),
  ('unread-letters','3'),
  ('when-the-sea-sleeps','1'),
  ('when-the-sea-sleeps','2'),
  ('when-the-sea-sleeps','3')
on conflict do nothing;

create or replace function public.chapter_reads_validate()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (
    select 1 from public.chapter_catalog c
     where c.novel_slug = new.novel_slug and c.chapter_id = new.chapter_id
  ) then
    raise exception 'فصل غير معروف: % / %', new.novel_slug, new.chapter_id using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists chapter_reads_validate_trg on public.chapter_reads;
create trigger chapter_reads_validate_trg before insert or update on public.chapter_reads
for each row execute function public.chapter_reads_validate();

select 'catalog_rows' as chk, (select count(*)::text from public.chapter_catalog) as res
union all select 'avatar_policy', coalesce((select string_agg(policyname||':'||cmd,',') from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'avatars%'),'none')
union all select 'comment_triggers', coalesce((select string_agg(tgname,',') from pg_trigger where tgrelid='public.comments'::regclass and not tgisinternal),'none');
