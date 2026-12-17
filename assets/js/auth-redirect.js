/* ============================================================
   auth-redirect.js — توجيه روابط البريد إلى صفحة الحساب
   ------------------------------------------------------------
   روابط Supabase تعود إلى جذر الموقع، فيصل الرمز إلى index.html
   ولا يجد من يفسّره. هذا الملف ينقل الرابط كما هو إلى account.html
   قبل أن يعمل أي شيء آخر، فتُعرض صفحة النتيجة العربية دائمًا.
   ============================================================ */
(function () {
  'use strict';

  var path = location.pathname || '';
  if (/account\.html$/.test(path)) return;

  var raw = (location.search || '') + (location.hash || '');
  if (!raw || raw.length < 2) return;

  var authish = /(^|[#&?])(access_token|refresh_token|error|error_code|error_description|token_hash|code)=/.test(raw)
    || /(^|[#&?])type=(signup|recovery|email_change|magiclink|invite|email)$/.test(raw);
  if (!authish) return;

  // المسار النسبي يجب أن يبقى داخل مجلد الموقع (قد يكون جذر النطاق أو مجلدًا)
  var dir = path.replace(/[^/]*$/, '');
  if (!dir) dir = '/';
  var target = dir + 'account.html' + (location.search || '') + (location.hash || '');
  location.replace(target);
})();
