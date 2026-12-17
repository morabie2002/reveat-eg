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

  function configured() { return !!(cfg.url && cfg.anonKey); }

  function loadClient() {
    if (!configured()) return Promise.reject(new Error('SUPABASE_NOT_CONFIGURED'));
    if (!clientPromise) {
      clientPromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')
        .then(function (mod) {
          return mod.createClient(cfg.url, cfg.anonKey, {
            auth: { persistSession: true, autoRefreshToken: true }
          });
        })
        .catch(function (err) {
          clientPromise = null;
          throw new Error('تعذّر تحميل عميل Supabase (تحقّق من الاتصال بالإنترنت): ' + err.message);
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

  function signIn(email, password) {
    return loadClient()
      .then(function (c) { return c.auth.signInWithPassword({ email: email, password: password }); })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        session = res.data.session;
        return session;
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

  function signUp(email, password, displayName) {
    return loadClient().then(function (c) {
      return c.auth.signUp({
        email: email,
        password: password,
        options: { data: { display_name: displayName || '' } }
      });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data;
    });
  }

  window.Auth = {
    configured: configured,
    client: loadClient,
    getSession: getSession,
    getProfile: getProfile,
    signIn: signIn,
    signUp: signUp,
    signOut: signOut,
    role: role,
    setAccess: setAccess,
    listProfiles: listProfiles,
    session: function () { return session; },
    profile: function () { return profile; }
  };
})();
