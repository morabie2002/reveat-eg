/* ============================================================
   site.js — الأساس المشترك لكل الصفحات
   ============================================================ */
(function () {
  'use strict';
  var SITE_ROOT = (function () {
    var sc = document.currentScript;
    if (sc && sc.src) return new URL('../../', sc.src).href;
    return new URL('./', location.href).href;
  })();
  'use strict';

  // كل قراءة للمحتوى تمرّ عبر طبقة البيانات (assets/js/data.js)
  function loadLibrary() {
    return window.Data.getLibrary();
  }

  /* ---------- التواريخ والأرقام ---------- */
  var dateFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    day: 'numeric', month: 'long', year: 'numeric'
  });
  var shortFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    day: 'numeric', month: 'short'
  });

  function formatDate(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00');
    if (isNaN(d)) return '';
    return dateFmt.format(d);
  }
  function formatShortDate(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00');
    if (isNaN(d)) return '';
    return shortFmt.format(d);
  }
  function plural(n, one, two, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return n + ' ' + many;
    return n + ' ' + one;
  }
  function chapterCountLabel(n) {
    if (n === 1) return 'فصل واحد';
    if (n === 2) return 'فصلان';
    if (n >= 3 && n <= 10) return n + ' فصول';
    return n + ' فصلاً';
  }
  function novelCountLabel(n) {
    if (n === 1) return 'رواية واحدة';
    if (n === 2) return 'روايتان';
    if (n >= 3 && n <= 10) return n + ' روايات';
    return n + ' رواية';
  }
  function daysSince(iso) {
    if (!iso) return null;
    var d = new Date(iso + 'T12:00:00');
    if (isNaN(d)) return null;
    return Math.floor((Date.now() - d.getTime()) / 86400000);
  }

  // شارات حقيقية فقط: الحالة من الملف، وحداثة النشر/التحديث من التواريخ
  function novelBadges(novel) {
    var out = [];
    if (novel.status === 'completed') out.push({ label: 'مكتملة', cls: 'badge-status-completed' });
    var pub = daysSince(novel.published);
    if (pub !== null && pub >= 0 && pub <= 30) out.push({ label: 'جديدة', cls: 'badge-new' });
    var upd = daysSince(novel.latest ? novel.latest.date : null);
    if (upd !== null && upd >= 0 && upd <= 7) out.push({ label: 'محدّثة', cls: 'badge-updated' });
    return out;
  }

  function categoryLabels(lib) {
    var map = {};
    (lib.categories || []).forEach(function (c) {
      map[c.key] = c.label;
      (c.children || []).forEach(function (ch) { map[ch.key] = ch.label; });
    });
    return map;
  }

  function statusLabel(status) {
    return status === 'completed' ? 'مكتملة' : 'مستمرة';
  }
  function statusClass(status) {
    return status === 'completed' ? 'badge-status-completed' : 'badge-status-ongoing';
  }

  /* ---------- الروابط ---------- */
  function novelUrl(slug) { return 'novel/?n=' + encodeURIComponent(slug); }
  function chapterUrl(slug, id) {
    return 'reader/?n=' + encodeURIComponent(slug) + '&c=' + encodeURIComponent(id);
  }

  /* ---------- أدوات ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function el(html) {
    var t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  /* ---------- المظهر العام ---------- */
  function currentTheme() {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('site.theme', theme); } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f5f2ec' : '#0d0e11');
    document.dispatchEvent(new CustomEvent('themechange', { detail: theme }));
  }
  function initThemeToggle() {
    var btn = document.getElementById('themeToggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      setTheme(currentTheme() === 'light' ? 'dark' : 'light');
    });
  }

  /* ---------- موضع القراءة ---------- */
  function progressKey(slug) { return 'progress:' + slug; }
  function getProgress(slug) {
    try {
      var raw = localStorage.getItem(progressKey(slug));
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function saveProgress(slug, data) {
    try {
      localStorage.setItem(progressKey(slug), JSON.stringify(data));
    } catch (e) {}
  }

  /* ---------- إعدادات الموقع ---------- */
  /* بصمة نسخة ظاهرة في التذييل: تعرف بها أن الصفحة الحالية هي آخر نشر */
  var BUILD = '2026-12-18';

  function applySite(site) {
    if (!site) return;
    if (site.title) {
      document.querySelectorAll('[data-site-title]').forEach(function (n) { n.textContent = site.title; });
      if (document.body.classList.contains('page-home')) {
        // الصفحة الرئيسية: الاسم ثم الوصف، لا تكرار للاسم
        document.title = site.title + (site.tagline ? ' — ' + site.tagline : '');
      } else if (document.title.indexOf('—') > -1) {
        var parts = document.title.split('—');
        parts[parts.length - 1] = ' ' + site.title;
        document.title = parts.join('—');
      }
    }
    if (site.tagline) {
      document.querySelectorAll('[data-site-tagline]').forEach(function (n) { n.textContent = site.tagline; });
    }
    if (site.footerNote) {
      document.querySelectorAll('[data-site-footer]').forEach(function (n) { n.textContent = site.footerNote; });
    }
    /* بصمة النسخة تُضاف بعد نص التذييل، وإلا محاها */
    document.querySelectorAll('[data-site-footer]').forEach(function (n) {
      var base = n.textContent.replace(/\s*·\s*نسخة\s*[\d\-]+\s*$/, '');
      n.textContent = base + ' · نسخة ' + BUILD;
    });
  }

  /* ---------- تخمين مسبق (prefetch) عند مرور المؤشر أو اللمس ---------- */
  var prefetched = {};

  function prefetch(href) {
    if (!href || prefetched[href] || href.charAt(0) === '#') return;
    if (href.indexOf('http') === 0 && href.indexOf(location.origin) !== 0) return;
    prefetched[href] = true;
    try {
      var link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = href;
      document.head.appendChild(link);

      var u = new URL(href, location.href);
      var n = u.searchParams.get('n');
      var c = u.searchParams.get('c');
      if (n && c) {
        var data = document.createElement('link');
        data.rel = 'prefetch';
        data.as = 'fetch';
        data.crossOrigin = 'anonymous';
        data.href = SITE_ROOT + 'data/chapters/' + encodeURIComponent(n) + '/' + encodeURIComponent(c) + '.json';
        document.head.appendChild(data);
      }
    } catch (e) { /* تجاهل */ }
  }

  function initPrefetch() {
    function onIntent(e) {
      var el = e.target;
      if (!el || !el.closest) return;
      var a = el.closest('a[href]');
      if (a) prefetch(a.getAttribute('href'));
    }
    document.addEventListener('pointerover', onIntent, { passive: true });
    document.addEventListener('touchstart', onIntent, { passive: true });
    document.addEventListener('focusin', onIntent);
  }

  /* ---------- PWA ---------- */
  /* شريط تحديث ظاهر حين تنتظر نسخة جديدة من الموقع.
     بلا هذا الشريط يبقى القارئ على نسخة قديمة حتى يغلق كل التبويبات. */
  function updateBar(worker) {
    var bar = document.getElementById('updateBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'updateBar';
      bar.className = 'update-bar';
      bar.innerHTML = '<span>في نسخة جديدة من الموقع.</span>' +
        '<button class="btn btn-primary" type="button" id="updateNow">اضغط للتحديث</button>';
      document.body.appendChild(bar);
    }
    bar.hidden = false;
    var btn = bar.querySelector('#updateNow');
    if (btn) btn.onclick = function () {
      btn.disabled = true;
      btn.textContent = 'جارٍ التحديث…';
      try { worker.postMessage({ type: 'SKIP_WAITING' }); } catch (e) { location.reload(); }
    };
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    var run = function () {
      /* المسار من ملف السكربت نفسه، فيعمل على جذر النطاق وعلى مجلد المستودع معًا،
         ولا يصبح /account/sw.js بعد الانتقال إلى روابط المجلدات. */
      var swUrl = SITE_ROOT + 'sw.js';
      navigator.serviceWorker.register(swUrl).then(function (reg) {
        if (reg.waiting && navigator.serviceWorker.controller) updateBar(reg.waiting);
        reg.addEventListener('updatefound', function () {
          var nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', function () {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) updateBar(nw);
          });
        });
        /* فحص سريع للتحديث عند كل تحميل، فلا يبقى أحد على نسخة قديمة */
        setTimeout(function () { reg.update().catch(function () {}); }, 1500);
      }).catch(function () { /* الموقع يعمل بدونه */ });
    };
    /* إن كان الحدث load قد وقع قبلنا (سكربت متأخر أو تنقّل داخلي) لا ننتظره أبدًا */
    if (document.readyState === 'complete') run();
    else window.addEventListener('load', run, { once: true });

    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (reloading) return;
      reloading = true;
      location.reload();
    });
  }

  /* لو فشل تحميل comments.js (شبكة متعثرة أو استجابة فاشلة) يبقى القسم
     مخفيًا بلا أي رسالة. نعيد تحميله مرة، ثم نعرض حالة واضحة. */
  function ensureComments() {
    var sec = document.querySelector('.comments[id]');
    if (!sec) return;
    var tries = 0;
    function notice() {
      sec.hidden = false;
      sec.innerHTML = '<h2 class="comments-title">تعليقات</h2>' +
        '<p class="comments-signin">تعذّر تحميل التعليقات. ' +
        '<button class="btn btn-ghost" type="button" id="commentsReload">أعد المحاولة</button></p>';
      var b = document.getElementById('commentsReload');
      if (b) b.addEventListener('click', function () { location.reload(); });
    }
    function attempt() {
      if (window.Comments) return;
      if (tries >= 2) { notice(); return; }
      tries += 1;
      var el = document.createElement('script');
      el.src = 'assets/js/comments.js?retry=' + Date.now();
      el.onload = function () {
        if (window.Comments) { location.reload(); } else { setTimeout(attempt, 300); }
      };
      el.onerror = function () { setTimeout(attempt, 600); };
      document.body.appendChild(el);
    }
    /* لا نطلق طلبًا ثانيًا بينما الأول ما زال في الطريق:
       ننتظر انتهاء مورد comments.js الأصلي أو مهلة كافية. */
    function whenOriginalDone(cb) {
      var start = Date.now();
      (function poll() {
        var done = false;
        try {
          done = performance.getEntriesByType('resource').some(function (e) {
            return e.name.indexOf('comments.js') > -1 && e.responseEnd > 0;
          });
        } catch (e) {}
        if (done || Date.now() - start > 6000) { cb(); return; }
        setTimeout(poll, 300);
      })();
    }
    window.addEventListener('load', function () {
      if (window.Comments) return;
      whenOriginalDone(function () { if (!window.Comments) attempt(); });
    });
  }

  /* تركيب التعليقات قد يُطلب قبل تحميل comments.js (خصوصًا بعد تنقّل
     داخل الموقع، حيث تصل الملفات بترتيب مختلف). ننتظره بدل تجاهل الطلب. */
  var pendingComments = [];
  var commentsTimer = null;
  function mountComments(opts) {
    if (window.Comments && window.Comments.mount) { window.Comments.mount(opts); return; }
    pendingComments.push(opts);
    if (commentsTimer) return;
    var tries = 0;
    commentsTimer = setInterval(function () {
      if (window.Comments && window.Comments.mount) {
        clearInterval(commentsTimer); commentsTimer = null;
        pendingComments.splice(0).forEach(function (o) { window.Comments.mount(o); });
        return;
      }
      if (++tries > 60) { clearInterval(commentsTimer); commentsTimer = null; pendingComments.length = 0; }
    }, 250);
  }

  document.addEventListener('DOMContentLoaded', function () {
    initThemeToggle();
    initPrefetch();
    registerServiceWorker();
    ensureComments();
  });

  window.App = {
    mountComments: mountComments,
    loadLibrary: loadLibrary,
    formatDate: formatDate,
    formatShortDate: formatShortDate,
    chapterCountLabel: chapterCountLabel,
    novelCountLabel: novelCountLabel,
    statusLabel: statusLabel,
    novelBadges: novelBadges,
    categoryLabels: categoryLabels,
    statusClass: statusClass,
    novelUrl: novelUrl,
    chapterUrl: chapterUrl,
    esc: esc,
    el: el,
    getProgress: getProgress,
    saveProgress: saveProgress,
    setTheme: setTheme,
    currentTheme: currentTheme,
    applySite: applySite
  };
})();
