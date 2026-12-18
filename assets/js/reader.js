/* ============================================================
   reader.js — قارئ الفصول: التنقل، حجم الخط، المظهر، حفظ الموضع
   ============================================================ */
(function () {
  'use strict';
  var App = window.App;
  var params = new URLSearchParams(location.search);
  var slug = params.get('n');
  var chapterId = params.get('c');

  var els = {
    novelTitle: document.getElementById('readerNovelTitle'),
    novelLink: document.getElementById('readerNovelLink'),
    select: document.getElementById('chapterSelect'),
    title: document.getElementById('chapterTitle'),
    meta: document.getElementById('chapterMeta'),
    body: document.getElementById('chapterBody'),
    prev: document.getElementById('prevChapter'),
    next: document.getElementById('nextChapter'),
    back: document.getElementById('backToNovel'),
    progressBar: document.getElementById('readProgressBar'),
    settings: document.getElementById('readerSettings'),
    settingsToggle: document.getElementById('settingsToggle'),
    fontValue: document.getElementById('fontValue'),
    fontUp: document.getElementById('fontUp'),
    fontDown: document.getElementById('fontDown'),
    themeSwatches: document.getElementById('readerThemeSwatches'),
    lhSwatches: document.getElementById('lineHeightSwatches'),
    widthSwatches: document.getElementById('widthSwatches')
  };

  var store = {
    get: function (k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  var novel = null;
  var chapterIndex = 0;

  /* ---------- إعدادات القراءة ---------- */
  function applyFontSize(px) {
    px = Math.max(16, Math.min(30, px));
    document.documentElement.style.setProperty('--reader-font-size', px + 'px');
    els.fontValue.textContent = px;
    store.set('reader.fontSize', px);
  }
  function applyReaderTheme(theme) {
    document.documentElement.dataset.readerTheme = theme;
    store.set('reader.theme', theme);
    els.themeSwatches.querySelectorAll('button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.readerTheme === theme));
    });
  }
  function applyLineHeight(lh) {
    document.documentElement.style.setProperty('--reader-line-height', lh);
    store.set('reader.lineHeight', lh);
    els.lhSwatches.querySelectorAll('button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.lineHeight === lh));
    });
  }

  function applyWidth(px) {
    px = Math.max(480, Math.min(900, px));
    document.documentElement.style.setProperty('--reader-max-width', px + 'px');
    store.set('reader.width', px);
    els.widthSwatches.querySelectorAll('button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.width === String(px)));
    });
  }

  function initSettings() {
    var size = parseInt(store.get('reader.fontSize', '20'), 10) || 20;
    applyFontSize(size);
    applyReaderTheme(store.get('reader.theme', 'auto'));
    applyLineHeight(store.get('reader.lineHeight', '2.15'));
    applyWidth(parseInt(store.get('reader.width', '680'), 10) || 680);

    els.fontUp.addEventListener('click', function () {
      applyFontSize((parseInt(els.fontValue.textContent, 10) || 20) + 1);
    });
    els.fontDown.addEventListener('click', function () {
      applyFontSize((parseInt(els.fontValue.textContent, 10) || 20) - 1);
    });
    els.themeSwatches.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-reader-theme]');
      if (b) applyReaderTheme(b.dataset.readerTheme);
    });
    els.lhSwatches.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-line-height]');
      if (b) applyLineHeight(b.dataset.lineHeight);
    });
    els.widthSwatches.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-width]');
      if (b) applyWidth(parseInt(b.dataset.width, 10));
    });
    els.settingsToggle.addEventListener('click', function () {
      els.settings.hidden = !els.settings.hidden;
      els.settingsToggle.setAttribute('aria-expanded', String(!els.settings.hidden));
    });
  }

  /* ---------- شريط التقدم وحفظ الموضع ---------- */
  function scrollPercent() {
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    if (max <= 0) return 1;
    return Math.min(1, Math.max(0, window.scrollY / max));
  }
  var saveTimer;
  function onScroll() {
    els.progressBar.style.width = (scrollPercent() * 100).toFixed(1) + '%';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 400);
  }
  function persist() {
    if (!novel) return;
    var chapter = novel.chapters[chapterIndex];
    if (!chapter) return;
    var pct = scrollPercent();
    App.saveProgress(novel.slug, {
      chapterId: chapter.id,
      percent: pct,
      at: new Date().toISOString()
    });
  }

  /* ---------- تحميل الفصل ---------- */
  function fetchChapter(id) {
    return window.Data.getChapter(slug, id);
  }

  function wordsIn(paragraphs) {
    return paragraphs.join(' ').trim().split(/\s+/).length;
  }

  /* الدعم الخاص بالفصل: يُحمَّل مع كل فصل، ويختفي تمامًا إن لم يكن له صف منشور */
  function mountChapterSupport(chapter) {
    var host = document.getElementById('chapterSupport');
    if (!host) {
      host = document.createElement('div');
      host.id = 'chapterSupport';
      var main = document.querySelector('main');
      if (main) main.appendChild(host);
    }
    if (window.Support) window.Support.mount('donations:chapter:' + slug + ':' + chapter.id, host);
  }

  function renderChapter(chapter) {
    mountChapterSupport(chapter);
    els.title.textContent = chapter.title;
    els.select.value = chapter.id;

    var words = wordsIn(chapter.paragraphs);
    var minutes = Math.max(1, Math.round(words / 180));
    els.meta.textContent = 'الفصل ' + chapter.id + ' من ' + novel.chapterCount + ' · ' +
      App.formatDate(chapter.date) + ' · ' + minutes + ' دقيقة قراءة';

    // العلامة [[img:URL]] داخل نص الفصل تتحول إلى صورة في مكانها
    var IMG = /^\[\[img:(.+)\]\]$/;
    els.body.innerHTML = chapter.paragraphs.map(function (p) {
      var t = String(p || '').trim();
      var m = t.match(IMG);
      if (m) {
        var src = m[1].trim();
        if (!/^https:\/\/[^\s"'<>]+$/i.test(src)) return '';
        return '<figure class="chapter-figure"><img src="' + App.esc(src) + '" alt="" loading="lazy" decoding="async" ' +
          'onerror="this.closest(\'figure\').classList.add(\'is-missing\')"><figcaption class="figure-missing">تعذّر تحميل الصورة</figcaption></figure>';
      }
      return '<p>' + App.esc(p) + '</p>';
    }).join('');

    var prev = novel.chapters[chapterIndex - 1];
    var next = novel.chapters[chapterIndex + 1];

    if (prev) {
      els.prev.href = App.chapterUrl(novel.slug, prev.id);
      els.prev.textContent = 'الفصل السابق';
      els.prev.title = prev.title;
      els.prev.removeAttribute('aria-disabled');
      els.prev.classList.remove('is-disabled');
    } else {
      /* لا href إطلاقًا: عنصر معطّل لا رابط يذهب إلى لا مكان */
      els.prev.removeAttribute('href');
      els.prev.textContent = 'هذا أول فصل';
      els.prev.removeAttribute('title');
      els.prev.setAttribute('aria-disabled', 'true');
      els.prev.classList.add('is-disabled');
    }
    if (next) {
      els.next.href = App.chapterUrl(novel.slug, next.id);
      els.next.textContent = 'الفصل التالي';
      els.next.title = next.title;
      els.next.removeAttribute('aria-disabled');
    } else {
      els.next.href = App.novelUrl(novel.slug);
      els.next.textContent = 'رجوع لصفحة الرواية';
      els.next.removeAttribute('title');
      els.next.removeAttribute('aria-disabled');
    }

    document.title = chapter.title + ' — ' + novel.title;
  }

  function restorePosition() {
    var saved = App.getProgress(novel.slug);
    var chapter = novel.chapters[chapterIndex];
    if (!saved || !chapter || saved.chapterId !== chapter.id) return;
    if (!saved.percent || saved.percent < 0.03) return;
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    if (max <= 0) return;
    window.scrollTo(0, Math.round(max * saved.percent));
  }

  /* ---------- تسجيل القراءة الحقيقية للمستخدم المسجّل ---------- */
  var readState = { slug: null, chapterId: null, completed: false };

  function withSession(fn) {
    if (!window.Auth || !window.Auth.configured()) return;
    window.Auth.getSession().then(function (session) {
      if (!session) return;                 // زائر: التقدّم يبقى محليًا فقط
      window.Auth.client().then(function (c) { fn(session, c); });
    }).catch(function () {});
  }

  function recordOpen(novel, chapter) {
    readState = { slug: novel.slug, chapterId: String(chapter.id), completed: false };
    withSession(function (session, c) {
      c.from('chapter_reads').upsert({
        user_id: session.user.id,
        novel_slug: novel.slug,
        chapter_id: String(chapter.id),
        last_read_at: new Date().toISOString()
      }, { onConflict: 'user_id,novel_slug,chapter_id' }).then(function () {}).catch(function () {});
    });
  }

  function recordComplete(novel, chapter) {
    if (readState.completed) return;
    if (!readState.slug || readState.slug !== novel.slug || readState.chapterId !== String(chapter.id)) return;
    readState.completed = true;
    withSession(function (session, c) {
      c.from('chapter_reads')
        .update({ completed: true, last_read_at: new Date().toISOString() })
        .eq('user_id', session.user.id)
        .eq('novel_slug', novel.slug)
        .eq('chapter_id', String(chapter.id))
        .then(function () {}).catch(function () {});
    });
  }

  function initReadTracking(novel, chapter) {
    var done = false;
    function maybeComplete() {
      if (done) return;
      var doc = document.documentElement;
      if (window.scrollY + window.innerHeight >= doc.scrollHeight - 220) {
        done = true;
        recordComplete(novel, chapter);
      }
    }
    window.addEventListener('scroll', maybeComplete, { passive: true });
    setTimeout(maybeComplete, 1500);
    var next = document.getElementById('nextChapter');
    if (next) next.addEventListener('click', function () { recordComplete(novel, chapter); });
  }

  function loadChapter(id, restore) {
    var idx = novel.chapters.map(function (c) { return c.id; }).indexOf(String(id));
    chapterIndex = idx < 0 ? 0 : idx;
    var chapter = novel.chapters[chapterIndex];
    return fetchChapter(chapter.id).then(function (data) {
      renderChapter(data);
      if (restore) {
        // لا نكتب الموضع قبل استعادته، وإلا صار 0 مكان المحفوظ
        requestAnimationFrame(function () { setTimeout(restorePosition, 60); });
        setTimeout(restorePosition, 380); // بعد تحميل الخطوط والصور
      } else {
        window.scrollTo(0, 0);
        persist();
      }
      els.progressBar.style.width = (scrollPercent() * 100).toFixed(1) + '%';
      if (window.Report) {
        var host = document.querySelector('.reader-meta, .chapter-meta, .reader-body');
        if (host) {
          var btn = document.createElement('div');
          btn.className = 'chapter-report';
          btn.innerHTML = window.Report.button('chapter', novel.slug + '|' + chapter.id, novel.title + ' — ' + chapter.title);
          host.appendChild(btn);
        }
      }
      var cOpts = { slug: novel.slug, scope: 'chapter', chapterId: chapter.id, containerId: 'commentsSection', title: 'تعليقات على هذا الفصل', placeholder: 'اكتب تعليقك على هذا الفصل…' };
      if (window.App && window.App.mountComments) window.App.mountComments(cOpts);
      else if (window.Comments) window.Comments.mount(cOpts);
      recordOpen(novel, chapter);
      initReadTracking(novel, chapter);
    });
  }

  function initNav() {
    els.select.addEventListener('change', function () {
      persist();
      location.href = App.chapterUrl(novel.slug, els.select.value);
    });
    document.addEventListener('keydown', function (e) {
      if (e.target.matches('input, select, textarea')) return;
      // في العربية (RTL) الفصل التالي إلى اليسار
      if (e.key === 'ArrowLeft') {
        if (!els.next.hasAttribute('aria-disabled') && els.next.getAttribute('href') !== '#') location.href = els.next.href;
      } else if (e.key === 'ArrowRight') {
        if (!els.prev.hasAttribute('aria-disabled') && els.prev.getAttribute('href') !== '#') location.href = els.prev.href;
      }
    });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('beforeunload', persist);
  }

  App.loadLibrary().then(function (lib) {
    App.applySite(lib.site);
    novel = (lib.novels || []).filter(function (n) { return n.slug === slug; })[0];
    if (!novel) {
      document.querySelector('.reader-article').innerHTML =
        '<p class="empty">لم نجد هذه الرواية. <a href="index.html">ارجع للمكتبة</a>.</p>';
      return;
    }
    els.novelTitle.textContent = novel.title;
    els.novelLink.textContent = novel.title;
    els.novelLink.href = App.novelUrl(novel.slug);
    els.back.href = App.novelUrl(novel.slug);
    els.select.innerHTML = novel.chapters.map(function (c) {
      return '<option value="' + App.esc(c.id) + '">الفصل ' + App.esc(c.id) + ' — ' + App.esc(c.title) + '</option>';
    }).join('');

    var saved = App.getProgress(novel.slug) || {};
    var target = chapterId || saved.chapterId || (novel.chapters[0] || {}).id;
    var restore = saved.chapterId != null && String(saved.chapterId) === String(target);
    initSettings();
    initNav();
    return loadChapter(target, restore);
  }).catch(function (err) {
    document.getElementById('chapterBody').innerHTML =
      '<p class="empty">تعذّر تحميل الفصل: ' + App.esc(err.message) + '</p>';
  });
})();
