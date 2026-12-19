/* ============================================================
   send-push — إرسال إشعارات الويب (Web Push) لمشتركي مستخدمين بعينهم
   ------------------------------------------------------------
   - يُنادى من الخادم بعد نشر فصل، وليس من المتصفح.
   - التوقيع بمفتاح VAPID الخاص من أسرار المشروع (VAPID_PRIVATE_KEY)،
     والمفتاح العام VAPID_PUBLIC_KEY يُرسل في ترويسة Authorization.
   - التشفير وفق RFC 8291 (aes128gcm) بمفتاح Web Crypto.
   - لا تكرار: لا يُرسل إلا لصفوف notifications التي pushed_at فيها NULL،
     ويُختم pushed_at بعد الإرسال فقط.
   - اشتراك منتهٍ (404/410) يُحذف من push_subscriptions، وأي فشل آخر
     يُترك كما هو حتى لا يُلغي خطأ عابر اشتراكًا صالحًا.
   ============================================================ */

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || '';
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY') || '';
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY') || '';
const VAPID_SUB = 'mailto:mohamedrabie2002@proton.me';
const MAX_PAYLOAD = 3000;
const TTL = '86400';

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

const enc = (s: string) => new TextEncoder().encode(s);

function concat(...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

function bytesToB64url(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info }, key, len * 8,
  );
  return new Uint8Array(bits);
}

async function encryptPayload(payload: Uint8Array, p256dh: Uint8Array, authSecret: Uint8Array) {
  const asKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', p256dh, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey as CryptoKey, 256),
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdf(authSecret, ecdh, concat(enc('WebPush: info\u0000'), p256dh, asPublic), 32);
  const cek = await hkdf(salt, prk, enc('Content-Encoding: aes128gcm\u0000'), 16);
  const nonce = await hkdf(salt, prk, enc('Content-Encoding: nonce\u0000'), 12);
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, concat(payload, new Uint8Array([2]))),
  );
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, ct);
}

let vapidKey: CryptoKey | null = null;

async function vapidAuthorization(endpoint: string) {
  if (!vapidKey) {
    const pub = b64urlToBytes(VAPID_PUBLIC_KEY);
    if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID_PUBLIC_KEY غير صالح');
    const jwk = {
      kty: 'EC', crv: 'P-256', d: VAPID_PRIVATE_KEY,
      x: bytesToB64url(pub.slice(1, 33)), y: bytesToB64url(pub.slice(33, 65)),
    };
    vapidKey = await crypto.subtle.importKey(
      'jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'],
    );
  }
  const aud = new URL(endpoint).origin;
  const header = bytesToB64url(enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = bytesToB64url(enc(JSON.stringify({
    aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: VAPID_SUB,
  })));
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapidKey as CryptoKey, enc(`${header}.${claims}`)),
  );
  return `vapid t=${header}.${claims}.${bytesToB64url(sig)}, k=${VAPID_PUBLIC_KEY}`;
}

/* ---------- المصادقة: مفتاح الخدمة أو مستخدم يملك تعديل المحتوى ---------- */
async function authorize(req: Request, novelSlug: string) {
  const auth = req.headers.get('Authorization') || '';
  const bearer = auth.replace(/^Bearer\s+/i, '').trim();
  if (!bearer) return { ok: false, status: 401, msg: 'سجّل الدخول أو استخدم مفتاح الخدمة.' };
  if (SERVICE_KEY && bearer === SERVICE_KEY) return { ok: true, userId: null };
  // مفتاح خدمة بصيغة أخرى (sb_secret أو JWT خدمة): نتحقق بقدرة إدارية فعلية
  // على نقطة admin بدل مقارنة نصية، فيُقبل مفتاح الخدمة الحقيقي فقط.
  try {
    const probe = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?per_page=1`, {
      headers: { apikey: bearer, Authorization: `Bearer ${bearer}` },
    });
    if (probe.ok) return { ok: true, userId: null };
  } catch (_e) { /* ليس مفتاح خدمة */ }

  const me = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${bearer}` },
  });
  if (!me.ok) return { ok: false, status: 401, msg: 'الجلسة غير صالحة.' };
  const user = await me.json();

  const canEdit = await fetch(`${SUPABASE_URL}/rest/v1/rpc/can_edit_content`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (canEdit.ok && (await canEdit.json()) === true) return { ok: true, userId: user.id };

  if (novelSlug) {
    const q = `${SUPABASE_URL}/rest/v1/novel_attributions?novel_slug=eq.${encodeURIComponent(novelSlug)}` +
      `&user_id=eq.${encodeURIComponent(user.id)}&role=in.(publisher,co_publisher)&select=novel_slug`;
    const r = await fetch(q, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${bearer}` } });
    if (r.ok) {
      const rows = await r.json();
      if (Array.isArray(rows) && rows.length > 0) return { ok: true, userId: user.id };
    }
  }
  return { ok: false, status: 403, msg: 'لا تملك صلاحية إرسال إشعارات لهذه الرواية.' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail(405, 'METHOD', 'استخدم POST فقط.');

  if (!SERVICE_KEY || !VAPID_PRIVATE_KEY || !VAPID_PUBLIC_KEY) {
    return fail(500, 'NO_SECRET', 'أسرار الدالة ناقصة (خدمة أو VAPID). أبلغ المالك.');
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch (_e) {
    return fail(400, 'BAD_JSON', 'الطلب ليس JSON صالحًا.');
  }

  const novelSlug = String(body.novel_slug || '').trim();
  const who = await authorize(req, novelSlug);
  if (!who.ok) return fail(who.status, 'NO_PERMISSION', who.msg);

  const explicitIds = Array.isArray(body.user_ids) ? (body.user_ids as unknown[]).map(String) : [];
  const title = String(body.title || '').trim();
  const text = String(body.body || '').trim();
  const url = String(body.url || '/').trim();
  const tag = String(body.tag || '').trim() || undefined;

  if (!title) return fail(400, 'NO_TITLE', 'العنوان مطلوب.');

  /* ---------- المستقبِلون: تُجلب هنا، لا من قائمة يبنيها المتصفح ----------
     الواجهة كانت تقرأ novel_favourites بجلسة الناشر نفسه، وسياسة RLS تسمح
     بذلك للمالك والطاقم فقط (role in owner/admin/moderator). الناشر غير
     الإداري يحصل على صفر صفوف، فيظنّ أنه لا متابعين ولا ينادي الدالة أصلًا.
     الآن الدالة تجلب المتابعين بنفسها بمفتاح الخدمة، فتعمل لأي ناشر. */
  let recipients: string[] = [];
  let derived = false;
  if (explicitIds.length) {
    recipients = Array.from(new Set(explicitIds));
  } else if (novelSlug) {
    const fr = await fetch(
      `${SUPABASE_URL}/rest/v1/novel_favourites?novel_slug=eq.${encodeURIComponent(novelSlug)}&select=user_id`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } },
    );
    if (!fr.ok) {
      return fail(502, 'FAVOURITES_READ', 'تعذّرت قراءة متابعي الرواية: ' + String(await fr.text()).slice(0, 200));
    }
    const favs = (await fr.json()) as Array<{ user_id: string }>;
    recipients = Array.from(new Set((favs || []).map((f) => String(f.user_id)).filter(Boolean)));
    derived = true;
  } else {
    return fail(400, 'NO_USERS', 'حدّد الرواية (novel_slug) أو قائمة المستخدمين.');
  }

  if (recipients.length === 0) {
    return json(200, {
      ok: true, sent: 0, pruned: 0, failed: 0,
      skipped: 'no-recipients', recipients: 0, derived,
    });
  }
  if (recipients.length > 1000) return fail(400, 'TOO_MANY_USERS', 'الحد 1000 مستخدم في النداء الواحد.');

  /* ---------- أي إشعارات لم تُدفع بعد؟ نطابقها برابط الفصل الذي أنشأته القاعدة ----------
     الرابط هو ما يميّز إشعارات هذا الفصل، وليس العنوان ولا رقم إشعار يرسله المتصفح
     (المتصفح لا يرى إلا إشعاراته هو، فالناشر غير الإداري لا يجد رقمًا يرسله). */
  const linkVariants = Array.from(new Set([url, url.startsWith('/') ? url : '/' + url]))
    .map((l) => encodeURIComponent(l.replace(/"/g, '')));
  const linkFilter = linkVariants.length > 1
    ? `or=(${linkVariants.map((l) => `link.eq.${l}`).join(',')})`
    : `link=eq.${linkVariants[0]}`;
  const nr = await fetch(
    `${SUPABASE_URL}/rest/v1/notifications?select=id,user_id&pushed_at=is.null&kind=eq.chapter&${linkFilter}`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } },
  );
  if (!nr.ok) {
    return fail(502, 'NOTIF_READ', 'تعذّرت قراءة الإشعارات: ' + String(await nr.text()).slice(0, 200));
  }
  const allPending = (await nr.json()) as Array<{ id: string; user_id: string }>;
  const recipientSet = new Set(recipients);
  const pending = (Array.isArray(allPending) ? allPending : []).filter((p) => recipientSet.has(p.user_id));
  if (pending.length === 0) {
    return json(200, {
      ok: true, sent: 0, pruned: 0, failed: 0,
      skipped: 'no-unpushed-notifications', recipients: recipients.length, derived,
    });
  }

  const targets = Array.from(new Set(pending.map((p) => p.user_id)));
  const subQuery = `${SUPABASE_URL}/rest/v1/push_subscriptions?user_id=in.(${targets.map((u) => `"${u}"`).join(',')})&select=id,user_id,endpoint,p256dh,auth`;
  const sr = await fetch(subQuery, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!sr.ok) {
    return fail(502, 'SUBS_READ', 'تعذّرت قراءة الاشتراكات: ' + String(await sr.text()).slice(0, 200));
  }
  const subs = (await sr.json()) as Array<{ id: string; user_id: string; endpoint: string; p256dh: string; auth: string }>;

  /* ---------- بناء الحمولة، مع سقف 3 كيلوبايت ---------- */
  function payloadFor(): Uint8Array {
    let textOut = text;
    for (;;) {
      const p = { title, body: textOut, url, tag };
      const bytes = enc(JSON.stringify(p));
      if (bytes.length <= MAX_PAYLOAD) return bytes;
      if (textOut.length <= 20) return enc(JSON.stringify({ title: title.slice(0, 200), body: '', url, tag }));
      textOut = textOut.slice(0, Math.max(20, Math.floor(textOut.length * 0.8)));
    }
  }
  const payload = payloadFor();

  let sent = 0, pruned = 0, failed = 0;
  const prunedIds: string[] = [];
  const failedIds: string[] = [];

  for (const sub of subs) {
    try {
      const auth = await vapidAuthorization(sub.endpoint);
      const encrypted = await encryptPayload(payload, b64urlToBytes(sub.p256dh), b64urlToBytes(sub.auth));
      const res = await fetch(sub.endpoint, {
        method: 'POST',
        headers: {
          Authorization: auth,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL,
          Urgency: 'normal',
        },
        body: encrypted,
      });
      if (res.status === 404 || res.status === 410) {
        pruned++;
        prunedIds.push(sub.id);
      } else if (res.ok) {
        sent++;
      } else {
        failed++;
        failedIds.push(`${sub.id}:${res.status}`);
      }
    } catch (_e) {
      failed++;
      failedIds.push(`${sub.id}:exception`);
    }
  }

  /* ---------- حذف الاشتراكات المنتهية ---------- */
  if (prunedIds.length) {
    const list = prunedIds.map((i) => `"${i}"`).join(',');
    const dr = await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions?id=in.(${list})`, {
      method: 'DELETE',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    });
    if (!dr.ok) {
      return json(502, {
        ok: false, code: 'PRUNE_FAILED', sent, pruned: 0, failed,
        error: String(await dr.text()).slice(0, 200),
      });
    }
  }

  /* ---------- ختم pushed_at بعد الإرسال فقط ---------- */
  if (sent > 0) {
    const ids = pending.map((p) => `"${p.id}"`).join(',');
    const pr = await fetch(`${SUPABASE_URL}/rest/v1/notifications?id=in.(${ids})&pushed_at=is.null`, {
      method: 'PATCH',
      headers: {
        apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`,
        'Content-Type': 'application/json', Prefer: 'return=minimal',
      },
      body: JSON.stringify({ pushed_at: new Date().toISOString() }),
    });
    if (!pr.ok) {
      return json(502, {
        ok: false, code: 'STAMP_FAILED', sent, pruned, failed,
        error: String(await pr.text()).slice(0, 200),
      });
    }
  }

  return json(200, {
    ok: failed === 0,
    sent, pruned, failed,
    subscriptions: subs.length,
    notifications: pending.length,
    recipients: recipients.length,
    derived,
    pruned_ids: prunedIds,
    failed_ids: failedIds.slice(0, 20),
  });
});
