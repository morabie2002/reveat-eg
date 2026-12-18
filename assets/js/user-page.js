/* ملف عام لأي حساب: الاسم والصورة والألقاب، وأرقام القراءة والمفضّلة إن أتاحتها القاعدة.
   لا يعرض سجل القراءة ولا التعليقات: تلك خاصة بصاحب الحساب. */
(function () {
  'use strict';
  var uid = new URLSearchParams(location.search).get('u');
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  function rpc(name, body) {
    var cfg = window.SUPABASE_CONFIG || {};
    return fetch(String(cfg.url).replace(/\/$/, '') + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey || '', Authorization: 'Bearer ' + (cfg.anonKey || '') },
      body: JSON.stringify(body)
    }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }

  function init() {
    if (!uid) { $('userMissing').hidden = false; return; }
    rpc('comment_authors', { ids: [uid] }).then(function (rows) {
      var a = rows && rows[0];
      if (!a) { $('userMissing').hidden = false; return; }
      $('userContent').hidden = false;
      var name = a.display_name || 'قارئ';
      $('uName').textContent = name;
      document.title = name + ' — روايات EG';
      if (a.avatar_url) { $('uAvatar').src = a.avatar_url; $('uAvatar').hidden = false; $('uAvatarFallback').hidden = true; }
      else { $('uAvatarFallback').hidden = false; $('uAvatarFallback').textContent = name.trim().charAt(0).toUpperCase(); }
      var chips = [];
      if (a.role_label) chips.push('<span class="pf-badge">' + esc(a.role_label) + '</span>');
      if (a.badge) chips.push('<span class="pf-badge">' + esc(a.badge) + '</span>');
      $('uBadges').innerHTML = chips.join(' ');

      /* أعماله: من ملف المكتبة نفسه، بعد أن صار لكل رواية ناشر ومترجم ومساهمون بأرقام حسابات */
      window.App.loadLibrary().then(function (lib) {
        var works = ((lib && lib.novels) || []).filter(function (n) {
          if (n.publisher_id === uid) return { n: n, role: 'ناشر' };
          if (n.translator_id === uid) return { n: n, role: 'مترجم' };
          var c = (n.contributors || []).filter(function (x) { return x && x.user_id === uid; })[0];
          return c ? { n: n, role: c.role === 'publisher' ? 'نشر مشترك' : 'ترجمة مشتركة' } : false;
        }).map(function (n) {
          if (n.publisher_id === uid) return { n: n, role: 'ناشر' };
          if (n.translator_id === uid) return { n: n, role: 'مترجم' };
          var c = (n.contributors || []).filter(function (x) { return x && x.user_id === uid; })[0];
          return { n: n, role: c && c.role === 'publisher' ? 'نشر مشترك' : 'ترجمة مشتركة' };
        });
        if (!works.length) return;
        $('uWorksCard').hidden = false;
        $('uWorks').innerHTML = '<ul class="pf-favs">' + works.map(function (w) {
          return '<li><a href="' + App.novelUrl(w.n.slug) + '">' +
            (w.n.cover ? '<img src="' + esc(w.n.cover) + '" alt="" width="64" height="96" loading="lazy">' : '') +
            '<span>' + esc(w.n.title) + '</span><span class="hint">' + esc(w.role) + '</span></a></li>';
        }).join('') + '</ul>';
      }).catch(function () {});

      /* الأرقام والمفضّلة: تُعرض فقط إن أجابت القاعدة بدالة عامة، وإلا يبقى القسم مخفيًا */
      rpc('public_profile', { target: uid }).then(function (p) {
        if (!p) return;
        var row = Array.isArray(p) ? p[0] : p;
        if (!row) return;
        if (row.chapters_read != null || row.novels_read != null) {
          $('uStatsCard').hidden = false;
          $('uStats').innerHTML =
            '<div class="pf-stat"><strong>' + (row.chapters_read || 0) + '</strong><span>فصلًا قرأ</span></div>' +
            '<div class="pf-stat"><strong>' + (row.chapters_completed || 0) + '</strong><span>فصلًا أكمل</span></div>' +
            '<div class="pf-stat"><strong>' + (row.novels_read || 0) + '</strong><span>رواية قرأ منها</span></div>' +
            '<div class="pf-stat"><strong>' + (row.favourites_count || 0) + '</strong><span>في مفضّلته</span></div>';
        }
        var favs = row.favourite_slugs;
        if (Array.isArray(favs) && favs.length) {
          window.App.loadLibrary().then(function (lib) {
            var by = {};
            ((lib && lib.novels) || []).forEach(function (n) { by[n.slug] = n; });
            $('uFavCard').hidden = false;
            $('uFavs').innerHTML = '<ul class="pf-favs">' + favs.map(function (slug) {
              var n = by[slug] || { title: slug };
              return '<li><a href="' + App.novelUrl(slug) + '">' + (n.cover ? '<img src="' + esc(n.cover) + '" alt="" width="64" height="96" loading="lazy">' : '') + '<span>' + esc(n.title) + '</span></a></li>';
            }).join('') + '</ul>';
          });
        }
      });
    }).catch(function () { $('userMissing').hidden = false; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
