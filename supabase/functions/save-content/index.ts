/* ============================================================
   save-content — دالة Edge تُثبّت تعديلات المحتوى في المستودع
   ------------------------------------------------------------
   لا يوجد أي توكن GitHub في المتصفح. الدالة تحمل التوكن من
   أسرار المشروع (GITHUB_TOKEN_REWAYAT) وتكتب في مستودع واحد فقط،
   وفي مجلد content/ فقط، وبعد التحقق من صلاحية content.edit
   في القاعدة (RLS/الدوال هي المرجع، وليس الواجهة).

   العمليات: get | list | put | del | rm-object | rm-novel-media
   rm-object: حذف صورة من مخزن covers/chapter-images بمفتاح الخدمة، لأن
   سياسات المخزن تمنع الحذف من المتصفح (لا سياسة قراءة على الكائنات).
   rm-novel-media: حذف كل صور رواية واحدة (غلافها وصور فصولها) عند حذفها.
   ============================================================ */

const OWNER = 'morabie2002';
const REPO = 'reveat-eg';
const BRANCH = 'main';
const MAX_TEXT = 512 * 1024;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || '';
const GH_TOKEN = Deno.env.get('GITHUB_TOKEN_REWAYAT') || '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

const STORAGE_BUCKETS = ['covers', 'chapter-images'];
const SLUG_RULE = /^[a-z0-9][a-z0-9-]{0,60}$/;
const OBJECT_RULES: RegExp[] = [
  /^[a-z0-9][a-z0-9-]{0,60}\/(cover|img)-\d{6,20}\.(png|jpg|jpeg|webp)$/,
];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Body = {
  op?: string;
  slug?: string;
  bucket?: string;
  object?: string;
  path?: string;
  text?: string;
  message?: string;
  sha?: string | null;
};

function json(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function fail(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return json(status, { ok: false, code, error: message, ...extra });
}

const FILE_RULES: RegExp[] = [
  /^content\/site\.json$/,
  /^content\/categories\.json$/,
  /^content\/moderation\/words\.json$/,
  /^content\/novels\/[a-z0-9][a-z0-9-]{0,60}\/novel\.json$/,
  /^content\/novels\/[a-z0-9][a-z0-9-]{0,60}\/chapters\/[A-Za-z0-9._-]{1,80}\.md$/,
];

const DIR_RULES: RegExp[] = [
  /^content$/,
  /^content\/novels$/,
  /^content\/novels\/[a-z0-9][a-z0-9-]{0,60}$/,
  /^content\/novels\/[a-z0-9][a-z0-9-]{0,60}\/chapters$/,
];

function allowedFile(p: string) {
  return FILE_RULES.some((r) => r.test(p));
}

function allowedDir(p: string) {
  return DIR_RULES.some((r) => r.test(p));
}

function ghHeaders(): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${GH_TOKEN}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'rewayat-eg-save-content',
  };
}

function ghError(status: number, text: string) {
  let msg = text;
  try {
    msg = (JSON.parse(text) || {}).message || text;
  } catch (_e) { /* نص غير JSON */ }

  if (status === 401 || status === 403) {
    return fail(502, 'TOKEN_REJECTED',
      'رفض GitHub التوكن المخزَّن في المشروع. التوكن منتهٍ أو أُبطل أو لا يملك صلاحية الكتابة. ' +
      'لم يُحفظ أي تغيير. اطلب من المالك تجديد GITHUB_TOKEN_REWAYAT ثم أعد المحاولة. ' +
      'رد GitHub: ' + msg);
  }
  if (status === 404) {
    return fail(404, 'NOT_FOUND', 'الملف أو المسار غير موجود في المستودع. رد GitHub: ' + msg);
  }
  if (status === 409) {
    return fail(409, 'CONFLICT',
      'الملف تغيّر بعد آخر قراءة. أعد تحميله ثم احفظ من جديد. رد GitHub: ' + msg);
  }
  if (status === 422) {
    return fail(422, 'UNPROCESSABLE', 'رفض GitHub المحتوى: ' + msg);
  }
  return fail(502, 'GITHUB_ERROR', 'فشل نداء GitHub (' + status + '): ' + msg);
}

async function gh(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: { ...ghHeaders(), ...(init.headers as Record<string, string> || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw { __gh: true, response: ghError(res.status, text) };
  return text ? JSON.parse(text) : null;
}

function b64encode(str: string) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64decode(b64: string) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function caller(jwt: string) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${jwt}` },
  });
  if (!res.ok) return null;
  return await res.json();
}

async function canEdit(jwt: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/can_edit_content`, {
    method: 'POST',
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${jwt}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  if (!res.ok) return false;
  return (await res.json()) === true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, 'METHOD', 'استخدم POST فقط.');

  if (!GH_TOKEN) {
    return fail(500, 'NO_SECRET',
      'السرّ GITHUB_TOKEN_REWAYAT غير موجود في المشروع، لذلك لا يمكن الحفظ. أبلغ المالك.');
  }

  const auth = req.headers.get('Authorization') || '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return fail(401, 'NO_SESSION', 'سجّل الدخول أولًا.');

  const user = await caller(jwt);
  if (!user || !user.id) return fail(401, 'BAD_SESSION', 'الجلسة غير صالحة. سجّل الدخول من جديد.');

  if (!(await canEdit(jwt))) {
    return fail(403, 'NO_PERMISSION',
      'لا تملك صلاحية تعديل المحتوى. المالك وحده يمنحها من لوحة التحكم.');
  }

  let body: Body;
  try {
    body = await req.json();
  } catch (_e) {
    return fail(400, 'BAD_JSON', 'الطلب ليس JSON صالحًا.');
  }

  const op = String(body.op || '').toLowerCase();
  const path = String(body.path || '').replace(/^\/+|\/+$/g, '');

  try {
    if (op === 'get') {
      if (!allowedFile(path)) return fail(400, 'BAD_PATH', 'مسار غير مسموح: ' + path);
      const j = await gh(`/repos/${OWNER}/${REPO}/contents/${encodeURI(path)}?ref=${BRANCH}`);
      if (Array.isArray(j)) return fail(400, 'IS_DIR', 'هذا المسار مجلد وليس ملفًا.');
      return json(200, { ok: true, path, sha: j.sha, size: j.size, text: b64decode(j.content || '') });
    }

    if (op === 'list') {
      if (!allowedDir(path)) return fail(400, 'BAD_PATH', 'مسار غير مسموح: ' + path);
      const j = await gh(`/repos/${OWNER}/${REPO}/contents/${encodeURI(path)}?ref=${BRANCH}`);
      const items = (Array.isArray(j) ? j : []).map((i: Record<string, unknown>) => ({
        name: i.name, type: i.type, sha: i.sha, size: i.size, path: i.path,
      }));
      return json(200, { ok: true, path, items });
    }

    if (op === 'put') {
      if (!allowedFile(path)) return fail(400, 'BAD_PATH', 'مسار غير مسموح: ' + path);
      const text = String(body.text ?? '');
      if (new TextEncoder().encode(text).length > MAX_TEXT) {
        return fail(413, 'TOO_BIG', 'المحتوى أكبر من الحد المسموح (512 كيلوبايت).');
      }
      const message = String(body.message || 'تحديث محتوى من لوحة التحكم').slice(0, 200);
      const payload: Record<string, unknown> = { message, content: b64encode(text), branch: BRANCH };
      if (body.sha) payload.sha = body.sha;
      const j = await gh(`/repos/${OWNER}/${REPO}/contents/${encodeURI(path)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      return json(200, {
        ok: true, path, sha: j.content && j.content.sha, commit: j.commit && j.commit.sha,
        by: user.id,
      });
    }

    if (op === 'del') {
      if (!allowedFile(path)) return fail(400, 'BAD_PATH', 'مسار غير مسموح: ' + path);
      if (!body.sha) return fail(400, 'NO_SHA', 'حذف ملف يحتاج sha الحالي.');
      const message = String(body.message || 'حذف محتوى من لوحة التحكم').slice(0, 200);
      const j = await gh(`/repos/${OWNER}/${REPO}/contents/${encodeURI(path)}`, {
        method: 'DELETE',
        body: JSON.stringify({ message, sha: body.sha, branch: BRANCH }),
      });
      return json(200, { ok: true, path, commit: j.commit && j.commit.sha });
    }

    if (op === 'rm-object') {
      const bucket = String(body.bucket || '');
      const object = String(body.object || '').replace(/^\/+/, '');
      if (STORAGE_BUCKETS.indexOf(bucket) < 0) return fail(400, 'BAD_BUCKET', 'مخزن غير مسموح: ' + bucket);
      if (!OBJECT_RULES.some((r) => r.test(object))) return fail(400, 'BAD_PATH', 'مسار صورة غير مسموح: ' + object);
      if (!SERVICE_KEY) return fail(500, 'NO_SERVICE', 'مفتاح الخدمة غير متاح في أسرار الدالة.');
      const encoded = object.split('/').map((seg) => encodeURIComponent(seg)).join('/');
      const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${encoded}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${SERVICE_KEY}`,
          apikey: SERVICE_KEY,
        },
      });
      if (!r.ok) {
        const t = await r.text().catch(() => '');
        // حذف كائن غير موجود = نجاح: النتيجة المطلوبة (لا كائن) متحققة أصلًا.
        if (t.indexOf('NoSuchKey') > -1 || t.indexOf('not_found') > -1) {
          return json(200, { ok: true, bucket, object, alreadyGone: true });
        }
        return fail(500, 'STORAGE_DELETE', 'لم يُحذف الكائن: ' + String(t).slice(0, 200), { bucket, object });
      }
      return json(200, { ok: true, bucket, object, by: user.id });
    }

    if (op === 'rm-novel-media') {
      const slug = String(body.slug || '');
      if (!SLUG_RULE.test(slug)) return fail(400, 'BAD_SLUG', 'معرّف رواية غير صالح: ' + slug);
      if (!SERVICE_KEY) return fail(500, 'NO_SERVICE', 'مفتاح الخدمة غير متاح في أسرار الدالة.');
      const removed: string[] = [];
      const failed: string[] = [];
      const del = async (bucket: string, path: string) => {
        const encoded = path.split('/').map((seg) => encodeURIComponent(seg)).join('/');
        const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${encoded}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY },
        });
        if (r.ok) removed.push(`${bucket}/${path}`);
        else failed.push(`${bucket}/${path} (${r.status})`);
      };
      for (const bucket of STORAGE_BUCKETS) {
        const stack: string[] = [slug];
        while (stack.length) {
          const prefix = stack.pop() as string;
          const lr = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${bucket}`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${SERVICE_KEY}`,
              apikey: SERVICE_KEY,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ prefix, limit: 1000, sortBy: { column: 'name', order: 'asc' } }),
          });
          if (!lr.ok) { failed.push(`${bucket}/${prefix} (list ${lr.status})`); continue; }
          const items = (await lr.json()) as Array<{ name: string; id?: string | null }>;
          for (const it of items) {
            const p = prefix ? `${prefix}/${it.name}` : it.name;
            if (it.id === null || it.id === undefined) { stack.push(p); continue; }
            if (!OBJECT_RULES.some((r) => r.test(p))) { failed.push(`${bucket}/${p} (مسار غير مسموح)`); continue; }
            await del(bucket, p);
          }
        }
      }
      // صفوف القراءة الخاصة بالرواية: لا سياسة حذف لها في القاعدة، فتُحذف هنا
      // بمفتاح الخدمة حتى لا تبقى رواية محذوفة في الإحصاءات.
      let readsDeleted: number | null = null;
      const rd = await fetch(
        `${SUPABASE_URL}/rest/v1/chapter_reads?novel_slug=eq.${encodeURIComponent(slug)}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${SERVICE_KEY}`,
            apikey: SERVICE_KEY,
            Prefer: 'return=representation',
          },
        },
      );
      if (rd.ok) {
        const rows = (await rd.json()) as unknown[];
        readsDeleted = Array.isArray(rows) ? rows.length : null;
      } else {
        failed.push(`chapter_reads (delete ${rd.status})`);
      }
      return json(200, { ok: true, slug, removed, failed, readsDeleted });
    }

    return fail(400, 'BAD_OP', 'عملية غير معروفة: ' + op);
  } catch (err) {
    const e = err as { __gh?: boolean; response?: Response };
    if (e && e.__gh && e.response) return e.response;
    return fail(500, 'INTERNAL', 'خطأ غير متوقع: ' + String((err as Error)?.message || err));
  }
});
