/* ============================================================
   data.js — طبقة الوصول للبيانات (المكان الوحيد الذي يعرف مصدر المحتوى)
   ------------------------------------------------------------
   اليوم: ملفات JSON ثابتة داخل المستودع.
   غداً: نفس الدوال تُعيد بيانات من قاعدة بيانات عبر واجهة برمجية،
   دون تغيير أي شيء في ملفات الواجهة (home.js / novel.js / reader.js).
   ============================================================ */
(function () {
  'use strict';
  /* جذر الموقع مرة واحدة عند تحميل السكربت: يعمل على جذر النطاق وعلى مجلد المستودع،
     ولا يتأثر بأن الصفحات صارت داخل مجلدات. */
  var SITE_ROOT = (function () {
    var s = document.currentScript;
    if (s && s.src) return new URL('../../', s.src).href;
    return new URL('./', location.href).href;
  })();
  'use strict';

  var config = {
    // عند الانتقال لخادم: غيّر هذين المسارين إلى نقاط النهاية (endpoints)
    libraryUrl: SITE_ROOT + 'data/library.json',
    chapterUrl: function (slug, chapterId) {
      return SITE_ROOT + 'data/chapters/' + encodeURIComponent(slug) + '/' + encodeURIComponent(chapterId) + '.json';
    }
  };

  var libraryPromise = null;

  function getLibrary() {
    if (!libraryPromise) {
      libraryPromise = fetch(config.libraryUrl, { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error('تعذّر تحميل بيانات المكتبة (' + r.status + ')');
        return r.json();
      }).catch(function (err) {
        libraryPromise = null;
        throw err;
      });
    }
    return libraryPromise;
  }

  function getNovel(slug) {
    return getLibrary().then(function (lib) {
      var novel = (lib.novels || []).filter(function (n) { return n.slug === slug; })[0];
      return novel || null;
    });
  }

  function getChapter(slug, chapterId) {
    return fetch(config.chapterUrl(slug, chapterId), { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('تعذّر تحميل الفصل (' + r.status + ')');
      return r.json();
    });
  }

  function listLatest(limit) {
    return getLibrary().then(function (lib) {
      var items = [];
      (lib.novels || []).forEach(function (n) {
        (n.chapters || []).forEach(function (c) { items.push({ novel: n, chapter: c }); });
      });
      items.sort(function (a, b) { return String(b.chapter.date).localeCompare(String(a.chapter.date)); });
      return limit ? items.slice(0, limit) : items;
    });
  }

  // البحث والتصفية محلياً الآن؛ عند وجود خادم يصبحان طلباً واحداً للخادم.
  function search(query, genre) {
    return getLibrary().then(function (lib) {
      var q = String(query || '').trim().toLowerCase();
      return (lib.novels || []).filter(function (n) {
        if (genre && genre !== 'all' && n.genres.indexOf(genre) === -1) return false;
        if (!q) return true;
        return [n.title, n.author, n.excerpt, n.genres.join(' ')].join(' ').toLowerCase().indexOf(q) > -1;
      });
    });
  }

  window.Data = {
    config: config,
    getLibrary: getLibrary,
    getNovel: getNovel,
    getChapter: getChapter,
    listLatest: listLatest,
    search: search
  };
})();
