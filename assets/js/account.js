/* ============================================================
   account.js — صفحة الحساب: دخول، إنشاء حساب، الخروج
   ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var state = { session: null, profile: null };

  function setStatus(el, msg, kind) {
    var n = typeof el === 'string' ? $(el) : el;
    if (!n) return;
    n.textContent = msg || '';
    n.className = 'status' + (kind ? ' ' + kind : '');
  }

  function setMode(mode) {
    var signin = mode !== 'signup';
    $('signinForm').hidden = !signin;
    $('signupForm').hidden = signin;
    $('accountTitle').textContent = signin ? 'الدخول إلى حسابك' : 'إنشاء حساب قارئ';
    document.querySelectorAll('#authTabs [data-mode]').forEach(function (b) {
      var on = b.dataset.mode === mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function paint(session, profile) {
    state.session = session;
    state.profile = profile;
    var signedIn = !!session;
    $('authTabs').hidden = signedIn;
    $('signinForm').hidden = signedIn || $('signupForm').hidden === false && false;
    if (signedIn) {
      $('signinForm').hidden = true;
      $('signupForm').hidden = true;
      $('accountPanel').hidden = false;
      $('accountTitle').textContent = 'حسابك';
      $('accountState').textContent = 'مسجّل';
      $('accEmail').textContent = session.user.email || '';
      $('accRole').textContent = (profile && profile.role) || 'قارئ';
      $('accActive').textContent = profile && profile.is_active === false ? 'موقوف' : 'نشط';
      var staff = profile && (profile.role === 'owner' || profile.role === 'admin' ||
        (profile.permissions || []).indexOf('comments.moderate') > -1 ||
        (profile.permissions || []).indexOf('novels.manage') > -1);
      $('adminLink').hidden = !staff;
    } else {
      $('accountPanel').hidden = true;
      $('accountState').textContent = 'زائر';
      setMode(location.search.indexOf('mode=signup') > -1 ? 'signup' : 'signin');
    }
  }

  function refresh() {
    if (!window.Auth || !window.Auth.configured()) {
      $('accountState').textContent = 'غير مُهيّأ';
      setStatus('authHint', 'لم يُضبط اتصال Supabase في هذا البناء بعد.', 'err');
      return;
    }
    window.Auth.getSession().then(function (session) {
      if (!session) { paint(null, null); return null; }
      return window.Auth.getProfile().then(function (profile) {
        paint(session, profile);
        return null;
      }).catch(function () { paint(session, null); });
    }).catch(function (err) {
      setStatus('authHint', 'تعذّر قراءة الجلسة: ' + err.message, 'err');
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('#authTabs [data-mode]').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.mode); });
    });

    $('signinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      setStatus('signinStatus', 'جارٍ الدخول…');
      window.Auth.signIn($('signinEmail').value.trim(), $('signinPassword').value)
        .then(function () { return refresh(); })
        .then(function () { if (window.AuthUI) window.AuthUI.refresh(); setStatus('signinStatus', 'تم الدخول.', 'ok'); })
        .catch(function (err) { setStatus('signinStatus', 'تعذّر الدخول: ' + err.message, 'err'); });
    });

    $('signupForm').addEventListener('submit', function (e) {
      e.preventDefault();
      setStatus('signupStatus', 'جارٍ إنشاء الحساب…');
      window.Auth.signUp($('signupEmail').value.trim(), $('signupPassword').value, $('signupName').value.trim())
        .then(function (data) {
          if (data && data.session) {
            return refresh().then(function () {
              if (window.AuthUI) window.AuthUI.refresh();
              setStatus('signupStatus', 'تم إنشاء الحساب وتسجيل الدخول.', 'ok');
            });
          }
          setStatus('signupStatus', 'أنشأنا الحساب. افتح رسالة التأكيد في بريدك ثم سجّل الدخول.', 'ok');
          return null;
        })
        .catch(function (err) { setStatus('signupStatus', 'تعذّر إنشاء الحساب: ' + err.message, 'err'); });
    });

    $('signOutBtn').addEventListener('click', function () {
      setStatus('accountStatus', 'جارٍ الخروج…');
      window.Auth.signOut().then(function () {
        setStatus('accountStatus', 'تم الخروج.', 'ok');
        if (window.AuthUI) window.AuthUI.refresh();
        return refresh();
      }).catch(function (err) { setStatus('accountStatus', 'تعذّر الخروج: ' + err.message, 'err'); });
    });

    refresh();
  });
})();
