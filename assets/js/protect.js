/* ============================================================
   protect.js — حماية النص المنشور على الصفحات العامة
   ------------------------------------------------------------
   - يعمل على صفحات القرّاء فقط. لوحة الإدارة لا تحمّله إطلاقًا،
     فالنسخ واللصق والتحديد فيها يبقى كما هو.
   - التحديد والنسخ والقائمة اليمنى والسحب: تُمنع على محتوى القراءة،
     وتُترك طبيعية داخل الحقول (تعليق، بحث) حتى لا تتعطّل الكتابة.
   - هذا رفع لتكلفة النسخ لا حماية مطلقة: النص يصل إلى المتصفح
     ليُقرأ، ومن يملك أدوات المتصفح يستطيع الوصول إليه. القاعدة
     نفسها هي ما يحمي ما يجب حمايته فعلًا.
   ============================================================ */
(function () {
  'use strict';

  var doc = document;
  doc.documentElement.setAttribute('data-protect', 'on');

  function isField(el) {
    if (!el || !el.tagName) return false;
    var t = el.tagName.toLowerCase();
    return t === 'input' || t === 'textarea' || t === 'select' || el.isContentEditable === true;
  }

  function fromField(e) {
    var t = e.target;
    while (t && t !== doc.body) {
      if (isField(t)) return true;
      t = t.parentElement;
    }
    return false;
  }

  function stop(e) {
    if (fromField(e)) return;
    e.preventDefault();
    return false;
  }

  ['contextmenu', 'copy', 'cut', 'dragstart', 'selectstart'].forEach(function (name) {
    doc.addEventListener(name, stop, true);
  });

  /* اختصارات لوحة المفاتيح: النسخ والقص والتحديد الكامل والحفظ والطباعة
     ومصدر الصفحة. تُترك داخل الحقول. */
  doc.addEventListener('keydown', function (e) {
    if (fromField(e)) return;
    var k = (e.key || '').toLowerCase();
    var mod = e.ctrlKey || e.metaKey;
    if (mod && (k === 'c' || k === 'x' || k === 'a' || k === 's' || k === 'p' || k === 'u')) {
      e.preventDefault();
      return false;
    }
    if (k === 'f12' || (mod && e.shiftKey && (k === 'i' || k === 'j' || k === 'c'))) {
      e.preventDefault();
      return false;
    }
  }, true);

  /* الطباعة: نطبع نسخة بلا نص الفصل */
  var style = doc.createElement('style');
  style.textContent = '@media print { .reader-body, .chapter-body, .novel-hero p, .comments { display: none !important; } .print-note { display: block !important; } }';
  doc.head.appendChild(style);
})();
