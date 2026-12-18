/* ============================================================
   report.js — زر ونافذة الإبلاغ عن عنصر
   ------------------------------------------------------------
   العنصر: novel | chapter | comment (و donation عند وجود قسم تبرعات)
   بلاغ واحد لكل مستخدم لكل عنصر (قيد unique في القاعدة).
   الزائر يرى الزر ويُطلب منه تسجيل الدخول.
   ============================================================ */
(function () {
  'use strict';

  var REASONS = [
    ['spam', 'سبام أو إعلان'],
    ['abuse', 'إساءة أو لغة بذيئة'],
    ['copyright', 'حقوق نشر'],
    ['broken', 'محتوى ناقص أو خاطئ'],
    ['other', 'سبب آخر']
  ];
  var TYPES = {
    novel: 'رواية', chapter: 'فصل', comment: 'تعليق', donation: 'تبرع'
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function overlay() {
    var el = document.getElementById('reportOverlay');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'reportOverlay';
    el.className = 'report-overlay';
    el.innerHTML =
      '<div class="report-dialog" role="dialog" aria-modal="true" aria-labelledby="reportTitle">' +
        '<h2 id="reportTitle">إبلاغ عن محتوى</h2>' +
        '<p class="report-target" id="reportTarget"></p>' +
        '<label>السبب<select id="reportReason">' +
          REASONS.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + '</option>'; }).join('') +
        '</select></label>' +
        '<label>ملاحظة (اختياري)<textarea id="reportNote" maxlength="300" rows="3"></textarea></label>' +
        '<div class="report-actions">' +
          '<button class="btn btn-primary" id="reportSubmit" type="button">أرسل البلاغ</button>' +
          '<button class="btn btn-ghost" id="reportCancel" type="button">إلغاء</button>' +
          '<span class="status" id="reportStatus"></span>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);
    el.addEventListener('click', function (e) { if (e.target === el) close(); });
    document.getElementById('reportCancel').addEventListener('click', close);
    return el;
  }

  function close() {
    var el = document.getElementById('reportOverlay');
    if (el) el.hidden = true;
  }

  function setStatus(msg, kind) {
    var s = document.getElementById('reportStatus');
    if (!s) return;
    s.textContent = msg || '';
    s.className = 'status' + (kind ? ' ' + kind : '');
  }

  function open(opts) {
    if (!window.Auth || !window.Auth.configured()) return;
    window.Auth.getSession().then(function (session) {
      if (!session) {
        /* رسالة مفهومة على صفحة الدخول بدل تحويل صامت أو نافذة alert */
        try {
          sessionStorage.setItem('auth.notice', 'الإبلاغ يحتاج حسابًا. سجّل الدخول ثم اضغط زر الإبلاغ مرة أخرى.');
        } catch (e) { /* تجاهل */ }
        location.href = 'account.html';
        return;
      }
      var el = overlay();
      el.hidden = false;
      document.getElementById('reportTarget').textContent =
        (TYPES[opts.type] || opts.type) + (opts.label ? ' — ' + opts.label : '');
      setStatus('');
      document.getElementById('reportNote').value = '';
      document.getElementById('reportReason').value = 'spam';
      var btn = document.getElementById('reportSubmit');
      btn.onclick = function () {
        btn.disabled = true;
        setStatus('جارٍ الإرسال…');
        window.Auth.client().then(function (c) {
          return c.from('reports').insert({
            user_id: session.user.id,
            item_type: opts.type,
            item_id: String(opts.id),
            reason: document.getElementById('reportReason').value,
            note: document.getElementById('reportNote').value.trim() || null,
            status: 'open'
          });
        }).then(function (res) {
          if (res.error) throw res.error;
          setStatus('تم إرسال البلاغ، شكرًا لك.', 'ok');
          setTimeout(close, 1200);
        }).catch(function (err) {
          var msg = err && err.message ? err.message : 'خطأ غير معروف';
          if (/duplicate key|unique/i.test(msg)) setStatus('سبق أن أبلغت عن هذا العنصر.', 'err');
          else if (/42903/.test(msg) || /الحد الأقصى/.test(msg)) setStatus('أرسلت بلاغات كثيرة الآن. جرّب بعد قليل.', 'err');
          else setStatus('تعذّر الإرسال: ' + msg, 'err');
        }).then(function () { btn.disabled = false; });
      };
    }).catch(function () {});
  }

  // زر صغير جاهز للاستخدام في أي مكان
  function button(type, id, label, extraClass) {
    return '<button class="report-btn ' + (extraClass || '') + '" type="button" ' +
      'data-report-type="' + esc(type) + '" data-report-id="' + esc(id) + '" ' +
      'data-report-label="' + esc(label || '') + '" title="إبلاغ" aria-label="إبلاغ">⚑</button>';
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-report-type]');
    if (!b) return;
    e.preventDefault();
    open({ type: b.dataset.reportType, id: b.dataset.reportId, label: b.dataset.reportLabel });
  });

  window.Report = { open: open, button: button };
})();
