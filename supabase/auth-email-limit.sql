-- ============================================================
-- حدّ رسائل المصادقة لكل مستخدم — يُفرض في القاعدة
-- عدّاد واحد لكل مستخدم/بريد عبر كل الإجراءات:
--   إعادة إرسال التأكيد، إعادة تعيين كلمة المرور، طلب تغيير البريد.
-- 4 رسائل في الساعة (نافذة متحركة) + 10 دقائق بين كل رسالتين.
-- سقف المشروع 10 في الساعة، فلا يستهلك حساب واحد أكثر من حصته.
-- ============================================================

create table if not exists public.auth_email_log (
  id           bigserial primary key,
  email        text not null,
  user_id      uuid,
  kind         text not null check (kind in ('resend','reset','email_change')),
  requested_at timestamptz not null default now()
);

create index if not exists auth_email_log_email_idx
  on public.auth_email_log (lower(email), requested_at desc);

alter table public.auth_email_log enable row level security;
revoke all on public.auth_email_log from anon, authenticated;

create or replace function public.request_auth_email(target_email text, kind text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  last_at    timestamptz;
  hour_count int;
  wait_s     int;
  k          text;
begin
  k := coalesce(nullif(kind, ''), 'resend');
  if k not in ('resend','reset','email_change') then
    raise exception 'نوع غير معروف' using errcode = '22023';
  end if;
  if target_email is null or position('@' in target_email) = 0 then
    raise exception 'بريد غير صالح' using errcode = '22023';
  end if;

  -- رسالة واحدة كل 10 دقائق (أي إجراء)
  select max(requested_at) into last_at
  from public.auth_email_log
  where lower(email) = lower(target_email)
    and requested_at > now() - interval '10 minutes';

  if last_at is not null then
    wait_s := greatest(1, ceil(extract(epoch from (last_at + interval '10 minutes' - now())))::int);
    return jsonb_build_object('ok', false, 'reason', 'cooldown', 'wait_seconds', wait_s);
  end if;

  -- 4 رسائل كحد أقصى في الساعة، بغض النظر عن نوع الإجراء
  select count(*) into hour_count
  from public.auth_email_log
  where lower(email) = lower(target_email)
    and requested_at > now() - interval '1 hour';

  if hour_count >= 4 then
    return jsonb_build_object('ok', false, 'reason', 'hourly', 'wait_seconds', 3600);
  end if;

  insert into public.auth_email_log (email, user_id, kind)
  values (lower(target_email), auth.uid(), k);

  return jsonb_build_object('ok', true, 'remaining_this_hour', 4 - hour_count - 1);
end $$;

grant execute on function public.request_auth_email(text, text) to anon, authenticated;
