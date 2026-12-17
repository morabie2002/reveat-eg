/* ============================================================
   home.js — الصفحة الرئيسية: البطاقة المميزة، التحديثات، المكتبة
   ============================================================ */
(function () {
  'use strict';
  var App = window.App;
  var state = { novels: [], query: '', genre: 'all' };

  function latestDate(novel) {
    return novel.latest ? novel.latest.date : (novel.published || '');
  }

  function sortNovels(list) {
    return list.slice().sort(function (a, b) {
      return String(latestDate(b)).localeCompare(String(latestDate(a)));
    });
  }

  function badge(status) {
    return '<span class="badge ' + App.statusClass(status) + '">' +
      '<span class="badge-dot"></span>' + App.statusLabel(status) + '</span>';
  }

  /* ---------- البطاقة المميزة ---------- */
  function renderHero(novel) {
    var hero = document.getElementById('hero');
    if (!novel) { hero.innerHTML = ''; return; }
    var progress = App.getProgress(novel.slug);
    var startLabel = progress && progress.chapterId ? 'أكمل القراءة' : 'ابدأ القراءة';
    var startHref = App.chapterUrl(novel.slug, progress && progress.chapterId ? progress.chapterId : (novel.chapters[0] || {}).id || 1);

    hero.innerHTML =
      '<article class="hero-card">' +
        '<a class="hero-cover" href="' + App.novelUrl(novel.slug) + '">' +
          '<img src="' + App.esc(novel.cover) + '" alt="غلاف ' + App.esc(novel.title) + '" width="416" height="624" fetchpriority="high" decoding="async">' +
        '</a>' +
        '<div class="hero-body">' +
          '<span class="hero-eyebrow">الرواية المميزة</span>' +
          '<h1>' + App.esc(novel.title) + '</h1>' +
          '<div class="novel-badges" style="margin-bottom:12px">' + badge(novel.status) +
            '<span class="badge">' + App.chapterCountLabel(novel.chapterCount) + '</span>' +
            ((novel.rating && novel.rating.score)
              ? '<span class="badge badge-rating">★ ' + Number(novel.rating.score).toFixed(1) + '</span>' : '') +
            novel.genres.slice(0, 2).map(function (g) { return '<span class="badge">' + App.esc(g) + '</span>'; }).join('') +
          '</div>' +
          '<p>' + App.esc(novel.excerpt || novel.description || '') + '</p>' +
          (novel.latest
            ? '<div class="hero-latest"><span class="dot"></span><span>آخر فصل:</span><strong>' +
              App.esc(novel.latest.title) + '</strong><span>·</span><span>' +
              App.formatShortDate(novel.latest.date) + '</span></div>'
            : '') +
          '<div class="hero-actions">' +
            '<a class="btn btn-primary" href="' + startHref + '">' + startLabel + '</a>' +
            '<a class="btn btn-ghost" href="' + App.novelUrl(novel.slug) + '">صفحة الرواية</a>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  /* ---------- شريط أحدث التحديثات ---------- */
  /* ---------- أكمل القراءة: يظهر فقط عند وجود تقدّم محفوظ فعلي ---------- */
  function renderResume(novels) {
    var box = document.getElementById('resumeSection');
    var best = null;
    novels.forEach(function (n) {
      var p = App.getProgress(n.slug);
      if (!p || !p.chapterId) return;
      if (!best || String(p.at || '') > String(best.p.at || '')) best = { n: n, p: p };
    });
    if (!best) { box.hidden = true; box.innerHTML = ''; return; }
    var chapter = best.n.chapters.filter(function (c) { return c.id === best.p.chapterId; })[0] || best.n.chapters[0];
    var pct = Math.max(1, Math.min(100, Math.round((best.p.percent || 0) * 100)));
    box.hidden = false;
    box.innerHTML =
      '<div class="section-head"><h2>أكمل القراءة</h2><span class="section-sub">من حيث توقفت</span></div>' +
      '<a class="resume-card" href="' + App.chapterUrl(best.n.slug, chapter.id) + '">' +
        '<img src="' + App.esc(best.n.cover) + '" alt="" width="52" height="78" decoding="async">' +
        '<div class="resume-body">' +
          '<div class="u-novel">' + App.esc(best.n.title) + '</div>' +
          '<div class="u-chapter">الفصل ' + App.esc(chapter.id) + ' — ' + App.esc(chapter.title) + '</div>' +
          '<div class="progress-line" role="img" aria-label="تقدم القراءة ' + pct + '٪"><span style="width:' + pct + '%"></span></div>' +
          '<div class="u-date">وصلت إلى ' + pct + '٪ من الفصل</div>' +
        '</div>' +
        '<span class="btn btn-primary">أكمل</span>' +
      '</a>';
  }

  function renderUpdates(novels) {
    var rail = document.getElementById('updatesRail');
    var items = [];
    novels.forEach(function (n) {
      n.chapters.forEach(function (c) {
        items.push({ novel: n, chapter: c });
      });
    });
    items.sort(function (a, b) { return String(b.chapter.date).localeCompare(String(a.chapter.date)); });
    items = items.slice(0, 6);

    rail.innerHTML = '<ul class="updates-list">' + items.map(function (it) {
      return '<li><a href="' + App.chapterUrl(it.novel.slug, it.chapter.id) + '">' +
        '<span class="up-num">' + App.esc(it.chapter.id) + '</span>' +
        '<span class="up-main">' +
          '<span class="up-novel">' + App.esc(it.novel.title) + '</span>' +
          '<span class="up-title">' + App.esc(it.chapter.title) + '</span>' +
        '</span>' +
        '<span class="up-date">' + App.formatShortDate(it.chapter.date) + '</span>' +
        '<span class="up-go" aria-hidden="true">←</span>' +
      '</a></li>';
    }).join('') + '</ul>';
  }

  /* ---------- التصفية ---------- */
  function renderChips(novels) {
    var box = document.getElementById('genreChips');
    var counts = {};
    novels.forEach(function (n) {
      n.genres.forEach(function (g) { counts[g] = (counts[g] || 0) + 1; });
    });
    var genres = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    var html = '<button class="chip" data-genre="all" aria-pressed="true">الكل</button>';
    html += genres.map(function (g) {
      return '<button class="chip" data-genre="' + App.esc(g) + '" aria-pressed="false">' + App.esc(g) + '</button>';
    }).join('');
    box.innerHTML = html;
    box.addEventListener('click', function (e) {
      var btn = e.target.closest('.chip');
      if (!btn) return;
      state.genre = btn.dataset.genre;
      box.querySelectorAll('.chip').forEach(function (c) {
        c.setAttribute('aria-pressed', String(c === btn));
      });
      renderGrid();
    });
  }

  function matches(novel) {
    if (state.genre !== 'all' && novel.genres.indexOf(state.genre) === -1) return false;
    var q = state.query.trim();
    if (!q) return true;
    var hay = [novel.title, novel.author, novel.excerpt, novel.genres.join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q.toLowerCase()) > -1;
  }

  function renderGrid() {
    var grid = document.getElementById('novelGrid');
    var pool = state.novels.filter(function (n) { return n.slug !== state.heroSlug; });
    var list = pool.filter(matches);
    document.getElementById('emptyState').hidden = list.length > 0;

    grid.innerHTML = list.map(function (n) {
      var progress = App.getProgress(n.slug);
      var progressBadge = progress && progress.chapterId
        ? '<span class="badge">تُقرأ الآن</span>' : '';
      return '<a class="novel-card" href="' + App.novelUrl(n.slug) + '">' +
        '<div class="cover-wrap">' +
          '<img src="' + App.esc(n.cover) + '" alt="غلاف ' + App.esc(n.title) + '" width="400" height="600" loading="lazy" decoding="async">' +
          '<div class="cover-top">' + badge(n.status) + '</div>' +
          '<div class="cover-bottom">' +
            '<span class="badge">' + App.chapterCountLabel(n.chapterCount) + '</span>' +
            progressBadge +
          '</div>' +
        '</div>' +
        '<h3>' + App.esc(n.title) + '</h3>' +
        '<div class="card-meta"><span>' + App.esc(n.author) + '</span><span class="sep">·</span><span>' + App.esc(n.genres.join('، ')) + '</span></div>' +
      '</a>';
    }).join('');
  }

  App.loadLibrary().then(function (lib) {
    App.applySite(lib.site);
    state.novels = sortNovels(lib.novels || []);
    state.heroSlug = state.novels.length ? state.novels[0].slug : null;
    var others = state.novels.length - 1;
    document.getElementById('library').hidden = others <= 0;
    document.getElementById('libraryCount').textContent = App.novelCountLabel(state.novels.length);
    renderHero(state.novels[0]);
    renderResume(state.novels);
    renderUpdates(state.novels);
    renderChips(state.novels);
    renderGrid();

    var input = document.getElementById('searchInput');
    var timer;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        state.query = input.value;
        renderGrid();
      }, 120);
    });
  }).catch(function (err) {
    document.getElementById('hero').innerHTML =
      '<p class="empty">تعذّر تحميل المكتبة: ' + App.esc(err.message) + '</p>';
  });
})();
