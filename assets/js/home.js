/* ============================================================
   home.js — الصفحة الرئيسية: البطاقة المميزة، التحديثات، المكتبة
   ============================================================ */
(function () {
  'use strict';
  var App = window.App;
  var state = { novels: [], query: '', facets: [], labels: {}, heroSlug: null };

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

  function badgesMarkup(novel, limit) {
    // شارة الحالة تُعرض منفصلة، فلا نكرّرها
    var list = App.novelBadges(novel).filter(function (b) { return b.cls !== 'badge-status-completed'; });
    if (limit) list = list.slice(0, limit);
    return list.map(function (b) {
      return '<span class="badge ' + b.cls + '">' + b.label + '</span>';
    }).join('');
  }

  function novelCategoryLabels(novel) {
    var keys = novel.categories || [];
    if (keys.length) {
      return keys.map(function (k) { return state.labels[k] || k; }).join('، ');
    }
    return (novel.genres || []).join('، ');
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
          '<h1><a class="hero-title-link" href="' + App.novelUrl(novel.slug) + '">' + App.esc(novel.title) + '</a></h1>' +
          '<div class="novel-badges" style="margin-bottom:12px">' + badge(novel.status) +
            '<span class="badge">' + App.chapterCountLabel(novel.chapterCount) + '</span>' +
            badgesMarkup(novel) +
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
      '<div class="section-head"><h2>أكمل القراءة</h2><span class="section-sub">من حيث توقفت · التقدّم محفوظ على هذا الجهاز</span></div>' +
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
      return '<li>' +
        '<a class="up-chapter" href="' + App.chapterUrl(it.novel.slug, it.chapter.id) + '">' +
          '<span class="up-num">' + App.esc(it.chapter.id) + '</span>' +
          '<span class="up-main">' +
            '<span class="up-title">' + App.esc(it.chapter.title) + '</span>' +
          '</span>' +
          '<span class="up-date">' + App.formatShortDate(it.chapter.date) + '</span>' +
          '<span class="up-go" aria-hidden="true">←</span>' +
        '</a>' +
        '<a class="up-novel" href="' + App.novelUrl(it.novel.slug) + '">' + App.esc(it.novel.title) + '</a>' +
      '</li>';
    }).join('') + '</ul>';
  }

  /* ---------- التصفية: فئات متعددة الاختيار بمستويين ---------- */
  function countFor(novels, key) {
    return novels.filter(function (n) {
      return (n.categories || []).indexOf(key) > -1;
    }).length;
  }

  function renderChips(novels, categories) {
    var box = document.getElementById('genreChips');
    var html = '<div class="facet-row">' +
      '<button class="chip chip-all" data-facet="__all" aria-pressed="' + (state.facets.length ? 'false' : 'true') + '">الكل</button>' +
      '</div>';
    (categories || []).forEach(function (cat) {
      var kids = (cat.children || []).filter(function (k) { return countFor(novels, k.key) > 0; });
      var own = countFor(novels, cat.key);
      if (!kids.length && !own) return;
      html += '<div class="facet-group">' +
        '<span class="facet-label">' + App.esc(cat.label) + '</span>' +
        '<div class="facet-chips">' +
          (own ? '<button class="chip" data-facet="' + App.esc(cat.key) + '" aria-pressed="false">' +
            App.esc(cat.label) + ' <span class="chip-count">' + own + '</span></button>' : '') +
          kids.map(function (k) {
            return '<button class="chip" data-facet="' + App.esc(k.key) + '" aria-pressed="false">' +
              App.esc(k.label) + ' <span class="chip-count">' + countFor(novels, k.key) + '</span></button>';
          }).join('') +
        '</div>' +
      '</div>';
    });
    box.innerHTML = html;

    box.addEventListener('click', function (e) {
      var btn = e.target.closest('.chip');
      if (!btn) return;
      var key = btn.dataset.facet;
      if (key === '__all') { state.facets = []; }
      else {
        var i = state.facets.indexOf(key);
        if (i > -1) state.facets.splice(i, 1); else state.facets.push(key);
      }
      syncFacetState();
      renderGrid();
    });
    syncFacetState();
  }

  function syncFacetState() {
    document.querySelectorAll('#genreChips .chip').forEach(function (c) {
      var key = c.dataset.facet;
      var on = key === '__all' ? state.facets.length === 0 : state.facets.indexOf(key) > -1;
      c.setAttribute('aria-pressed', String(on));
    });
  }

  function matches(novel) {
    if (state.facets.length) {
      var cats = novel.categories || [];
      var hit = state.facets.some(function (k) { return cats.indexOf(k) > -1; });
      if (!hit) return false;
    }
    var q = state.query.trim();
    if (!q) return true;
    var hay = [novel.title, novel.author, novel.excerpt, (novel.genres || []).join(' '),
      (novel.categories || []).map(function (k) { return state.labels[k] || ''; }).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q.toLowerCase()) > -1;
  }

  function libraryPool() {
    return state.novels.filter(function (n) { return n.slug !== state.heroSlug; });
  }

  function renderGrid() {
    var grid = document.getElementById('novelGrid');
    var list = libraryPool().filter(matches);
    document.getElementById('emptyState').hidden = list.length > 0;

    grid.innerHTML = list.map(function (n) {
      var progress = App.getProgress(n.slug);
      var progressBadge = progress && progress.chapterId
        ? '<span class="badge">تُقرأ الآن</span>' : '';
      return '<a class="novel-card" href="' + App.novelUrl(n.slug) + '">' +
        '<div class="cover-wrap">' +
          '<img src="' + App.esc(n.cover) + '" alt="غلاف ' + App.esc(n.title) + '" width="400" height="600" loading="lazy" decoding="async">' +
          '<div class="cover-top">' + badge(n.status) + badgesMarkup(n, 1) + '</div>' +
          '<div class="cover-bottom">' +
            '<span class="badge">' + App.chapterCountLabel(n.chapterCount) + '</span>' +
            progressBadge +
          '</div>' +
        '</div>' +
        '<h3>' + App.esc(n.title) + '</h3>' +
        '<div class="card-meta"><span>' + App.esc(n.author) + '</span><span class="sep">·</span><span>' + App.esc(novelCategoryLabels(n)) + '</span></div>' +
      '</a>';
    }).join('');
  }


  /* ---------- الأكثر قراءة (readers_leaderboard) ---------- */
  function restRpc(fn) {
    var cfg = window.SUPABASE_CONFIG || {};
    var base = String(cfg.url || '').replace(/\/$/, '');
    if (!base || !cfg.anonKey) return Promise.reject(new Error('no config'));
    return fetch(base + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: {
        apikey: cfg.anonKey,
        Authorization: 'Bearer ' + cfg.anonKey,
        'Content-Type': 'application/json'
      },
      body: '{}',
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function boardMetric(row) {
    var parts = [];
    if (row.chapters_read) parts.push(row.chapters_read + ' فصلًا');
    if (row.novels_read) parts.push(row.novels_read + ' رواية');
    return parts.join(' · ');
  }

  function renderReadersBoard() {
    var sec = document.getElementById('readersBoardSection');
    var box = document.getElementById('readersBoardBody');
    if (!sec || !box) return;
    restRpc('readers_leaderboard').then(function (rows) {
      rows = (rows || []).filter(function (r) { return r && (r.chapters_read || r.novels_read); });
      if (!rows.length) { sec.hidden = true; return; }
      box.innerHTML = '<ol class="board-list">' + rows.slice(0, 10).map(function (r, i) {
        var name = r.display_name || 'قارئ';
        var inner = (r.avatar_url ? '<img class="board-avatar" src="' + App.esc(r.avatar_url) + '" alt="" width="32" height="32" loading="lazy">' : '') +
          '<span class="board-name">' + App.esc(name) + '</span>';
        return '<li class="board-row">' +
          '<span class="board-rank">' + (i + 1) + '</span>' +
          (r.user_id ? '<a class="board-who" href="user/?u=' + encodeURIComponent(r.user_id) + '">' + inner + '</a>' : '<span class="board-who">' + inner + '</span>') +
          '<span class="board-metric">' + App.esc(boardMetric(r)) + '</span>' +
        '</li>';
      }).join('') + '</ol>';
      sec.hidden = false;
    }).catch(function () {
      /* لا بيانات ولا أرقام مخترعة: القسم يبقى مخفيًا تمامًا عند الفشل */
      sec.hidden = true;
    });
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
    state.labels = App.categoryLabels(lib);
    renderChips(libraryPool(), lib.categories);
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
    renderReadersBoard();
  }).catch(function (err) {
    document.getElementById('hero').innerHTML =
      '<p class="empty">تعذّر تحميل المكتبة: ' + App.esc(err.message) + '</p>';
  });
})();
