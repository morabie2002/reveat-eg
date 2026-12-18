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

  function remember(signedIn, initial) {
    try {
      if (signedIn) localStorage.setItem('auth.hint', JSON.stringify({ initial: initial, at: Date.now() }));
      else localStorage.removeItem('auth.hint');
    } catch (e) {}
  }

  /* صورة المستخدم في الترويسة، والحرف بديلًا فقط عند غياب الصورة */
  function paintAvatar(el, profile, session) {
    var img = el.querySelector('#profileMenuImg') || el.querySelector('img');
    var init = el.querySelector('[data-profile-initial]');
    var url = profile && profile.avatar_url;
    if (init) init.textContent = initialOf(profile, session);
    if (img) {
      if (url) { img.src = url; img.hidden = false; if (init) init.hidden = true; }
      else { img.hidden = true; img.removeAttribute('src'); if (init) init.hidden = false; }
    }
  }

  /* عنصر «لوحة الإدارة» يظهر فقط لمن تسمح له القاعدة فعلًا */
  function gateAdminItem(profile) {
    var items = all('[data-menu-admin]');
    if (!items.length) return;
    var role = (profile && profile.role) || '';
    var staff = role === 'owner' || role === 'admin' || role === 'moderator';
    var show = staff;
    function set(v) { items.forEach(function (a) { a.hidden = !v; }); }
    if (staff) { set(true); return; }
    set(false);
    if (!window.Auth || !window.Auth.client) return;
    window.Auth.client().then(function (c) { return c.rpc('can_edit_content'); })
      .then(function (r) { if (!r.error && r.data === true) set(true); })
      .catch(function () {});
  }

  /* رابط «الترجمة» لمن له صفة مترجم أو ناشر على رواية: صفحة مستقلة ببوابتها،
     لأن مترجمًا بلا أي صلاحية إدارية يجب أن يصل إلى ترجماته. */
  function gateTranslateItem(session) {
    var menu = document.getElementById('profileDropdown');
    if (!menu || !session) return;
    var link = document.getElementById('menuTranslate');
    if (!link) {
      link = document.createElement('a');
      link.id = 'menuTranslate';
      link.setAttribute('role', 'menuitem');
      link.href = 'translate/';
      link.textContent = 'الترجمة';
      link.hidden = true;
      var admin = menu.querySelector('[data-menu-admin]');
      if (admin) menu.insertBefore(link, admin);
      else menu.insertBefore(link, menu.firstChild);
    }
    if (!window.Auth || !window.Auth.client) return;
    window.Auth.client().then(function (c) {
      return c.from('novel_attributions').select('role').eq('user_id', session.user.id).limit(1);
    }).then(function (r) {
      if (!r.error && (r.data || []).length) link.hidden = false;
    }).catch(function () {});
  }

  function apply(session, profile) {
    var signedIn = !!session;
    var initial = signedIn ? initialOf(profile, session) : '';
    remember(signedIn, initial);
    document.documentElement.setAttribute('data-auth-hint', signedIn ? 'in' : 'out');
    all('[data-auth="signin"], [data-auth="signup"]').forEach(function (el) {
      el.hidden = signedIn;
    });
    all('[data-auth="profile"]').forEach(function (el) {
      el.hidden = !signedIn;
      if (signedIn) paintAvatar(el, profile, session);
    });
    if (signedIn) { gateAdminItem(profile); gateTranslateItem(session); }
    document.documentElement.dataset.authState = signedIn ? 'in' : 'out';
  }

  /* القائمة المنسدلة: تُفتح بالنقر، تُغلق بنقرة خارجها أو بمفتاح Escape */
  function initMenu() {
    var btn = document.getElementById('profileMenuBtn');
    var menu = document.getElementById('profileDropdown');
    if (!btn || !menu) return;
    function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', function (e) {
      if (menu.hidden) return;
      if (menu.contains(e.target) || btn.contains(e.target)) return;
      close();
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    var out = document.getElementById('menuSignOut');
    if (out) out.addEventListener('click', function () {
      close();
      window.Auth.signOut().then(function () { location.href = './'; })
        .catch(function () { location.reload(); });
    });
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

  /* تطبيق التلميح فورًا: العناصر موجودة لأن هذا الملف في نهاية الصفحة،
     فنملأ الحرف الأول قبل أن يرسم المتصفح الترويسة، بلا فراغ ولا قفزة. */
  (function paintHint() {
    var hint = window.__authHint;
    if (!hint || !hint.initial) return;
    all('[data-auth="profile"]').forEach(function (el) {
      var init = el.querySelector('[data-profile-initial]');
      if (init) init.textContent = hint.initial;
    });
  })();

  window.AuthUI = { refresh: start };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { initMenu(); start(); });
  } else {
    initMenu();
    start();
  }
})();
