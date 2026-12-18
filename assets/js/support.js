/* الدعم بحسب النطاق: الموقع donations، رواية donations:novel:<slug>، فصل donations:chapter:<slug>:<chapter>.
   نطاق بلا صف منشور لا يُعرض إطلاقًا: لا صندوق فارغ ولا عنوان. */
(function () {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function paragraphs(text) {
    return String(text || '').split(/\n{2,}/).map(function (p) {
      return p.trim() ? '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>' : '';
    }).join('');
  }
  function links(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return '<div class="donation-links">' + list.map(function (l) {
      var href = l && l.url ? String(l.url) : '';
      if (!/^https?:\/\//i.test(href)) return '';
      return '<a class="btn btn-ghost" href="' + esc(href) + '" target="_blank" rel="noopener nofollow">' + esc(l.label || href) + '</a>';
    }).join('') + '</div>';
  }

  function mount(scopeKey, container) {
    if (!container || !scopeKey) return;
    container.hidden = true;
    if (!window.Auth || !window.Auth.configured()) return;
    window.Auth.client().then(function (c) {
      return c.from('site_sections').select('key, title, body, links, is_published').eq('key', scopeKey).maybeSingle();
    }).then(function (res) {
      if (res.error) return;
      var row = res.data;
      if (!row || !row.is_published) return;
      if (!String(row.body || '').trim() && !(row.links || []).length) return;
      container.innerHTML =
        '<section class="card support-card"><div class="card-head"><h2>' + esc(row.title || 'الدعم') + '</h2></div>' +
        paragraphs(row.body) + links(row.links) + '</section>';
      container.hidden = false;
    }).catch(function () {});
  }

  window.Support = { mount: mount };
})();
