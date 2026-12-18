/* سجل القراءة: ما فتحه القارئ، متى، وهل أكمل الفصل */
(function () {
  'use strict';
  var state = { days: 7, reads: [], lib: null };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  function paint() {
    var box = $('historyList');
    var bySlug = {};
    ((state.lib && state.lib.novels) || []).forEach(function (n) { bySlug[n.slug] = n; });
    var since = state.days ? Date.now() - state.days * 86400000 : 0;
    var rows = state.reads.filter(function (r) {
      var t = Date.parse(r.last_read_at || r.first_read_at || '') || 0;
      return t >= since;
    }).sort(function (a, b) { return (Date.parse(b.last_read_at || '') || 0) - (Date.parse(a.last_read_at || '') || 0); });

    if (!rows.length) {
      box.innerHTML = '<p class="hint">' + (state.days ? 'لا قراءة في هذه الفترة.' : 'لا سجل قراءة بعد.') + ' <a href="index.html#library">ابدأ من المكتبة</a>.</p>';
      return;
    }
    box.innerHTML = '<ul class="hist-list">' + rows.map(function (r) {
      var n = bySlug[r.novel_slug] || { title: r.novel_slug, chapters: [] };
      var ch = (n.chapters || []).filter(function (c) { return String(c.id) === String(r.chapter_id); })[0];
      var when = App.formatDate(r.last_read_at || r.first_read_at);
      return '<li><a href="' + App.chapterUrl(r.novel_slug, r.chapter_id) + '">' +
        '<span class="hist-main">' + esc(n.title) + ' — الفصل ' + esc(r.chapter_id) + (ch && ch.title ? ' · ' + esc(ch.title) : '') + '</span>' +
        '<span class="hist-meta">' + esc(when) + (r.completed ? ' · مكتمل' : ' · غير مكتمل') + '</span></a></li>';
    }).join('') + '</ul>';
    var label = $('historyRange');
    if (label) label.textContent = state.days ? 'آخر ' + state.days + ' يومًا' : 'كل السجل';
  }

  function load() {
    if (!window.Auth || !window.Auth.configured()) { $('historyList').innerHTML = '<p class="hint">سجّل الدخول لعرض سجل قراءتك.</p>'; return; }
    window.Auth.getSession().then(function (s) {
      if (!s) { $('historyList').innerHTML = '<p class="hint">سجّل الدخول لعرض سجل قراءتك. <a href="account.html">تسجيل الدخول</a></p>'; return; }
      return Promise.all([
        window.Auth.client().then(function (c) {
          return c.from('chapter_reads').select('novel_slug, chapter_id, completed, first_read_at, last_read_at').eq('user_id', s.user.id);
        }),
        window.App.loadLibrary()
      ]).then(function (out) {
        state.reads = out[0].data || [];
        state.lib = out[1];
        paint();
      });
    }).catch(function () { $('historyList').innerHTML = '<p class="hint">تعذّر تحميل السجل.</p>'; });
  }

  function init() {
    var filters = $('historyFilters');
    if (filters) filters.addEventListener('click', function (e) {
      var b = e.target.closest('[data-days]');
      if (!b) return;
      filters.querySelectorAll('[data-days]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      state.days = parseInt(b.dataset.days, 10) || 0;
      paint();
    });
    load();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
