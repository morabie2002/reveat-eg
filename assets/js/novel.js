/* ============================================================
   novel.js — صفحة الرواية
   ============================================================ */
(function () {
  'use strict';
  var App = window.App;
  var params = new URLSearchParams(location.search);
  var slug = params.get('n');
  var wantChapter = params.get('c');
  /* رابط التنبيه يأتي بصيغة novel/?n=..&c=..: ننقل القارئ إلى الفصل مباشرة */
  if (slug && wantChapter) {
    location.replace('reader/?n=' + encodeURIComponent(slug) + '&c=' + encodeURIComponent(wantChapter));
  }

  function badge(status) {
    return '<span class="badge ' + App.statusClass(status) + '"><span class="badge-dot"></span>' +
      App.statusLabel(status) + '</span>';
  }

  function chapterItem(novel, c, resumeId) {
    var isCurrent = resumeId === c.id;
    return '<li><a href="' + App.chapterUrl(novel.slug, c.id) + '">' +
      '<span class="chapter-num">' + App.esc(c.id) + '</span>' +
      '<span class="chapter-name">' + App.esc(c.title) + '</span>' +
      (isCurrent ? '<span class="chapter-read">موضعك</span>' : '') +
      '<span class="chapter-date">' + App.formatShortDate(c.date) + '</span>' +
    '</a></li>';
  }

  // فهرس الفصول: مجلدات إن وُجدت، وإلا قائمة واحدة
  var order = 'asc';

  function chaptersMarkup(novel, resumeId) {
    var byId = {};
    novel.chapters.forEach(function (c) { byId[c.id] = c; });
    var volumes = novel.volumes || [];
    var chapters = novel.chapters.slice();
    if (order === 'desc') chapters.reverse();
    if (!volumes.length) {
      return '<ol class="chapter-list">' + chapters.map(function (c) {
        return chapterItem(novel, c, resumeId);
      }).join('') + '</ol>';
    }
    var used = {};
    var html = '';
    var volIndex = 0;
    var volList = order === 'desc' ? volumes.slice().reverse() : volumes;
    /* المجلد الأول مفتوح افتراضيًا حتى لا تكون الصفحة صناديق مغلقة */
    function volumeBlock(title, items) {
      var i = volIndex++;
      var open = i === 0;
      var bodyId = 'vol-body-' + i;
      return '<div class="volume-head' + (open ? ' is-open' : '') + '">' +
          '<button class="volume-toggle" type="button" data-vol="' + bodyId + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="' + bodyId + '">' +
            '<span class="vol-caret" aria-hidden="true">' + (open ? '▾' : '▸') + '</span>' +
            '<h3>' + App.esc(title || 'مجلد') + '</h3>' +
            '<span class="count">' + App.chapterCountLabel(items.length) + '</span>' +
          '</button></div>' +
        '<ol class="chapter-list" id="' + bodyId + '"' + (open ? '' : ' hidden') + '>' + items.map(function (c) {
          return chapterItem(novel, c, resumeId);
        }).join('') + '</ol>';
    }
    volList.forEach(function (v) {
      var items = (v.chapters || []).map(function (id) { return byId[String(id)]; }).filter(Boolean);
      if (order === 'desc') items.reverse();
      if (!items.length) return;
      items.forEach(function (c) { used[c.id] = true; });
      html += volumeBlock(v.title, items);
    });
    var rest = novel.chapters.filter(function (c) { return !used[c.id]; });
    if (order === 'desc') rest.reverse();
    if (rest.length) html += volumeBlock('فصول أخرى', rest);
    return html;
  }

  function render(lib, novel) {
    var progress = App.getProgress(novel.slug);
    var first = novel.chapters[0] || { id: 1 };
    var last = novel.chapters[novel.chapters.length - 1] || first;
    var resumeId = progress && progress.chapterId ? progress.chapterId : null;
    var resumeChapter = resumeId ? novel.chapters.filter(function (c) { return c.id === resumeId; })[0] : null;
    var startHref = App.chapterUrl(novel.slug, resumeId || first.id);
    var startLabel = resumeChapter ? 'أكمل من الفصل ' + resumeId : 'ابدأ القراءة';

    document.title = novel.title + ' — ' + (lib.site ? lib.site.title : 'رواياتي');

    var page = document.getElementById('novelPage');
    page.innerHTML =
      '<article class="novel-hero">' +
        '<div class="novel-top">' +
          '<div class="hero-cover"><img src="' + App.esc(novel.cover) + '" alt="غلاف ' + App.esc(novel.title) + '" width="464" height="696" fetchpriority="high" decoding="async"></div>' +
          '<div class="novel-head">' +
            '<h1>' + App.esc(novel.title) + '</h1>' +
            (window.Report
              ? '<div class="novel-actions">' + window.Report.button('novel', novel.slug, novel.title, 'report-inline') + '</div>'
              : '') +
            ((novel.altTitles && novel.altTitles.length)
              ? '<p class="novel-alt">تُعرف أيضاً بـ ' + novel.altTitles.map(function (t) {
                  return '<span>' + App.esc(t) + '</span>';
                }).join(' · ') + '</p>'
              : '') +
            '<p class="novel-byline">بقلم <span>' + App.esc(novel.author) + '</span>' +
              (novel.translator ? '<br><span class="novel-translator">ترجمة: ' + App.esc(novel.translator) + '</span>' : '') +
            '</p>' +
            '<div class="novel-badges">' + badge(novel.status) +
              App.novelBadges(novel).filter(function (b) { return b.cls !== 'badge-status-completed'; })
                .map(function (b) { return '<span class="badge ' + b.cls + '">' + b.label + '</span>'; }).join('') +
              '<span class="badge">' + App.chapterCountLabel(novel.chapterCount) + '</span>' +
              novel.genres.map(function (g) { return '<span class="badge">' + App.esc(g) + '</span>'; }).join('') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="novel-body">' +
          '<p class="novel-desc">' + App.esc(novel.description || novel.excerpt || '') + '</p>' +
          ((novel.tags && novel.tags.length)
            ? '<div class="tag-row">' + novel.tags.map(function (t) {
                return '<span class="tag">#' + App.esc(t) + '</span>';
              }).join('') + '</div>'
            : '') +
          '<div class="novel-stats">' +
            '<div><strong>' + novel.chapterCount + '</strong><span>الفصول المنشورة</span></div>' +
            '<div><strong>' + App.statusLabel(novel.status) + '</strong><span>حالة الرواية</span></div>' +
            '<div><strong>' + App.formatShortDate(novel.latest ? novel.latest.date : novel.published) + '</strong><span>آخر تحديث</span></div>' +
          '</div>' +
          '<div class="novel-actions">' +
            '<a class="btn btn-primary" href="' + startHref + '">' + startLabel + '</a>' +
            '<button class="btn btn-ghost fav-btn" id="favBtn" type="button" aria-pressed="false">أضف إلى المفضّلة</button>' +
            '<button class="btn btn-ghost" id="supportBtn" type="button" hidden>دعم</button>' +
            '<a class="btn btn-ghost" href="' + App.chapterUrl(novel.slug, last.id) + '">أحدث فصل</a>' +
          '</div>' +
        '</div>' +
      '</article>' +
      '<div class="chapters-head"><h2>الفصول</h2>' +
        '<div class="chapters-tools">' +
          '<span class="chapter-find"><input type="search" id="chapterFind" inputmode="numeric" autocomplete="off" placeholder="رقم الفصل" aria-label="ابحث برقم الفصل">' +
          '<button class="btn btn-ghost" id="chapterFindGo" type="button">اذهب</button></span>' +
          (novel.chapterCount > 8 ? '<button class="btn btn-ghost" id="orderToggle" type="button">الأحدث أولاً</button>' : '') +
          '<span class="count">' + App.chapterCountLabel(novel.chapterCount) + '</span>' +
        '</div>' +
      '</div>' +
      '<p class="chapter-find-msg" id="chapterFindMsg" hidden></p>' +
      chaptersMarkup(novel, resumeId);
  }

  /* طيّ المجلدات: كل رأس مجلد يفتح ويغلق فصوله */
  function bindVolumes() {
    document.querySelectorAll('.volume-toggle').forEach(function (b) {
      b.addEventListener('click', function () {
        var body = document.getElementById(b.getAttribute('data-vol'));
        if (!body) return;
        var open = body.hidden;
        body.hidden = !open;
        b.setAttribute('aria-expanded', String(open));
        var head = b.closest('.volume-head');
        if (head) head.classList.toggle('is-open', open);
        var caret = b.querySelector('.vol-caret');
        if (caret) caret.textContent = open ? '▾' : '▸';
      });
    });
  }

  /* البحث برقم الفصل: يبحث في كل فصول الرواية، ويفتح مجلد الفصل المخفي */
  function bindChapterFind(novel) {
    var input = document.getElementById('chapterFind');
    var go = document.getElementById('chapterFindGo');
    var msg = document.getElementById('chapterFindMsg');
    if (!input) return;
    function say(text, bad) {
      if (!msg) return;
      msg.hidden = !text;
      msg.className = 'chapter-find-msg' + (bad ? ' is-err' : '');
      msg.textContent = text || '';
    }
    function find() {
      var raw = String(input.value || '').trim();
      if (!raw) { say(''); return; }
      var num = raw.replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); }).replace(/[^0-9]/g, '');
      if (!num) { say('اكتب رقم الفصل بالأرقام.', true); return; }
      var chapter = (novel.chapters || []).filter(function (c) { return String(c.id) === num; })[0];
      if (!chapter) { say('لا يوجد فصل بالرقم ' + num + ' في هذه الرواية.', true); return; }
      var link = document.querySelector('.chapter-list a[href*="c=' + encodeURIComponent(chapter.id) + '"]') ||
        Array.from(document.querySelectorAll('.chapter-list a')).filter(function (a) {
          return (a.getAttribute('href') || '').indexOf('c=' + chapter.id) > -1;
        })[0];
      if (!link) { say('لا يوجد فصل بالرقم ' + num + ' في هذه الرواية.', true); return; }
      var list = link.closest('.chapter-list');
      if (list && list.hidden) {
        list.hidden = false;
        var toggle = document.querySelector('.volume-toggle[data-vol="' + list.id + '"]');
        if (toggle) {
          toggle.setAttribute('aria-expanded', 'true');
          var head = toggle.closest('.volume-head');
          if (head) head.classList.add('is-open');
          var caret = toggle.querySelector('.vol-caret');
          if (caret) caret.textContent = '▾';
        }
      }
      say('الفصل ' + num + ': ' + (chapter.title || ''), false);
      link.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var li = link.closest('li');
      if (li) {
        li.classList.add('is-target');
        setTimeout(function () { li.classList.remove('is-target'); }, 2500);
      }
    }
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); find(); } });
    input.addEventListener('input', function () { if (msg && !msg.hidden) say(''); });
    if (go) go.addEventListener('click', find);
  }

  function bindOrderToggle(novel) {
    var btn = document.getElementById('orderToggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      order = order === 'asc' ? 'desc' : 'asc';
      btn.textContent = order === 'asc' ? 'الأحدث أولاً' : 'الترتيب الأصلي';
      var head = document.querySelector('.chapters-head');
      var old = document.querySelectorAll('.chapter-list, .volume-head');
      var tmp = document.createElement('div');
      tmp.innerHTML = chaptersMarkup(novel, (App.getProgress(novel.slug) || {}).chapterId || null);
      old.forEach(function (n) { n.remove(); });
      while (tmp.firstChild) head.parentNode.insertBefore(tmp.firstChild, btn.closest('.chapters-head').nextSibling);
      bindVolumes();
    });
  }

  /* النسبة: الناشر والمترجم والمساهمون، بأسماء حساباتهم ورابط لكل ملف */
  function renderAttribution(novel) {
    var ids = [];
    if (novel.publisher_id) ids.push(novel.publisher_id);
    if (novel.translator_id) ids.push(novel.translator_id);
    (novel.contributors || []).forEach(function (c) { if (c && c.user_id) ids.push(c.user_id); });
    if (!ids.length) return;
    var host = document.getElementById('novelAttribution');
    if (!host) {
      host = document.createElement('div');
      host.id = 'novelAttribution';
      host.className = 'novel-attribution';
      var hero = document.querySelector('.novel-hero .novel-meta') || document.querySelector('.novel-hero');
      if (hero && hero.parentNode) hero.parentNode.insertBefore(host, hero.nextSibling);
      else document.querySelector('main').prepend(host);
    }
    var cfg = window.SUPABASE_CONFIG || {};
    fetch(String(cfg.url).replace(/\/$/, '') + '/rest/v1/rpc/comment_authors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey || '', Authorization: 'Bearer ' + (cfg.anonKey || '') },
      body: JSON.stringify({ ids: ids })
    }).then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
      var by = {};
      (rows || []).forEach(function (a) { by[a.user_id] = a; });
      function chip(uid, label) {
        var a = by[uid];
        if (!a) return '';
        return '<a class="attr-chip" href="user/?u=' + encodeURIComponent(uid) + '">' +
          (a.avatar_url ? '<img src="' + a.avatar_url + '" alt="" width="24" height="24" loading="lazy">' : '') +
          '<span class="attr-role">' + label + '</span><span class="attr-name">' + (a.display_name || 'حساب') + '</span></a>';
      }
      var html = '';
      if (novel.publisher_id) html += chip(novel.publisher_id, 'الناشر');
      if (novel.translator_id) html += chip(novel.translator_id, 'المترجم');
      (novel.contributors || []).forEach(function (c) {
        if (c && c.user_id) html += chip(c.user_id, c.role === 'publisher' ? 'نشر مشترك' : 'ترجمة مشتركة');
      });
      if (html) { host.innerHTML = html; host.hidden = false; }
    }).catch(function () {});
  }

  /* المفضّلة: زر واحد يبدّل الحالة، والقاعدة تفرض ملكية الصف */
  function initFavourite(slug) {
    var btn = document.getElementById('favBtn');
    if (!btn || !window.Auth || !window.Auth.configured()) return;
    var on = false;
    function paint() {
      btn.textContent = on ? 'في المفضّلة ✓' : 'أضف إلى المفضّلة';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (btn.dataset.busy) return;
      window.Auth.getSession().then(function (s) {
        if (!s) { location.href = 'account/'; return; }
        btn.dataset.busy = '1';
        return window.Auth.client().then(function (c) {
          var q = on
            ? c.from('novel_favourites').delete().eq('user_id', s.user.id).eq('novel_slug', slug)
            : c.from('novel_favourites').insert({ user_id: s.user.id, novel_slug: slug });
          return q.then(function (r) {
            delete btn.dataset.busy;
            if (r.error) { btn.textContent = 'تعذّر الحفظ'; return; }
            on = !on; paint();
          });
        });
      }).catch(function () { delete btn.dataset.busy; });
    });
    window.Auth.getSession().then(function (s) {
      if (!s) { btn.textContent = 'سجّل الدخول للمفضّلة'; return; }
      return window.Auth.client().then(function (c) {
        return c.from('novel_favourites').select('novel_slug').eq('user_id', s.user.id).eq('novel_slug', slug).maybeSingle()
          .then(function (r) { on = !!(r.data); paint(); });
      });
    }).catch(function () {});
  }

  function mountNovelComments(slug) {
    var opts = {
        slug: slug,
        scope: 'novel',
        containerId: 'novelCommentsSection',
        title: 'تعليقات على الرواية',
        placeholder: 'اكتب رأيك في الرواية ككل…'
    };
    if (window.App && window.App.mountComments) { window.App.mountComments(opts); return; }
    if (window.Comments) {
      window.Comments.mount({
        slug: slug,
        scope: 'novel',
        containerId: 'novelCommentsSection',
        title: 'تعليقات على الرواية',
        placeholder: 'اكتب رأيك في الرواية ككل…'
      });
    }
  }

  App.loadLibrary().then(function (lib) {
    App.applySite(lib.site);
    var novel = (lib.novels || []).filter(function (n) { return n.slug === slug; })[0];
    if (!novel) {
      document.getElementById('notFound').hidden = false;
      document.getElementById('novelPage').querySelector('.novel-hero') || null;
      document.title = 'الرواية غير موجودة — ' + (lib.site ? lib.site.title : 'رواياتي');
      return;
    }
    render(lib, novel);
    bindOrderToggle(novel);
    bindVolumes();
    bindChapterFind(novel);
    var sup = document.getElementById('novelSupport');
    if (!sup) {
      sup = document.createElement('div');
      sup.id = 'novelSupport';
      /* الكتلة تعلو قائمة الفصول: بعد البطاقة والنسب وقبل المجلدات */
      var anchor = document.querySelector('.chapters-head');
      var host = document.getElementById('novelPage') || document.querySelector('main');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(sup, anchor);
      else if (host) host.appendChild(sup);
    }
    /* لوحات الداعمين على الصفحة نفسها، في نفس الكتلة قبل الفصول */
    if (!document.getElementById('novelBoards')) {
      var boards = document.createElement('div');
      boards.id = 'novelBoards';
      boards.className = 'novel-boards';
      boards.hidden = true;
      sup.parentNode.insertBefore(boards, sup.nextSibling);
    }
    if (window.Support) window.Support.mount('donations:novel:' + novel.slug, sup);
    window.__novel = novel;
    renderAttribution(novel);
    if (window.SupportFlow && window.SupportFlow.init) window.SupportFlow.init();
    initFavourite(novel.slug);
    mountNovelComments(novel.slug);
  }).catch(function (err) {
    document.getElementById('novelPage').innerHTML =
      '<p class="empty">تعذّر تحميل الرواية: ' + App.esc(err.message) + '</p>';
  });
})();
