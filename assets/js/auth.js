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
      var u = new URL('account/', document.baseURI);
      if (extra) u.search = extra;
      return u.href;
    } catch (e) { return 'account/'; }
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

  var PROFILE_COLUMNS = 'id, email, display_name, role, permissions, is_active, avatar_url, bio, created_at, updated_at';

  function getProfile() {
    if (!session || !session.user) return Promise.resolve(null);
    return loadClient().then(function (c) {
      return c.from('profiles').select(PROFILE_COLUMNS).eq('id', session.user.id).maybeSingle();
    }).then(function (res) {
      if (res.error) throw new Error(authError(res.error.message));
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
      if (res.error) throw new Error(authError(res.error.message));
      return res.data || [];
    });
  }

  /* رسائل Auth تصل بالإنجليزية من Supabase؛ نترجم الشائع منها إلى العربية.
     النص الأصلي يبقى في console للتشخيص. */
  var AUTH_ERRORS = [
    [/user is banned|banned/i, 'هذا الحساب موقوف. راجع إدارة الموقع.'],
    [/invalid login credentials/i, 'البريد أو كلمة المرور غير صحيحة.'],
    [/email not confirmed/i, 'لم يُؤكَّد بريدك بعد. افتح رابط التأكيد الذي أرسلناه.'],
    [/user already registered/i, 'هذا البريد مسجّل بالفعل. سجّل الدخول بدل إنشاء حساب.'],
    [/over_email_send_rate_limit|email rate limit/i, 'أُرسلت رسائل كثيرة الآن. انتظر قليلًا ثم أعد المحاولة.'],
    [/password should be at least|password.*too short/i, 'كلمة المرور قصيرة. استخدم ٦ أحرف على الأقل.'],
    [/captcha/i, 'فشل التحقق من الإنسان. حدّث الصفحة وحاول مرة أخرى.'],
    [/invalid email|email address .* invalid/i, 'البريد غير صالح.'],
    [/token has expired|invalid token/i, 'انتهت صلاحية الرابط. اطلب رابطًا جديدًا.']
  ];

  function authError(message) {
    var raw = String(message || '');
    for (var i = 0; i < AUTH_ERRORS.length; i++) {
      if (AUTH_ERRORS[i][0].test(raw)) {
        if (window.console && console.info) console.info('[auth]', raw);
        return AUTH_ERRORS[i][1];
      }
    }
    if (window.console && console.info) console.info('[auth]', raw);
    return raw || 'تعذّر إتمام الطلب. أعد المحاولة.';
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
        if (res.error) throw new Error(authError(res.error.message));
        session = res.data.session;
        return session;
      }).catch(function (err) {
        var m = String(err && err.message || '');
        /* فشل على مستوى الشبكة: لا نعرض "Failed to fetch" للقارئ */
        if (/failed to fetch|networkerror|load failed/i.test(m)) {
          throw new Error('تعذّر الوصول إلى الخادم. تحقّق من اتصالك ثم أعد المحاولة.');
        }
        throw err;
      });
  }

  /* رابط تعيين كلمة المرور: نستخدم نقطة النهاية مباشرة لأن العميل لا يمرّر رمز Turnstile
     مع resetPasswordForEmail. الرسالة نفسها سواء كان البريد مسجّلًا أو لا. */
  function resetPassword(email, captchaToken, redirectTo) {
    var c = cfg();
    if (!c.url || !c.anonKey) return Promise.reject(new Error('لم يُضبط اتصال Supabase.'));
    var url = String(c.url).replace(/\/$/, '') + '/auth/v1/recover?redirect_to=' + encodeURIComponent(redirectTo || accountUrl());
    var body = { email: email };
    if (captchaToken) body.gotrue_meta_security = { captcha_token: captchaToken };
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: c.anonKey, Authorization: 'Bearer ' + c.anonKey },
      body: JSON.stringify(body)
    }).then(function (r) {
      if (r.ok) return true;
      return r.text().then(function (t) {
        var msg = t;
        try { msg = (JSON.parse(t) || {}).msg || (JSON.parse(t) || {}).error_description || t; } catch (e) { /* نص خام */ }
        throw new Error(authError(msg));
      });
    }).catch(function (err) {
      var m = String(err && err.message || '');
      if (/failed to fetch|networkerror|load failed/i.test(m)) {
        throw new Error('تعذّر الوصول إلى الخادم. تحقّق من اتصالك ثم أعد المحاولة.');
      }
      throw err;
    });
  }

  /* الحد يُفرض الآن في دالة Edge تتحقق من Turnstile أيضًا، لأن الدالة القديمة
     كانت قابلة للنداء بلا جلسة، فيستطيع أي شخص حجب بريد غيره عن إعادة التعيين.
     ترجع { ok:true, remaining_this_hour } أو { ok:false, reason, wait_seconds }. */
  function checkAuthEmail(kind, email, captchaToken) {
    return loadClient().then(function (c) {
      var cfg = window.SUPABASE_CONFIG || {};
      var base = String(cfg.url || c.supabaseUrl || '').replace(/\/$/, '');
      var anon = cfg.anonKey || '';
      if (!base) throw new Error('لا اتصال بقاعدة البيانات.');
      return fetch(base + '/functions/v1/request-auth-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: anon, Authorization: 'Bearer ' + anon },
        body: JSON.stringify({ email: email, kind: kind, turnstile_token: captchaToken || '' })
      }).then(function (r) {
        return r.text().then(function (t) {
          var j = {};
          try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { error: t }; }
          return { status: r.status, j: j };
        });
      });
    }).then(function (out) {
      var j = out.j || {};
      if (out.status === 404) return { ok: true, degraded: true };
      if (j.ok === true) return { ok: true, remaining_this_hour: j.remaining_this_hour };
      if (j.reason === 'cooldown' || j.reason === 'hourly') {
        return { ok: false, reason: j.reason, wait_seconds: j.wait_seconds };
      }
      var err = new Error(authEmailMessage(j));
      err.code = j.code;
      err.status = out.status;
      throw err;
    });
  }

  /* رسائل الدالة تُعرض كما هي بدل خطأ عام غامض */
  function authEmailMessage(j) {
    var code = (j && j.code) || '';
    if (code === 'CAPTCHA_REQUIRED') return 'أكمل التحقق من الإنسان ثم أعد المحاولة.';
    if (code === 'CAPTCHA_FAILED') return 'فشل التحقق من الإنسان، لم يُرسل شيء. حدّث الصفحة وحاول مرة أخرى.';
    if (code === 'WRONG_HOST') return 'التحقق جاء من نطاق غير معروف، ولم يُرسل شيء.';
    if (code === 'BAD_EMAIL') return 'البريد غير صالح.';
    if (code === 'VERIFY_UNREACHABLE') return 'تعذّر التحقق من الإنسان الآن. أعد المحاولة بعد قليل.';
    if (code === 'NO_SECRET') return 'خدمة البريد غير مهيأة الآن. أبلغ المالك.';
    return (j && j.error) || 'تعذّر التحقق من الحد المسموح. أعد المحاولة.';
  }

  function resendConfirmation(email, captchaToken) {
    return loadClient().then(function (c) {
      var opts = { emailRedirectTo: accountUrl() };
      if (captchaToken) opts.captchaToken = captchaToken;
      return c.auth.resend({ type: 'signup', email: email, options: opts });
    }).then(function (res) {
      if (res.error) throw new Error(authError(res.error.message));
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
      if (res.error) throw new Error(authError(res.error.message));
      return res.data;
    });
  }

  /* إيقاف/رفع الإيقاف: الملف في القاعدة لا يكفي، لأن جلسة المستخدم الحالية
     تبقى صالحة. الدالة تُبلّغ Auth أيضًا، وترجع auth_updated=false إذا فشل
     ذلك — وهي حالة يجب أن يراها المالك لا أن تُبتلع. */
  function setUserStatus(userId, active) {
    var cfg = window.SUPABASE_CONFIG || {};
    var base = String(cfg.url || '').replace(/\/$/, '');
    return freshSession().then(function (sess) {
      if (!sess || !sess.access_token) throw new Error('سجّل الدخول أولًا.');
      return fetch(base + '/functions/v1/set-user-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.anonKey || '',
          Authorization: 'Bearer ' + sess.access_token
        },
        body: JSON.stringify({ user_id: userId, active: active !== false })
      });
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = {};
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { error: t }; }
        return { status: r.status, j: j };
      });
    }).then(function (out) {
      var j = out.j || {};
      if (out.status >= 200 && out.status < 300 && j.ok === true) {
        if (j.auth_updated === false) {
          var e2 = new Error('تحدّث الملف الشخصي لكن الدخول لم يُوقف. الحساب ما زال يستطيع الدخول.');
          e2.code = 'AUTH_NOT_UPDATED';
          throw e2;
        }
        return j;
      }
      var err = new Error(statusMessage(j, out.status));
      err.code = j.code;
      err.status = out.status;
      throw err;
    });
  }

  function statusMessage(j, status) {
    var code = (j && j.code) || '';
    if (code === 'NOT_OWNER') return 'هذا الإجراء للمالك فقط، والقاعدة رفضته.';
    if (code === 'OWNER_PROTECTED') return 'لا يمكن إيقاف حساب المالك.';
    if (code === 'SELF') return 'لا يمكنك إيقاف حسابك أنت.';
    if (code === 'NOT_FOUND') return 'لا يوجد حساب بهذا المعرّف.';
    return (j && j.error) || ('فشل الطلب (' + status + ')');
  }

  /* حذف الحساب: الدالة تحذف صاحب الجلسة نفسه فقط، بمفتاح الخدمة،
     لأن المتصفح لا يستطيع حذف مستخدم من Auth. */
  function deleteAccount() {
    var cfg = window.SUPABASE_CONFIG || {};
    var base = String(cfg.url || '').replace(/\/$/, '');
    return freshSession().then(function (sess) {
      if (!sess || !sess.access_token) throw new Error('سجّل الدخول أولًا.');
      return fetch(base + '/functions/v1/delete-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.anonKey || '',
          Authorization: 'Bearer ' + sess.access_token
        },
        body: '{}'
      });
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = {};
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { error: t }; }
        return { status: r.status, j: j };
      });
    }).then(function (out) {
      var j = out.j || {};
      if (out.status >= 200 && out.status < 300 && j.ok === true) return j;
      var msg = j.code === 'OWNER_PROTECTED'
        ? 'حساب المالك لا يُحذف من هنا.'
        : (j.code === 'NO_SECRET' ? 'خدمة الحذف غير مهيأة الآن. أبلغ المالك.' : (j.error || ('تعذّر الحذف (' + out.status + ')')));
      var err = new Error(msg);
      err.code = j.code;
      throw err;
    });
  }

  function signUp(email, password, displayName, captchaToken) {
    return loadClient().then(function (c) {
      var options = { data: { display_name: displayName || '' }, emailRedirectTo: accountUrl() };
      if (captchaToken) options.captchaToken = captchaToken;
      return c.auth.signUp({ email: email, password: password, options: options });
    }).then(function (res) {
      if (res.error) throw new Error(authError(res.error.message));
      return res.data;
    });
  }

  window.Auth = {
    resetPassword: resetPassword,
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
    setUserStatus: setUserStatus,
    deleteAccount: deleteAccount,
    authError: authError,
    listProfiles: listProfiles,
    session: function () { return session; },
    profile: function () { return profile; }
  };
})();
