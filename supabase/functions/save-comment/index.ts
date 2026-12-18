/* ============================================================
   save-comment — نشر تعليق بعد التحقق من Turnstile على الخادم
   ------------------------------------------------------------
   - الرمز يُتحقق منه مع Cloudflare siteverify (استخدام واحد).
   - الإدراج بمفتاح الخدمة، لأن القاعدة صارت تفرض status=pending على أي
     إدراج من العميل، فالتعليق النظيف كان يُحفظ قيد المراجعة بلا سبب.
     مع مفتاح الخدمة تتجاوز الكتابة RLS، فتصبح هذه الدالة هي البوابة
     الوحيدة: فحص الجلسة وTurnstile قبلها، وuser_id من /auth/v1/user
     بجلسة صاحب التعليق نفسه لا من جسم الطلب أبدًا.
   - مشغّل الحد الزمني في القاعدة ومرشّح الكلمات يبقيان في المسار:
     المرشّح يقرّر approved/pending، والقاعدة تفرض 30 ثانية/20 يوميًا.
   ============================================================ */

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || '';
const TS_SECRET = Deno.env.get('TURNSTILE_SECRET') || '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const WORDS_URL = 'https://raw.githubusercontent.com/morabie2002/reveat-eg/main/content/moderation/words.json';
const EXPECTED_HOST = 'morabie2002.github.io';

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

/* ---------- مرشّح الكلمات (نفس قواعد الواجهة) ---------- */
const LEET: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i',
};

function normalize(text: string) {
  let s = String(text || '');
  s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '');
  s = s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '');
  s = s.replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/[ةۀ]/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
  s = s.replace(/[0134578@$!|]/g, (ch) => LEET[ch] || ch);
  s = s.toLowerCase();
  s = s.replace(/(.)\1+/g, '$1');
  return s.replace(/\s+/g, ' ').trim();
}

let wordCache: RegExp[] | null = null;
let wordCacheAt = 0;

async function patterns() {
  if (wordCache && Date.now() - wordCacheAt < 10 * 60 * 1000) return wordCache;
  const res = await fetch(WORDS_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error('words-unavailable');
  const data = await res.json();
  const all: string[] = [].concat(data.arabic || [], data.english || []);
  wordCache = all.map(normalize).filter((w) => w.length > 1)
    .map((w) => new RegExp('(^|[^\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}\\p{N}])', 'u'));
  wordCacheAt = Date.now();
  return wordCache;
}

async function isFlagged(body: string) {
  try {
    const list = await patterns();
    const norm = normalize(body);
    return list.some((re) => re.test(norm));
  } catch (_e) {
    return true; // بلا قائمة: الأمان هو قائمة المراجعة
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, 'METHOD', 'استخدم POST فقط.');

  if (!SERVICE_KEY) {
    return fail(500, 'NO_SECRET',
      'مفتاح الخدمة غير متاح في أسرار الدالة، لذلك لا يمكن نشر أي تعليق. أبلغ المالك.');
  }

  if (!TS_SECRET) {
    return fail(500, 'NO_SECRET',
      'سرّ Turnstile غير موجود في المشروع (TURNSTILE_SECRET)، لذلك لا يمكن نشر أي تعليق. أبلغ المالك.');
  }

  const auth = req.headers.get('Authorization') || '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return fail(401, 'NO_SESSION', 'سجّل الدخول أولًا لتكتب تعليقًا.');

  /* ---------- الجلسة أولًا: لا نستهلك تحقق Turnstile لطالب بلا جلسة ---------- */
  const me = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${jwt}` },
  });
  if (!me.ok) return fail(401, 'BAD_SESSION', 'الجلسة غير صالحة. سجّل الدخول من جديد.');
  const user = await me.json();

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch (_e) {
    return fail(400, 'BAD_JSON', 'الطلب ليس JSON صالحًا.');
  }

  const token = String(body.turnstile_token || '').trim();
  const text = String(body.body || '').trim();
  const slug = String(body.novel_slug || '').trim();
  const scope = String(body.scope || 'chapter') === 'novel' ? 'novel' : 'chapter';
  const chapterId = scope === 'novel' ? '' : String(body.chapter_id || '').trim();

  if (!token) return fail(400, 'NO_TOKEN', 'التحقق من الإنسان مطلوب قبل نشر التعليق.');
  if (text.length < 1 || text.length > 2000) return fail(400, 'BAD_BODY', 'طول التعليق يجب أن يكون بين 1 و2000 حرف.');
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug)) return fail(400, 'BAD_SLUG', 'معرّف الرواية غير صالح.');
  if (scope === 'chapter' && !/^[0-9]{1,6}$/.test(chapterId)) return fail(400, 'BAD_CHAPTER', 'معرّف الفصل غير صالح.');

  /* ---------- التحقق مع Cloudflare (استخدام واحد، بلا تخزين) ---------- */
  let verify: Record<string, unknown> = {};
  try {
    const form = new URLSearchParams();
    form.set('secret', TS_SECRET);
    form.set('response', token);
    const vr = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    verify = await vr.json();
  } catch (_e) {
    return fail(502, 'VERIFY_UNREACHABLE', 'تعذّر التحقق من الإنسان الآن. أعد المحاولة بعد قليل.');
  }

  if (verify.success !== true) {
    return fail(403, 'CAPTCHA_FAILED',
      'فشل التحقق من الإنسان، ولم يُنشر التعليق. أعد المحاولة بعد تحديث الودجة.');
  }
  if (verify.hostname && verify.hostname !== EXPECTED_HOST) {
    return fail(403, 'WRONG_HOST', 'التحقق جاء من نطاق غير معروف، ولم يُنشر التعليق.');
  }

  const flagged = await isFlagged(text);
  const row = {
    novel_slug: slug,
    chapter_id: chapterId,
    scope,
    user_id: user.id,
    body: text,
    status: flagged ? 'pending' : 'approved',
  };

  const ins = await fetch(`${SUPABASE_URL}/rest/v1/comments`, {
    method: 'POST',
    headers: {
      /* مفتاح الخدمة هنا فقط: بعد فحص الجلسة وTurnstile، وuser_id مأخوذ
         من /auth/v1/user بجلسة المستخدم نفسه. */
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(row),
  });

  const text2 = await ins.text();
  if (!ins.ok) {
    let msg = text2;
    try {
      const j = JSON.parse(text2);
      msg = j.message || j.hint || text2;
    } catch (_e) { /* نص خام */ }
    if (/duplicate|unique/i.test(msg)) return fail(409, 'DUPLICATE', 'أرسلت هذا التعليق بالفعل.');
    if (/rate|انتظر|limit/i.test(msg)) return fail(429, 'RATE_LIMIT', msg);
    return fail(400, 'INSERT_FAILED', 'تعذّر نشر التعليق: ' + msg);
  }

  const saved = JSON.parse(text2);
  return json(200, { ok: true, comment: Array.isArray(saved) ? saved[0] : saved, flagged });
});
