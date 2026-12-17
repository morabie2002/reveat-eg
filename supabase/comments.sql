-- ============================================================
-- تعليقات القرّاء — جدول + صلاحيات (Supabase / RLS)
-- شغّل هذا الملف في SQL Editor داخل مشروع RewayatEG.
-- القاعدة هي التي تفرض القواعد؛ الواجهة لا تفرض شيئاً.
-- ============================================================

-- دالة مساعدة: دور المستخدم الحالي (security definer لتفادي الاستدعاء الذاتي في السياسات)
create or replace function public.current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

-- دالة مساعدة: هل يملك المستخدم صلاحية معيّنة؟
create or replace function public.has_perm(perm text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select (role in ('owner','admin')) or (perm = any(coalesce(permissions, '{}')))
     from public.profiles where id = auth.uid()),
    false);
$$;

-- الجدول
create table if not exists public.comments (
  id           uuid primary key default gen_random_uuid(),
  novel_slug   text not null,
  chapter_id   text not null,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  parent_id    uuid references public.comments(id) on delete cascade,
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  status       text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at   timestamptz not null default now(),
  approved_at  timestamptz,
  approved_by  uuid references public.profiles(id)
);

-- نطاق التعليق: على الرواية كاملة أو على فصل بعينه (لا يختلطان)
alter table public.comments
  add column if not exists scope text not null default 'chapter'
  check (scope in ('novel','chapter'));

create index if not exists comments_chapter_idx
  on public.comments (novel_slug, scope, chapter_id, status, created_at desc);

alter table public.comments enable row level security;

-- المشروع لا يمنح الجداول الجديدة للـAPI تلقائياً: المنح صريح
grant select on public.comments to anon;
grant select, insert, update, delete on public.comments to authenticated;
-- إزالة صلاحيات PUBLIC الافتراضية التي لا يحتاجها الـAPI
revoke truncate, references, trigger on public.comments from anon, authenticated;
revoke truncate, references, trigger on public.comments from public;

-- 1) القراءة العامة: المعتمد فقط
drop policy if exists comments_select_approved on public.comments;
create policy comments_select_approved on public.comments
  for select to anon, authenticated
  using (status = 'approved');

-- 2) المشرفون والمالك: يرون كل شيء (بما فيه قيد المراجعة)
drop policy if exists comments_select_staff on public.comments;
create policy comments_select_staff on public.comments
  for select to authenticated
  using (public.has_perm('comments.moderate'));

-- 3) الإرسال: مستخدم مسجّل فقط، وبحالة انتظار دائماً، وله وحده
drop policy if exists comments_insert_own on public.comments;
create policy comments_insert_own on public.comments
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and approved_at is null
    and approved_by is null
  );

-- 4) الاعتماد/الرفض/الحذف: من يملك comments.moderate فقط
drop policy if exists comments_moderate_update on public.comments;
create policy comments_moderate_update on public.comments
  for update to authenticated
  using (public.has_perm('comments.moderate'))
  with check (public.has_perm('comments.moderate'));

drop policy if exists comments_moderate_delete on public.comments;
create policy comments_moderate_delete on public.comments
  for delete to authenticated
  using (public.has_perm('comments.moderate'));

-- 5) صاحب التعليق يرى تعليقه (ليعرف أنه قيد المراجعة)
drop policy if exists comments_select_own on public.comments;
create policy comments_select_own on public.comments
  for select to authenticated
  using (user_id = auth.uid());
