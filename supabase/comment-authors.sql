-- ============================================================
-- بيانات كاتب التعليق — بلا فتح جدول profiles للعامة
-- يعيد فقط: الاسم الظاهر، الصورة، أعلى شارة/لقب، والدور كتسمية.
-- لا بريد ولا أدوار داخلية ولا أي عمود آخر.
-- ============================================================

create or replace function public.comment_authors(ids uuid[])
returns table (
  user_id      uuid,
  display_name text,
  avatar_url   text,
  badge        text,
  role_label   text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id,
    coalesce(nullif(btrim(p.display_name), ''), 'قارئ') as display_name,
    p.avatar_url,
    (select g.label
       from public.profile_grants g
      where g.user_id = p.id
      order by (g.kind = 'title') desc, g.granted_at desc
      limit 1) as badge,
    case p.role
      when 'owner' then 'مالك'
      when 'admin' then 'إدارة'
      when 'moderator' then 'مشرف'
      else null
    end as role_label
  from public.profiles p
  where p.id = any(ids);
$$;

grant execute on function public.comment_authors(uuid[]) to anon, authenticated;
