/* الصفحة الشخصية: صورة القارئ، أرقامه، ألقابه، مفضّلته، وأكثر ما قرأه */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  function init() {
    var gate = $('profileGate'), content = $('profileContent');
    if (!window.Auth || !window.Auth.configured()) { if (gate) gate.hidden = false; return; }
    window.Auth.getSession().then(function (session) {
      if (!session) { if (gate) gate.hidden = false; return; }
      if (content) content.hidden = false;
      return window.Auth.client().then(function (c) {
        return Promise.all([
          window.Auth.getProfile(),
          c.from('chapter_reads').select('novel_slug, chapter_id, completed'),
          c.from('profile_grants').select('kind, label').eq('user_id', session.user.id),
          c.from('novel_favourites').select('novel_slug').eq('user_id', session.user.id),
          window.App.loadLibrary()
        ]).then(function (out) { paint(session, out[0], out[1].data || [], out[2].data || [], out[3].error ? null : (out[3].data || []), out[4]); });
      });
    }).catch(function () { if (gate) gate.hidden = false; });
  }

  function paint(session, profile, reads, grants, favs, lib) {
    var p = profile || {};
    var name = p.display_name || (session.user.email || '').split('@')[0] || 'قارئ';
    $('pfName').textContent = name;
    $('pfMeta').textContent = session.user.email + ' · عضو منذ ' + (p.created_at ? App.formatDate(p.created_at) : '—');
    if (p.avatar_url) { var img = $('pfAvatar'); img.src = p.avatar_url; img.hidden = false; $('pfAvatarFallback').hidden = true; }
    else { $('pfAvatarFallback').hidden = false; $('pfAvatarFallback').textContent = name.trim().charAt(0).toUpperCase(); }

    var badges = (grants || []).map(function (g) { return '<span class="pf-badge">' + esc(g.label) + '</span>'; }).join(' ');
    $('pfBadges').innerHTML = badges || '<span class="hint">لا ألقاب ولا شارات بعد.</span>';

    var novels = {};
    (reads || []).forEach(function (r) { novels[r.novel_slug] = novels[r.novel_slug] || { total: 0, done: 0 }; novels[r.novel_slug].total++; if (r.completed) novels[r.novel_slug].done++; });
    var novelCount = Object.keys(novels).length;
    var completed = (reads || []).filter(function (r) { return r.completed; }).length;
    $('pfStats').innerHTML =
      '<div class="pf-stat"><strong>' + (reads || []).length + '</strong><span>فصلًا فتحته</span></div>' +
      '<div class="pf-stat"><strong>' + completed + '</strong><span>فصلًا أكملته</span></div>' +
      '<div class="pf-stat"><strong>' + novelCount + '</strong><span>رواية قرأت منها</span></div>' +
      '<div class="pf-stat"><strong>' + (favs ? favs.length : 0) + '</strong><span>في مفضّلتك</span></div>';

    var bySlug = {};
    ((lib && lib.novels) || []).forEach(function (n) { bySlug[n.slug] = n; });
    var top = Object.keys(novels).sort(function (a, b) { return novels[b].total - novels[a].total; }).slice(0, 5);
    $('pfTopNovels').innerHTML = top.length ? '<ul class="pf-list">' + top.map(function (slug) {
      var n = bySlug[slug] || { title: slug, slug: slug };
      return '<li><a href="' + App.novelUrl(slug) + '">' + esc(n.title) + '</a><span class="hint">' + novels[slug].total + ' فصلًا · ' + novels[slug].done + ' مكتمل</span></li>';
    }).join('') + '</ul>' : '<p class="hint">لم تقرأ شيئًا بعد. <a href="index.html#library">ابدأ من المكتبة</a>.</p>';

    var favBox = $('pfFavourites');
    if (favBox) {
      favBox.innerHTML = (favs && favs.length) ? '<ul class="pf-favs">' + favs.map(function (f) {
        var n = bySlug[f.novel_slug] || { title: f.novel_slug, cover: '' };
        return '<li><a href="' + App.novelUrl(f.novel_slug) + '">' +
          (n.cover ? '<img src="' + esc(n.cover) + '" alt="" width="64" height="96" loading="lazy">' : '') +
          '<span>' + esc(n.title) + '</span></a></li>';
      }).join('') + '</ul>' : '<p class="hint">لا روايات في مفضّلتك بعد. افتح أي رواية واضغط «أضف إلى المفضّلة».</p>';
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
