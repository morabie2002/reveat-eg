-- ============================================================
-- صلاحية تعديل المحتوى (content.edit)
-- تُمنح من المالك فقط، وتُفحص في القاعدة وفي Edge Function.
-- شغّل هذا الملف في SQL Editor داخل مشروع RewayatEG.
-- ============================================================

-- ---------- 1) جدول المحرّرين ----------
create table if not exists public.content_editors (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  granted_by uuid references public.profiles(id),
  granted_at timestamptz not null default now()
);

alter table public.content_editors enable row level security;
revoke insert, update, delete on public.content_editors from anon, authenticated;
grant select on public.content_editors to authenticated;

drop policy if exists content_editors_select_own on public.content_editors;
create policy content_editors_select_own on public.content_editors
  for select to authenticated using (user_id = auth.uid());

-- ---------- 2) الفحص ----------
-- المالك يملك الصلاحية دائمًا. غيره يملكها فقط إذا أُضيف إلى الجدول.
-- المدير (admin) لا يملكها تلقائيًا: التعديل على المحتوى يحتاج منحًا صريحًا.
create or replace function public.can_edit_content()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select role = 'owner' from public.profiles where id = auth.uid()),
    false
  ) or exists (select 1 from public.content_editors where user_id = auth.uid());
$$;

grant execute on function public.can_edit_content() to authenticated;

-- ---------- 3) المنح والسحب (مالك فقط) ----------
create or replace function public.set_content_editor(target uuid, allow boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.current_role() is distinct from 'owner' then
    raise exception 'not allowed: owner only' using errcode = '42501';
  end if;

  if target is null then
    raise exception 'target required' using errcode = '22004';
  end if;

  if allow then
    insert into public.content_editors (user_id, granted_by)
    values (target, auth.uid())
    on conflict (user_id) do update
      set granted_by = excluded.granted_by, granted_at = now();
  else
    delete from public.content_editors where user_id = target;
  end if;
end $$;

grant execute on function public.set_content_editor(uuid, boolean) to authenticated;

-- ---------- 4) قائمة المحرّرين للوحة ----------
create or replace function public.list_content_editors()
returns table (user_id uuid, display_name text, granted_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select e.user_id, p.display_name, e.granted_at
  from public.content_editors e
  join public.profiles p on p.id = e.user_id
  where public.can_edit_content()
  order by e.granted_at desc;
$$;

grant execute on function public.list_content_editors() to authenticated;
