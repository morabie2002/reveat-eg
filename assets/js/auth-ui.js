/* ============================================================
   auth-ui.js — حالة الحساب في ترويسة الموقع
   ------------------------------------------------------------
   يعرض أزرار الدخول/التسجيل للزائر، وزر الحساب للمسجّل.
   الحالة تأتي من جلسة Supabase الحقيقية، ولا شيء يُخزَّن محليًا.
   ============================================================ */
(function () {
  'use strict';

  function $(sel) { return document.querySelector(sel); }
  function all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  function initialOf(profile, session) {
    var name = (profile && profile.display_name) || (session && session.user && session.user.email) || '';
    return name ? name.trim().charAt(0).toUpperCase() : '؟';
  }

  function apply(session, profile) {
    var signedIn = !!session;
    all('[data-auth="signin"], [data-auth="signup"]').forEach(function (el) {
      el.hidden = signedIn;
    });
    all('[data-auth="profile"]').forEach(function (el) {
      el.hidden = !signedIn;
      var init = el.querySelector('[data-profile-initial]');
      if (init && signedIn) init.textContent = initialOf(profile, session);
    });
    document.documentElement.dataset.authState = signedIn ? 'in' : 'out';
  }

  function start() {
    if (!window.Auth || !window.Auth.configured()) { apply(null, null); return; }
    window.Auth.getSession().then(function (session) {
      if (!session) { apply(null, null); return null; }
      return window.Auth.getProfile().then(function (profile) {
        apply(session, profile);
        return null;
      }).catch(function () { apply(session, null); });
    }).catch(function () { apply(null, null); });
  }

  window.AuthUI = { refresh: start };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
