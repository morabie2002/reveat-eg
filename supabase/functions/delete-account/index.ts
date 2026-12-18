/* ============================================================
   delete-account — يحذف صاحب الطلب حسابَه حذفًا فعليًا
   ------------------------------------------------------------
   - لا يقبل إلا جلسة صاحب الحساب نفسه: يُقرأ المستخدم من
     /auth/v1/user بجلسة الطالب، ثم يُحذف ذلك المعرّف وحده.
   - لا يوجد تمرير معرّف في الجسم: لا يستطيع أحد حذف حساب غيره.
   - الحذف حقيقي من Auth، وprofiles وما يتفرع عنه يسقط بالتتابع.
   - المالك محميّ: حذف حساب المالك يترك الموقع بلا مالك.
   - صور الحساب في مخزن avatars تُحذف قبله بمفتاح الخدمة.
   ============================================================ */

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function fail(status: number, code: string, message: string) {
  return json(status, { ok: false, code, error: message });
}

function svcHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, ...extra };
}

/* حذف كل صور المستخدم في مخزن avatars تحت مجلده */
async function deleteAvatarFolder(userId: string) {
  const removed: string[] = [];
  const failed: string[] = [];
  const stack: string[] = [userId];
  while (stack.length) {
    const prefix = stack.pop() as string;
    const lr = await fetch(`${SUPABASE_URL}/storage/v1/object/list/avatars`, {
      method: 'POST',
      headers: svcHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix, limit: 1000, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!lr.ok) { failed.push(`${prefix} (list ${lr.status})`); continue; }
    const items = (await lr.json()) as Array<{ name: string; id?: string | null }>;
    for (const it of items) {
      const p = prefix ? `${prefix}/${it.name}` : it.name;
      if (it.id === null || it.id === undefined) { stack.push(p); continue; }
      const encoded = p.split('/').map((s) => encodeURIComponent(s)).join('/');
      const dr = await fetch(`${SUPABASE_URL}/storage/v1/object/avatars/${encoded}`, {
        method: 'DELETE',
        headers: svcHeaders(),
      });
      if (dr.ok) removed.push(p); else failed.push(`${p} (${dr.status})`);
    }
  }
  return { removed, failed };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, 'METHOD', 'استخدم POST فقط.');

  if (!SERVICE_KEY) {
    return fail(500, 'NO_SECRET',
      'مفتاح الخدمة غير متاح في أسرار الدالة، لذلك لا يمكن حذف الحساب. أبلغ المالك.');
  }

  const auth = req.headers.get('Authorization') || '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return fail(401, 'NO_SESSION', 'سجّل الدخول أولًا لحذف حسابك.');

  /* ---------- من أنت؟ من جلسة الطالب نفسه ---------- */
  const me = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${jwt}` },
  });
  if (!me.ok) return fail(401, 'BAD_SESSION', 'الجلسة غير صالحة. سجّل الدخول من جديد.');
  const user = await me.json();
  const id = String(user.id || '');
  if (!id) return fail(401, 'BAD_SESSION', 'الجلسة غير صالحة. سجّل الدخول من جديد.');

  /* ---------- المالك محميّ ---------- */
  const pr = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${id}&select=role`, {
    headers: svcHeaders(),
  });
  if (pr.ok) {
    const rows = (await pr.json()) as Array<{ role?: string }>;
    if (rows && rows[0] && rows[0].role === 'owner') {
      return fail(403, 'OWNER_PROTECTED',
        'حساب المالك لا يُحذف من هنا: سيترك الموقع بلا مالك. انقل الملكية أولًا.');
    }
  }

  /* ---------- إفراغ المراجع التي لا تُحذف تلقائيًا ----------
     الأعمدة الأربعة (comments.approved_by, reports.resolved_by,
     content_editors.granted_by, profile_grants.granted_by) بلا ON DELETE،
     فتبقى إشارة إلى صف سيُحذف وتمنع الحذف. تُفرَّغ بدالة security definer
     لأن الخدمة نفسها لا تستطيع الكتابة على هذه الجداول مباشرة.
     فشل هذه الخطوة = فشل الحذف: لا نمضي إلى حذف سيصطدم بمفتاح أجنبي. */
  const cleared: string[] = [];
  const clearFailed: string[] = [];
  const cr = await fetch(`${SUPABASE_URL}/rest/v1/rpc/clear_user_attribution`, {
    method: 'POST',
    headers: svcHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ user_id: id }),
  });
  if (!cr.ok) {
    const t = await cr.text().catch(() => '');
    return fail(500, 'CLEAR_FAILED',
      'لم يُحذف الحساب: تعذّر إفراغ مراجع الاعتماد أولًا.',
      { detail: String(t).slice(0, 200), user_id: id });
  }
  const touched = await cr.json().catch(() => null);
  cleared.push('clear_user_attribution:' + (typeof touched === 'number' ? touched : 'ok'));

  /* ---------- صور الحساب ---------- */
  const avatars = await deleteAvatarFolder(id);

  /* ---------- الحذف الفعلي ---------- */
  const del = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${id}`, {
    method: 'DELETE',
    headers: svcHeaders(),
  });
  if (!del.ok) {
    const t = await del.text().catch(() => '');
    return fail(500, 'DELETE_FAILED',
      'لم يُحذف الحساب: ' + String(t).slice(0, 200),
      { cleared_refs: cleared, clear_failed: clearFailed, avatars_removed: avatars.removed, avatars_failed: avatars.failed });
  }

  return json(200, {
    ok: true,
    deleted: true,
    user_id: id,
    cleared_refs: cleared,
    clear_failed: clearFailed,
    avatars_removed: avatars.removed,
    avatars_failed: avatars.failed,
  });
});
