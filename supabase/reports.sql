-- ============================================================
-- البلاغات + نشر التعليقات فورًا
-- ============================================================

-- 1) التعليق يُنشر فورًا: نقبل الحالتين (معتمد فورًا، أو معلّق لو أوقعه مرشّح الكلمات)
drop policy if exists comments_insert_own on public.comments;
create policy comments_insert_own on public.comments
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and status in ('approved','pending')
    and approved_at is null
    and approved_by is null
  );

-- 2) جدول البلاغات
create table if not exists public.reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  item_type   text not null check (item_type in ('novel','chapter','comment','donation')),
  item_id     text not null,
  reason      text not null check (reason in ('spam','abuse','copyright','broken','other')),
  note        text check (note is null or char_length(note) <= 300),
  status      text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at  timestamptz not null default now(),
  resolved_by uuid references public.profiles(id),
  resolved_at timestamptz,
  unique (user_id, item_type, item_id)
);

alter table public.reports enable row level security;
grant select, insert, update on public.reports to authenticated;
revoke all on public.reports from anon;

drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'open');

drop policy if exists reports_select_own on public.reports;
create policy reports_select_own on public.reports
  for select to authenticated using (user_id = auth.uid());

drop policy if exists reports_select_staff on public.reports;
create policy reports_select_staff on public.reports
  for select to authenticated using (public.is_staff());

drop policy if exists reports_update_staff on public.reports;
create policy reports_update_staff on public.reports
  for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- 3) حد معدل البلاغات: 10 في الساعة
create or replace function public.reports_rate_limit()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare cnt int;
begin
  select count(*) into cnt from public.reports
   where user_id = new.user_id and created_at > now() - interval '1 hour';
  if cnt >= 10 then
    raise exception 'وصلت للحد الأقصى من البلاغات في الساعة' using errcode = '42903';
  end if;
  return new;
end $$;

drop trigger if exists reports_rate_limit_trg on public.reports;
create trigger reports_rate_limit_trg before insert on public.reports
for each row execute function public.reports_rate_limit();

select 'reports_table' as chk, (to_regclass('public.reports') is not null)::text as res
union all select 'insert_policy', coalesce((select pg_get_expr(polwithcheck, polrelid) from pg_policy where polrelid='public.comments'::regclass and polname='comments_insert_own'),'none');
