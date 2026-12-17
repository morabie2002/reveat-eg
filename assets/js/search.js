/* ============================================================
   search.js — البحث المتقدم (نص + فئة + حالة + ترتيب)
   كل التصفية محلية على data/library.json؛ عند وجود خادم تصبح طلبًا واحدًا.
   ============================================================ */
(function () {
  'use strict';

  var state = { novels: [], categories: [], q: '', cats: [], status: 'all', sort: 'latest' };
  var $ = function (id) { return document.getElementById(id); };

  function catLabels(novel) {
    var out = [];
    state.categories.forEach(function (c) {
      if ((novel.categories || []).indexOf(c.key) > -1) out.push(c.label);
      (c.children || []).forEach(function (k) {
        if ((novel.categories || []).indexOf(k.key) > -1) out.push(k.label);
      });
    });
    return out.join(' · ');
  }

  function haystack(n) {
    return [n.title, n.author, n.translator, n.excerpt, catLabels(n), (n.categories || []).join(' ')]
      .filter(Boolean).join(' ').toLowerCase();
  }

  function matches(n) {
    if (state.q && haystack(n).indexOf(state.q) === -1) return false;
    if (state.cats.length && !state.cats.some(function (k) { return (n.categories || []).indexOf(k) > -1; })) return false;
    if (state.status !== 'all' && n.status !== state.status) return false;
    return true;
  }

  function sortList(list) {
    var out = list.slice();
    if (state.sort === 'alpha') out.sort(function (a, b) { return a.title.localeCompare(b.title, 'ar'); });
    else if (state.sort === 'chapters') out.sort(function (a, b) { return (b.chapterCount || 0) - (a.chapterCount || 0); });
    else out.sort(function (a, b) {
      var da = (a.latest && a.latest.date) || a.published || '';
      var db = (b.latest && b.latest.date) || b.published || '';
      return String(db).localeCompare(String(da));
    });
    return out;
  }

  function card(n) {
    return '<a class="novel-card" href="' + App.novelUrl(n.slug) + '">' +
      '<div class="cover-wrap">' +
        '<img src="' + App.esc(n.cover) + '" alt="غلاف ' + App.esc(n.title) + '" width="400" height="600" loading="lazy" decoding="async">' +
      '</div>' +
      '<h3>' + App.esc(n.title) + '</h3>' +
      '<div class="card-meta"><span>' + App.esc(n.author) + '</span>' +
        (catLabels(n) ? '<span class="sep">·</span><span>' + App.esc(catLabels(n)) + '</span>' : '') + '</div>' +
    '</a>';
  }

  function render() {
    var list = sortList(state.novels.filter(matches));
    $('results').innerHTML = list.map(card).join('');
    $('emptyState').hidden = list.length > 0;
    var bits = ['عدد النتائج: ' + list.length];
    if (state.q) bits.push('«' + state.q + '»');
    if (state.cats.length) bits.push(state.cats.length + ' فئة مختارة');
    $('summary').textContent = bits.join(' · ');
  }

  function buildChips() {
    var box = $('catChips');
    var html = '<button class="chip chip-all is-active" data-cat="__all" type="button">الكل</button>';
    state.categories.forEach(function (c) {
      html += '<button class="chip" data-cat="' + App.esc(c.key) + '" type="button">' + App.esc(c.label) + '</button>';
      (c.children || []).forEach(function (k) {
        html += '<button class="chip chip-sub" data-cat="' + App.esc(k.key) + '" type="button">' + App.esc(k.label) + '</button>';
      });
    });
    box.innerHTML = html;
  }

  function bind() {
    $('searchForm').addEventListener('submit', function (e) {
      e.preventDefault();
      state.q = $('q').value.trim().toLowerCase();
      render();
    });
    $('q').addEventListener('input', function () {
      state.q = $('q').value.trim().toLowerCase();
      render();
    });
    $('catChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      var key = b.dataset.cat;
      if (key === '__all') { state.cats = []; }
      else {
        var i = state.cats.indexOf(key);
        if (i > -1) state.cats.splice(i, 1); else state.cats.push(key);
      }
      document.querySelectorAll('#catChips [data-cat]').forEach(function (x) {
        var on = x.dataset.cat === '__all' ? state.cats.length === 0 : state.cats.indexOf(x.dataset.cat) > -1;
        x.classList.toggle('is-active', on);
        x.setAttribute('aria-pressed', String(on));
      });
      render();
    });
    $('statusChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-status]');
      if (!b) return;
      state.status = b.dataset.status;
      document.querySelectorAll('#statusChips [data-status]').forEach(function (x) {
        x.classList.toggle('is-active', x === b);
      });
      render();
    });
    $('sortChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sort]');
      if (!b) return;
      state.sort = b.dataset.sort;
      document.querySelectorAll('#sortChips [data-sort]').forEach(function (x) {
        x.classList.toggle('is-active', x === b);
      });
      render();
    });
  }

  App.loadLibrary().then(function (lib) {
    App.applySite(lib.site);
    state.novels = lib.novels || [];
    state.categories = lib.categories || [];
    var params = new URLSearchParams(location.search);
    if (params.get('q')) { state.q = params.get('q').trim().toLowerCase(); $('q').value = params.get('q'); }
    buildChips();
    bind();
    render();
  }).catch(function () {
    $('summary').textContent = 'تعذّر تحميل بيانات المكتبة.';
  });
})();
