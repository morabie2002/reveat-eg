/* جرس التنبيهات: صفوف المستخدم نفسه فقط، والقاعدة تمنع أي إدراج من المتصفح. */
(function () {
  'use strict';
  var state = { items: [], open: false };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function when(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
  }

  function paint() {
    var badge = $('notifBadge');
    var unread = state.items.filter(function (n) { return !n.read_at; }).length;
    if (badge) { badge.textContent = unread > 9 ? '٩+' : (unread ? String(unread) : ''); badge.hidden = !unread; }
    var list = $('notifList');
    if (!list) return;
    if (!state.items.length) { list.innerHTML = '<p class="hint">لا تنبيهات بعد.</p>'; return; }
    list.innerHTML = state.items.slice(0, 20).map(function (n) {
      var href = n.link || '#';
      return '<a class="notif-row' + (n.read_at ? '' : ' is-unread') + '" href="' + esc(href) + '">' +
        '<span class="notif-title">' + esc(n.title || 'تنبيه') + '</span>' +
        '<span class="notif-meta">' + esc(when(n.created_at)) + '</span></a>';
    }).join('');
  }

  function markRead() {
    var unread = state.items.filter(function (n) { return !n.read_at; });
    if (!unread.length || !window.Auth) return;
    var ids = unread.map(function (n) { return n.id; });
    var stamp = new Date().toISOString();
    window.Auth.client().then(function (c) {
      return c.from('notifications').update({ read_at: stamp }).in('id', ids);
    }).then(function (r) {
      if (r.error) return;
      state.items.forEach(function (n) { if (ids.indexOf(n.id) > -1) n.read_at = stamp; });
      paint();
    }).catch(function () {});
  }

  function load() {
    if (!window.Auth || !window.Auth.configured()) return;
    window.Auth.getSession().then(function (s) {
      if (!s) return;
      var btn = $('notifBtn');
      if (btn) btn.hidden = false;
      return window.Auth.client().then(function (c) {
        /* صفوف المستخدم نفسه فقط: القاعدة قد تسمح للموظف بقراءة صفوف غيره،
           والجرس لا يعرض إلا ما يخص صاحبه. */
        return c.from('notifications').select('*').eq('user_id', s.user.id).order('created_at', { ascending: false }).limit(30);
      }).then(function (r) {
        if (r.error) return;
        state.items = r.data || [];
        paint();
      });
    }).catch(function () {});
  }

  function init() {
    var btn = $('notifBtn'), panel = $('notifPanel');
    if (!btn || !panel) return;
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      panel.hidden = !panel.hidden;
      btn.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) markRead();
    });
    document.addEventListener('click', function (e) {
      if (panel.hidden) return;
      if (panel.contains(e.target) || btn.contains(e.target)) return;
      panel.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') panel.hidden = true; });
    load();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
