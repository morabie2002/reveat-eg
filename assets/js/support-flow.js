/* مسار الدعم للقارئ: زر دعم على صفحة الرواية، اختيار النطاق، روابط الدفع التي كتبها المالك،
   ثم «دفعت؟» لفتح مطالبة. المطالبات والنجوم تخص صاحبها وحده، والمبالغ لا تظهر لأحد هنا. */
(function () {
  'use strict';
  var state = { novel: null, scope: 'novel', chapterId: '', targetUserId: '', session: null, client: null };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  function sectionKey() {
    if (state.scope === 'chapter' && state.chapterId) return 'donations:chapter:' + state.novel.slug + ':' + state.chapterId;
    if (state.scope === 'novel') return 'donations:novel:' + state.novel.slug;
    return 'donations';                     /* المترجم: نستخدم روابط الموقع العامة */
  }

  /* طرق الدفع صارت قائمة واحدة لكل الموقع: نقرأ كل صفوف donations* وندمج روابطها،
     فأي طريقة محفوظة قديمًا في نطاق معيّن تظل ظاهرة في كل النطاقات. */
  function loadLinks(cb) {
    state.client.from('site_sections').select('key,title,body,links,is_published').like('key', 'donations%').then(function (r) {
      if (r.error) return cb(null);
      var rows = r.data || [];
      var own = rows.filter(function (x) { return x.key === sectionKey(); })[0];
      var base = rows.filter(function (x) { return x.key === 'donations'; })[0];
      var pub = [own, base].filter(function (x) { return x && x.is_published; })[0] ||
                rows.filter(function (x) { return x.is_published; })[0];
      var seen = {};
      var links = [];
      rows.forEach(function (row) {
        (row.links || []).forEach(function (l) {
          if (!l || !(l.value || l.url)) return;
          var k = String(l.label || '') + '|' + String(l.value || l.url);
          if (seen[k]) return;
          seen[k] = 1;
          links.push(l);
        });
      });
      if (!links.length) return cb(null);
      cb({ key: 'donations:methods', title: (pub && pub.title) || 'الدعم', body: (pub && pub.body) || '', links: links, is_published: true });
    }).catch(function () { cb(null); });
  }

  /* القائمة تُملأ عند التحميل، لا عند الإرسال: الطريقة يجب أن تُرى قبل الاختيار */
  function paintMethodOptions() {
    var pay = $('sfMethod');
    if (!pay) return;
    var cur = pay.value;
    pay.innerHTML = '<option value="">اختر طريقة الدفع</option>' + (state.methods || []).map(function (l) {
      var v = l.label || l.value || l.url;
      return '<option value="' + esc(v) + '">' + esc(v) + '</option>';
    }).join('');
    if (cur) pay.value = cur;
  }

  function paintLinks(row) {
    var box = $('sfLinks');
    if (!box) return;
    if (!row) {
      state.methods = [];
      paintMethodOptions();
      box.innerHTML = '<p class="hint">لم يضع المالك طرق دفع بعد.</p>';
      return;
    }
    var methods = (row.links || []).filter(function (l) { return l && (l.value || l.url); });
    state.methods = methods;
    paintMethodOptions();
    box.innerHTML = (row.body ? '<p class="hint">' + esc(row.body) + '</p>' : '') +
      (methods.length
        ? '<div class="pay-methods">' + methods.map(function (l, i) {
            var value = l.value || l.url;
            var isUrl = /^https?:\/\//i.test(value);
            return '<div class="pay-method">' +
              '<span class="pay-name">' + esc(l.label || value) + '</span>' +
              '<code class="pay-value" dir="ltr">' + esc(value) + '</code>' +
              '<button class="btn btn-ghost" type="button" data-copy="' + i + '">نسخ</button>' +
              (isUrl ? '<a class="btn btn-ghost" href="' + esc(value) + '" target="_blank" rel="noopener nofollow">فتح</a>' : '') +
              '</div>';
          }).join('') + '</div>'
        : '<p class="hint">لم يضع المالك طرق دفع لهذا النطاق بعد.</p>');
  }

  function chaptersLabel(n) {
    if (window.App && window.App.chapterCountLabel) return window.App.chapterCountLabel(n || 0);
    return (n || 0) + ' فصل';
  }

  /* المتصدرون لهذا النطاق: أسماء وأرقام نجوم فقط، ولا مبالغ */
  function paintBoards() {
    /* اللوحات على الصفحة نفسها فوق الفصول، لا داخل لوحة الدعم */
    var box = $('novelBoards');
    if (!box) return;
    var jobs = [{ scope: 'novel', label: 'داعمو هذه الرواية' }];
    if (state.novel && state.novel.translator_id) jobs.push({ scope: 'translator', label: 'داعمو المترجم' });
    jobs.push({ scope: 'future_chapters', label: 'داعمو الفصول القادمة' });
    box.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    /* القرّاء من دالة مستقلة: عدد الفصول التي قرأها كل قارئ في هذه الرواية */
    var readers = state.client.rpc('novel_readers_leaderboard', { slug: state.novel.slug })
      .then(function (r) { return r.error ? null : (r.data || []); })
      .catch(function () { return null; });
    Promise.all([readers, Promise.all(jobs.map(function (j) {
      var args = { slug: state.novel.slug, scope: j.scope };
      if (j.chapter) args.chapter_id = j.chapter;
      return state.client.rpc('support_leaderboard_novel_scope', args)
        .then(function (r) { return { job: j, rows: (r.error ? null : (r.data || [])) }; })
        .catch(function () { return { job: j, rows: null }; });
    }))]).then(function (all) {
      var readerRows = all[0] || [];
      var out = all[1] || [];
      var html = '';
      /* القرّاء أولًا: القراءة والدعم ظاهران معًا على الصفحة */
      html += '<div class="sup-board"><h3>قرّاء هذه الرواية</h3>';
      if (!readerRows.length) {
        html += '<p class="hint">لا قرّاء بعد.</p>';
      } else {
        html += '<ul class="hist-list">' + readerRows.slice(0, 10).map(function (x, i) {
          var name = esc(x.display_name || 'قارئ');
          var who = x.user_id ? '<a href="user/?u=' + encodeURIComponent(x.user_id) + '">' + name + '</a>' : name;
          return '<li><span class="hist-main">' + (i + 1) + '. ' + who + '</span>' +
            '<span class="hist-meta">' + esc(chaptersLabel(x.chapters_read)) + '</span></li>';
        }).join('') + '</ul>';
      }
      html += '</div>';
      out.forEach(function (o) {
        html += '<div class="sup-board"><h3>' + esc(o.job.label) + '</h3>';
        if (!o.rows || !o.rows.length) {
          html += '<p class="hint">لا داعمين بعد.</p>';
        } else {
          html += '<ul class="hist-list">' + o.rows.slice(0, 10).map(function (x) {
            return '<li><span class="hist-main">' + esc(x.display_name || 'داعم') + '</span>' +
              '<span class="hist-meta">' + esc(x.total_stars) + ' نجمة' + (x.chapters ? ' · ' + esc(x.chapters) + ' فصلًا' : '') + '</span></li>';
          }).join('') + '</ul>';
        }
        html += '</div>';
      });
      box.innerHTML = html;
      var empty = !/hist-list/.test(html);
      box.hidden = empty;                 /* لا عنوان ولا صندوق فارغ إن لم يوجد داعمون */
      var sheetBoards = $('sfBoards');
      if (sheetBoards) { sheetBoards.innerHTML = ''; sheetBoards.hidden = true; }
    });
  }

  function paintClaims() {
    var box = $('sfMine');
    if (!box) return;
    if (!state.session) { box.innerHTML = '<p class="hint">سجّل الدخول لمتابعة مطالباتك.</p>'; return; }
    Promise.all([
      state.client.from('support_claims').select('id,scope,amount_claimed,status,created_at,note').eq('user_id', state.session.user.id).order('created_at', { ascending: false }),
      state.client.from('support_entries').select('stars,created_at').eq('supporter_id', state.session.user.id)
    ]).then(function (out) {
      var claims = (out[0].data || []);
      var entries = (out[1].data || []);
      var stars = entries.reduce(function (a, e) { return a + (e.stars || 0); }, 0);
      var ST = { pending: 'قيد المراجعة', confirmed: 'مؤكدة', rejected: 'مرفوضة' };
      box.innerHTML = '<p class="hint">نجومك: <strong>' + stars + '</strong></p>' +
        (claims.length ? '<ul class="hist-list">' + claims.map(function (c) {
          return '<li><span class="hist-main">' + esc(c.scope === 'novel' ? 'دعم رواية' : c.scope === 'chapter' ? 'دعم فصل' : 'دعم مترجم') + '</span>' +
            '<span class="hist-meta">' + esc(ST[c.status] || c.status) + ' · ' + esc((c.created_at || '').slice(0, 10)) + '</span></li>';
        }).join('') + '</ul>' : '<p class="hint">لا مطالبات بعد.</p>');
    }).catch(function () {});
  }

  function submitClaim() {
    var st = $('sfStatus');
    var amount = parseFloat(($('sfAmount') || {}).value);
    var note = (($('sfNote') || {}).value || '').trim();
    if (!state.session) { st.className = 'status err'; st.textContent = 'سجّل الدخول أولًا لفتح مطالبة.'; return; }
    if (!amount || amount <= 0) { st.className = 'status err'; st.textContent = 'اكتب المبلغ الذي دفعته.'; return; }
    var method = (($('sfMethod') || {}).value || '').trim();
    var ref = (($('sfRef') || {}).value || '').trim();
    var payload = {
      user_id: state.session.user.id, scope: state.scope, amount_claimed: amount,
      note: note || null, payment_method: method || null, transaction_ref: ref || null
    };
    if (state.scope === 'novel') payload.novel_slug = state.novel.slug;
    if (state.scope === 'chapter') { payload.novel_slug = state.novel.slug; payload.chapter_id = state.chapterId; }
    if (state.scope === 'translator') {
      var picked = (($('sfTarget') || {}).value || '').trim() || state.targetUserId || '';
      var typed = (($('sfTargetName') || {}).value || '').trim();
      if (picked) payload.target_user_id = picked;
      if (typed) payload.target_name = typed;
      if (!picked && !typed) { st.className = 'status err'; st.textContent = 'اختر المترجم أو اكتب اسمه.'; return; }
    }
    if (state.scope === 'future_chapters') {
      var chs = parseInt((($('sfChapters') || {}).value) || '0', 10);
      if (!chs || chs < 1) { st.className = 'status err'; st.textContent = 'اكتب عدد الفصول القادمة التي تموّلها.'; return; }
      payload.chapters_requested = chs;
    }
    st.className = 'status'; st.textContent = 'جارٍ الإرسال…';
    state.client.from('support_claims').insert(payload).select('id').then(function (r) {
      if (r.error) { st.className = 'status err'; st.textContent = 'تعذّر الإرسال: ' + r.error.message; return; }
      st.className = 'status ok'; st.textContent = 'وصلت مطالبتك، وسيراجعها المالك.';
      if ($('sfAmount')) $('sfAmount').value = '';
      if ($('sfNote')) $('sfNote').value = '';
      if ($('sfRef')) $('sfRef').value = '';
      if ($('sfMethod')) $('sfMethod').value = '';
      paintClaims();
    });
  }

  function paintScopeFields() {
    var box = $('sfScopeFields');
    if (!box) return;
    var cw = $('sfChaptersWrap');
    if (cw) cw.hidden = state.scope !== 'future_chapters';
    if (state.scope === 'chapter') {
      var chapters = (state.novel.chapters || []);
      box.innerHTML = '<label>الفصل<select id="sfChapter">' + chapters.map(function (c) {
        return '<option value="' + esc(c.id) + '">' + esc(c.id) + (c.title ? ' · ' + esc(c.title) : '') + '</option>';
      }).join('') + '</select></label>';
      var sel = $('sfChapter');
      if (sel) {
        state.chapterId = sel.value;
        sel.addEventListener('change', function () { state.chapterId = sel.value; refresh(); });
      }
    } else if (state.scope === 'future_chapters') {
      box.innerHTML = '<p class="hint">قل لنا كم فصلًا قادمًا تموّله، وسيُسجَّل عدد الفصول مع نجومك.</p>';
    } else if (state.scope === 'translator') {
      /* المترجمون المسجّلون لهذه الرواية من novel_attributions؛ وإن لم يوجد أحد نترك الاسم حرًا */
      box.innerHTML = '<label>المترجم<select id="sfTarget"><option value="">جارٍ التحميل…</option></select></label>' +
        '<label id="sfTargetNameWrap" hidden>اسم المترجم<input type="text" id="sfTargetName" placeholder="اكتب اسم المترجم"></label>' +
        '<p class="hint">الدعم يذهب إلى المترجم الذي تختاره، أو إلى الاسم الذي تكتبه إن لم يكن مسجّلًا.</p>';
      var sel = $('sfTarget');
      state.client.from('novel_attributions').select('user_id,role').eq('novel_slug', state.novel.slug).in('role', ['translator', 'co_translator']).then(function (r) {
        var rows = (r.data || []);
        var ids = rows.map(function (x) { return x.user_id; }).filter(Boolean);
        if (!ids.length) {
          if (sel) sel.innerHTML = '<option value="">لا يوجد مترجم مسجّل</option>';
          var wrap0 = $('sfTargetNameWrap');
          if (wrap0) wrap0.hidden = false;
          state.targetUserId = '';
          return;
        }
        return state.client.from('profiles').select('id,display_name').in('id', ids).then(function (pr) {
          var names = {};
          (pr.data || []).forEach(function (p) { names[p.id] = p.display_name; });
          if (sel) sel.innerHTML = '<option value="">اختر المترجم</option>' + ids.map(function (id) {
            return '<option value="' + esc(id) + '">' + esc(names[id] || id) + '</option>';
          }).join('');
          sel.addEventListener('change', function () {
            state.targetUserId = sel.value;
            var w = $('sfTargetNameWrap');
            if (w) w.hidden = !!sel.value;
          });
        });
      }).catch(function () {
        if (sel) sel.innerHTML = '<option value="">لا يوجد مترجم مسجّل</option>';
        var w2 = $('sfTargetNameWrap');
        if (w2) w2.hidden = false;
      });
    } else {
      box.innerHTML = '';
    }
  }

  function refresh() {
    loadLinks(paintLinks);
    paintScopeFields();
    paintClaims();
    if (state.novel && state.client) paintBoards();
  }

  function open() {
    var sheet = $('supportSheet');
    if (!sheet) return;
    sheet.hidden = false;
    refresh();
  }

  function init() {
    var btn = $('supportBtn');
    if (!btn || !window.Auth || !window.Auth.configured()) return;
    state.novel = window.__novel || null;
    /* novel.js يضع الرواية بعد تحميل المكتبة، فقد يأتي بعدنا: ننتظر قليلًا بدل أن نستسلم */
    if (!state.novel) {
      var tries = 0;
      var timer = setInterval(function () {
        if (window.__novel) { clearInterval(timer); init(); return; }
        if (++tries > 40) clearInterval(timer);
      }, 250);
      return;
    }
    state.targetUserId = state.novel.translator_id || '';
    btn.hidden = false;
    if (btn.dataset.sfBound) return;
    btn.dataset.sfBound = '1';
    btn.addEventListener('click', function (e) { e.preventDefault(); open(); });
    window.Auth.client().then(function (c) {
      state.client = c;
      var sb = $('sfBoards');
      if (sb) { sb.innerHTML = ''; sb.hidden = true; }
      paintBoards();
    });
    window.Auth.getSession().then(function (s) { state.session = s; }).catch(function () {});
    var sheet = $('supportSheet');
    if (!sheet) return;
    sheet.addEventListener('click', function (e) {
      if (e.target.closest('[data-sf-close]')) { sheet.hidden = true; return; }
      var b = e.target.closest('[data-scope]');
      if (!b) return;
      state.scope = b.getAttribute('data-scope');
      sheet.querySelectorAll('[data-scope]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      refresh();
    });
    var pay = $('sfPaid');
    if (pay) pay.addEventListener('click', function () {
      var f = $('sfClaimForm');
      if (f) f.hidden = !f.hidden;
    });
    var copyHost = $('sfLinks');
    if (copyHost) copyHost.addEventListener('click', function (e) {
      var b = e.target.closest('[data-copy]');
      if (!b) return;
      var m = (state.methods || [])[parseInt(b.getAttribute('data-copy'), 10)];
      if (!m) return;
      var val = m.value || m.url;
      var done = function () { b.textContent = 'نُسخ ✓'; setTimeout(function () { b.textContent = 'نسخ'; }, 2000); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).then(done).catch(function () { b.textContent = 'تعذّر النسخ'; });
      } else {
        var t = document.createElement('textarea');
        t.value = val; document.body.appendChild(t); t.select();
        try { document.execCommand('copy'); done(); } catch (err) { b.textContent = 'تعذّر النسخ'; }
        document.body.removeChild(t);
      }
    });
    var send = $('sfSubmit');
    if (send) send.addEventListener('click', submitClaim);
  }

  window.SupportFlow = { init: function () { init(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
