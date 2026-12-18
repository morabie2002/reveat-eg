/* ============================================================
   donations.js — قسم الدعم (التبرعات) في الصفحة الرئيسية
   ------------------------------------------------------------
   - المحتوى يُخزَّن في جدول site_sections تحت المفتاح donations.
   - القراءة العامة تُرجع الصف المنشور فقط (RLS)، والمالك وحده يكتب.
   - لا توجد أي معالجة دفع: نص وروابط يكتبها المالك، لا أكثر.
   - إن لم يوجد صف منشور أو لم يُهيّأ Supabase، يبقى القسم مخفيًا.
   ============================================================ */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function paragraphs(text) {
    return String(text || '').split(/\n{2,}/).map(function (p) {
      var t = p.trim();
      return t ? '<p>' + esc(t).replace(/\n/g, '<br>') + '</p>' : '';
    }).join('');
  }

  function safeUrl(u) {
    var s = String(u || '').trim();
    if (/^https?:\/\//i.test(s) || /^mailto:/i.test(s)) return s;
    return '';
  }

  function links(list) {
    var rows = (list || []).filter(function (l) { return l && safeUrl(l.url); });
    if (!rows.length) return '';
    return '<ul class="donation-links">' + rows.map(function (l) {
      return '<li><a class="btn btn-ghost" href="' + esc(safeUrl(l.url)) +
        '" target="_blank" rel="noopener noreferrer">' + esc(l.label || l.url) + '</a></li>';
    }).join('') + '</ul>';
  }

  function render(section, row) {
    var box = document.getElementById('donationsBody');
    var title = document.getElementById('donationsTitle');
    var report = document.getElementById('donationsReport');
    if (!box) return;
    if (row && row.title) title.textContent = row.title;
    box.innerHTML = paragraphs(row.body) + links(row.links) +
      (window.Report ? '<div class="donation-foot">' + window.Report.button('donation', row.key || 'donations', row.title || 'الدعم') + '</div>' : '');
    if (report && window.Report) report.innerHTML = window.Report.button('donation', row.key || 'donations', row.title || 'الدعم');
    section.hidden = false;
  }

  function init() {
    var section = document.getElementById('donationsSection');
    if (!section) return;
    if (!window.Auth || !window.Auth.configured()) return;
    window.Auth.client().then(function (c) {
      return c.from('site_sections')
        .select('key, title, body, links, is_published')
        .eq('key', 'donations')
        .maybeSingle();
    }).then(function (res) {
      if (res.error) return;               /* الجدول غير موجود بعد: يبقى القسم مخفيًا */
      var row = res.data;
      if (!row || !row.is_published) return;
      if (!String(row.body || '').trim() && !(row.links || []).length) return;
      render(section, row);
    }).catch(function () { /* يبقى مخفيًا */ });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
