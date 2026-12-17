/* ============================================================
   profanity.js — مرشّح كلمات عربي/إنجليزي
   ------------------------------------------------------------
   - لا يحجب: يقرّر فقط هل يُنشر التعليق فورًا أم يذهب لقائمة المراجعة.
   - التطبيع قبل المطابقة: تشكيل/تطويل/حروف صفرية، توحيد الألف والياء
     والتاء المربوطة، دمج الحروف المكرّرة، حروف إنجليزية صغيرة مع
     بدائل leetspeak.
   - القائمة في content/moderation/words.json (ملف واحد قابل للتعديل).
   ============================================================ */
(function () {
  'use strict';

  var LIST_URL = 'content/moderation/words.json';
  var cache = null;
  var loading = null;

  var LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '|': 'i' };

  function normalize(text) {
    var s = String(text || '');
    // حروف صفرية واتجاهات
    s = s.replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '');
    // تشكيل وتطويل
    s = s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '');
    // توحيد الحروف العربية
    s = s.replace(/[أإآٱ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/[ةۀ]/g, 'ه').replace(/[ؤ]/g, 'و').replace(/[ئ]/g, 'ي');
    // leetspeak إنجليزي
    s = s.replace(/[013457 8@$!|]/g, function (ch) { return LEET[ch] || ch; });
    s = s.toLowerCase();
    // دمج الحروف المكرّرة
    s = s.replace(/(.)\1+/g, '$1');
    // توحيد المسافات
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  function build(words) {
    return words.map(normalize).filter(function (w) { return w.length > 1; })
      .map(function (w) { return new RegExp('(^|[^\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}\\p{N}])', 'u'); });
  }

  function load() {
    if (cache) return Promise.resolve(cache);
    if (loading) return loading;
    loading = fetch(LIST_URL, { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('words ' + r.status); return r.json(); })
      .then(function (data) {
        var words = [].concat(data.arabic || [], data.english || []);
        cache = { words: words, regexes: build(words) };
        return cache;
      })
      .catch(function () {
        cache = { words: [], regexes: [] };   // لو تعذّر التحميل: لا حجب، التعليق يُنشر
        return cache;
      });
    return loading;
  }

  window.Profanity = {
    normalize: normalize,
    load: load,
    // يرجع الكلمة التي طابقت أو null
    check: function (text) {
      var t = normalize(text);
      var hit = null;
      (cache ? cache.regexes : []).forEach(function (re) {
        if (!hit && re.test(t)) hit = re.source;
      });
      return hit;
    },
    ready: function () { return !!cache; }
  };
})();
