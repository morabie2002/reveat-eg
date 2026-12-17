/* ============================================================
   auth.js — مصادقة المشرفين عبر Supabase Auth
   ------------------------------------------------------------
   - لا يعمل شيء إذا لم تُضبط assets/js/supabase-config.js.
   - لا يوجد أي تجاوز محلي: بدون جلسة حقيقية من Supabase لا يوجد دخول.
   - فحص الدور هنا للعرض وتنظيم الواجهة فقط؛ الحماية الحقيقية
     في سياسات RLS على جداول قاعدة البيانات.
   ============================================================ */
(function () {
  'use strict';

  var cfg = window.SUPABASE_CONFIG || {};
  var clientPromise = null;
  var session = null;
  var profile = null;

  /* تصنيف أخطاء رسائل المصادقة: حدّ مؤقت مقابل فشل إرسال حقيقي */
  function emailError(err) {
    var msg = String((err && err.message) || err || '');
    var code = String((err && (err.code || err.error_code)) || '');
    var status = (err && err.status) || 0;
    var wait = null;
    var m = msg.match(/(\d+)\s*(?:seconds?|ثانية|ثواني)/i);
    if (m) wait = parseInt(m[1], 10);
    if (status === 429 || /over_email_send_rate_limit|rate limit|too many|الحد الأقصى|انتظر/i.test(msg) || code === 'over_email_send_rate_limit') {
      return {
        kind: 'throttle',
        message: 'محاولات كثيرة الآن. جرّب بعد ' + (wait ? Math.ceil(wait / 60) + ' دقيقة' : 'بضع دقائق') + '.'
      };
    }
    if (status >= 500 || /unexpected_failure|Error sending|sending.*email|تعذّر الإرسال/i.test(msg) || code === 'unexpected_failure') {
      return {
        kind: 'send',
        message: 'تعذّر إرسال الرسالة الآن من خدمة البريد. جرّب بعد قليل — المشكلة عندنا لا عندك.'
      };
    }
    return { kind: 'other', message: msg || 'تعذّر إتمام الطلب.' };
  }

  function accountUrl(extra) {
    try {
      var u = new URL('account.html', document.baseURI);
      if (extra) u.search = extra;
      return u.href;
    } catch (e) { return 'account.html'; }
  }

  function configured() { return !!(cfg.url && cfg.anonKey); }

  function loadClient() {
    if (!configured()) return Promise.reject(new Error('SUPABASE_NOT_CONFIGURED'));
    if (!clientPromise) {
      if (!window.supabase || !window.supabase.createClient) {
        return Promise.reject(new Error('عميل Supabase غير محمّل (assets/vendor/supabase.js).'));
      }
      clientPromise = Promise.resolve().then(function () {
        return window.supabase.createClient(cfg.url, cfg.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true }
        });
      });
    }
    return clientPromise;
  }

  function getSession() {
    return loadClient()
      .then(function (c) { return c.auth.getSession(); })
      .then(function (res) {
        session = (res && res.data && res.data.session) || null;
        return session;
      });
  }

  var PROFILE_COLUMNS = 'id, email, display_name, role, permissions, is_active, created_at, updated_at';

  function getProfile() {
    if (!session || !session.user) return Promise.resolve(null);
    return loadClient().then(function (c) {
      return c.from('profiles').select(PROFILE_COLUMNS).eq('id', session.user.id).maybeSingle();
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      profile = res.data || null;
      return profile;
    });
  }

  /* قائمة الحسابات: قراءة مباشرة من جدول profiles بجلسة المستخدم.
     من يرى أي صف تحدّده سياسات RLS (profiles_owner_all / profiles_select_staff
     / profiles_select_own)، لا هذه الدالة. */
  function listProfiles() {
    return loadClient().then(function (c) {
      return c.from('profiles').select(PROFILE_COLUMNS).order('created_at', { ascending: true });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data || [];
    });
  }

  function signIn(email, password, captchaToken) {
    return loadClient()
      .then(function (c) {
        var payload = { email: email, password: password };
        payload.options = { emailRedirectTo: accountUrl() };
        if (captchaToken) payload.options.captchaToken = captchaToken;
        return c.auth.signInWithPassword(payload);
      })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        session = res.data.session;
        return session;
      });
  }

  /* العدّاد الحقيقي في القاعدة (request_auth_email). إن لم تكن الدالة
     منشورة بعد، نكمل بدون حجب ونسجّل أن الحدّ غير مفعّل. */
  function checkAuthEmail(kind, email) {
    return loadClient().then(function (c) {
      return c.rpc('request_auth_email', { target_email: email, kind: kind });
    }).then(function (res) {
      if (res.error) {
        if (/PGRST202|does not exist|schema cache/i.test(res.error.message || '')) {
          return { ok: true, degraded: true };
        }
        throw new Error(res.error.message);
      }
      return res.data || { ok: true };
    });
  }

  function resendConfirmation(email, captchaToken) {
    return loadClient().then(function (c) {
      var opts = { emailRedirectTo: accountUrl() };
      if (captchaToken) opts.captchaToken = captchaToken;
      return c.auth.resend({ type: 'signup', email: email, options: opts });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data;
    });
  }

  /* جلسة صالحة للاستخدام الآن: تُجدَّد إن كانت منتهية أو تنتهي خلال دقيقة */
  function freshSession() {
    return loadClient().then(function (c) {
      return c.auth.getSession().then(function (res) {
        var sess = res && res.data && res.data.session;
        if (!sess) return null;
        var exp = (sess.expires_at || 0) * 1000;
        if (exp && exp - Date.now() > 60000) return sess;
        return c.auth.refreshSession().then(function (r) {
          var s2 = r && r.data && r.data.session;
          session = s2 || sess;
          return session;
        }).catch(function () { return sess; });
      });
    });
  }

  function signOut() {
    return loadClient().then(function (c) { return c.auth.signOut(); }).then(function () {
      session = null; profile = null;
    });
  }

  function role() { return (profile && profile.role) || null; }

  /* ---------- إدارة الوصول (دالة القاعدة admin_set_access) ----------
     التوقيع المؤكد من المشروع:
       admin_set_access(target uuid, new_role text,
                        new_permissions text[] default '{}',
                        new_active boolean default true) → profiles
     لا توجد دالة لقائمة المستخدمين، فلا نطلب قائمة ولا نعرضها.
     القاعدة ترفض أي نداء من غير المالك؛ الواجهة لا تفرض شيئاً. */
  function setAccess(target, roleKey, permissions, active) {
    return loadClient().then(function (c) {
      return c.rpc('admin_set_access', {
        target: target,
        new_role: roleKey,
        new_permissions: Array.isArray(permissions) ? permissions : [],
        new_active: active !== false
      });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data;
    });
  }

  function signUp(email, password, displayName, captchaToken) {
    return loadClient().then(function (c) {
      var options = { data: { display_name: displayName || '' }, emailRedirectTo: accountUrl() };
      if (captchaToken) options.captchaToken = captchaToken;
      return c.auth.signUp({ email: email, password: password, options: options });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data;
    });
  }

  window.Auth = {
    configured: configured,
    client: loadClient,
    getSession: getSession,
    freshSession: freshSession,
    getProfile: getProfile,
    signIn: signIn,
    signUp: signUp,
    accountUrl: accountUrl,
    emailError: emailError,
    resendConfirmation: resendConfirmation,
    checkAuthEmail: checkAuthEmail,
    signOut: signOut,
    role: role,
    setAccess: setAccess,
    listProfiles: listProfiles,
    session: function () { return session; },
    profile: function () { return profile; }
  };
})();
