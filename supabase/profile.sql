-- ============================================================
-- ملف القارئ: قراءات الفصول، الألقاب والشارات، الصورة الشخصية، تفاعلات التعليقات
-- شغّل هذا الملف في SQL Editor داخل مشروع RewayatEG.
-- القاعدة تفرض القواعد؛ الواجهة تعرض فقط.
-- ============================================================

-- هل المستخدم الحالي من الإدارة (مالك أو مدير)؟
create or replace function public.is_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select role in ('owner','admin') from public.profiles where id = auth.uid()), false);
$$;

-- ---------- 1) قراءات الفصول (سجل قراءة حقيقي) ----------
create table if not exists public.chapter_reads (
  user_id       uuid not null references public.profiles(id) on delete cascade,
  novel_slug    text not null,
  chapter_id    text not null,
  first_read_at timestamptz not null default now(),
  last_read_at  timestamptz not null default now(),
  completed     boolean not null default false,
  primary key (user_id, novel_slug, chapter_id)
);

alter table public.chapter_reads enable row level security;
grant select, insert, update on public.chapter_reads to authenticated;
revoke all on public.chapter_reads from anon;

drop policy if exists reads_select_own on public.chapter_reads;
create policy reads_select_own on public.chapter_reads
  for select to authenticated using (user_id = auth.uid());

drop policy if exists reads_insert_own on public.chapter_reads;
create policy reads_insert_own on public.chapter_reads
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists reads_update_own on public.chapter_reads;
create policy reads_update_own on public.chapter_reads
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists reads_staff_select on public.chapter_reads;
create policy reads_staff_select on public.chapter_reads
  for select to authenticated using (public.is_staff());

-- ---------- 2) الألقاب والشارات الممنوحة ----------
create table if not exists public.profile_grants (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('title','badge')),
  key        text not null,
  label      text not null,
  source     text not null check (source in ('support','role','staff')),
  granted_by uuid references public.profiles(id),
  granted_at timestamptz not null default now(),
  unique (user_id, kind, key)
);

alter table public.profile_grants enable row level security;
grant select on public.profile_grants to anon, authenticated;
revoke insert, update, delete on public.profile_grants from anon, authenticated;

drop policy if exists grants_select_all on public.profile_grants;
create policy grants_select_all on public.profile_grants
  for select to anon, authenticated using (true);

-- المنح والإلغاء عبر دوال محمية فقط (لا كتابة مباشرة من الواجهة)
create or replace function public.grant_badge(target uuid, gkind text, gkey text, glabel text, gsource text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'not allowed: staff only' using errcode = '42501';
  end if;
  if gkind not in ('title','badge') then raise exception 'bad kind'; end if;
  if gsource not in ('support','role','staff') then raise exception 'bad source'; end if;
  insert into public.profile_grants (user_id, kind, key, label, source, granted_by)
  values (target, gkind, gkey, glabel, gsource, auth.uid())
  on conflict (user_id, kind, key) do update
    set label = excluded.label, source = excluded.source,
        granted_by = excluded.granted_by, granted_at = now();
end $$;

create or replace function public.revoke_badge(target uuid, gkind text, gkey text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'not allowed: staff only' using errcode = '42501';
  end if;
  delete from public.profile_grants where user_id = target and kind = gkind and key = gkey;
end $$;

grant execute on function public.grant_badge(uuid, text, text, text, text) to authenticated;
grant execute on function public.revoke_badge(uuid, text, text) to authenticated;

-- ---------- 3) حقول الملف الشخصي ----------
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists bio text;

-- تعديل الاسم الظاهر والصورة فقط، عبر دالة محمية (لا يمكن تعديل الدور أو الصلاحيات)
create or replace function public.update_my_profile(new_display_name text, new_avatar_url text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update public.profiles
     set display_name = coalesce(nullif(btrim(coalesce(new_display_name, '')), ''), display_name),
         avatar_url   = coalesce(nullif(btrim(coalesce(new_avatar_url, '')), ''), avatar_url),
         updated_at   = now()
   where id = auth.uid();
end $$;

grant execute on function public.update_my_profile(text, text) to authenticated;

-- ---------- 4) تفاعلات التعليقات ----------
create table if not exists public.comment_reactions (
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 8),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id, emoji)
);

alter table public.comment_reactions enable row level security;
grant select on public.comment_reactions to anon, authenticated;
grant insert, delete on public.comment_reactions to authenticated;

drop policy if exists reactions_select on public.comment_reactions;
create policy reactions_select on public.comment_reactions
  for select to anon, authenticated using (true);

drop policy if exists reactions_insert_own on public.comment_reactions;
create policy reactions_insert_own on public.comment_reactions
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists reactions_delete_own on public.comment_reactions;
create policy reactions_delete_own on public.comment_reactions
  for delete to authenticated using (user_id = auth.uid());

-- ---------- 5) مخزن الصور الشخصية ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 524288, array['image/png','image/jpeg','image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 524288,
      allowed_mime_types = array['image/png','image/jpeg','image/webp'];

drop policy if exists avatars_read on storage.objects;
create policy avatars_read on storage.objects
  for select using (bucket_id = 'avatars');

drop policy if exists avatars_insert_own on storage.objects;
create policy avatars_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists avatars_update_own on storage.objects;
create policy avatars_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists avatars_delete_own on storage.objects;
create policy avatars_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
