/* ============================================================
   translate.js — تسليم الفصل من المترجم إلى ناشره
   ------------------------------------------------------------
   صفحة مستقلة عن لوحة الإدارة: مترجم بلا أي صلاحية إدارية
   يصل إلى ترجماته من هنا. القاعدة هي المرجع في كل شيء:
   المترجم يُدرج صفّه وحده ولا يعدّله بعد الإرسال، والناشر يقرأ
   صفوف رواياته ويغيّر الحالة والملاحظة فقط.

   النشر ثلاث خطوات بهذا الترتيب، وأي فشل يوقف ما بعده:
   1) كتابة ملف الفصل في المستودع عبر save-content بنص الطلب نفسه.
   2) تحويل حالة الطلب إلى published (الوقت يختمه مُشغّل القاعدة).
   3) تسجيل الفصل في chapter_catalog، وهو ما يجعله مقروءًا ويطلق تنبيه المفضّلة.
   ============================================================ */
(function () {
  'use strict';
  var state = {
    session: null, client: null, profile: null, canDirect: false,
    translatorOf: [], publisherOf: [], titles: {}, library: null, queue: []
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad3(id) {
    var n = String(id == null ? '' : id).replace(/[^0-9]/g, '');
    while (n.length < 3) n = '0' + n;
    return n;
  }
  function todayISO() {
    var d = new Date();
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function statusLabel(s) {
    return ({ pending: 'بانتظار الناشر', approved: 'مقبول', rejected: 'مرفوض', published: 'منشور' })[s] || s || '';
  }
  function setStatus(el, text, kind) {
    if (!el) return;
    el.hidden = !text;
    el.className = 'status' + (kind ? ' ' + kind : '');
    el.textContent = text || '';
  }
  function chapterFile(slug, chapterId) {
    return 'content/novels/' + slug + '/chapters/' + pad3(chapterId) + '.md';
  }
  /* النص المحفوظ في الطلب هو الملف كما سيُنشر: ترويسة ثم النص */
  function composeChapter(title, prose) {
    var t = String(title || '').replace(/[\r\n]+/g, ' ').trim();
    return '---\ntitle: ' + t + '\ndate: ' + todayISO() + '\n---\n' + String(prose || '').trim() + '\n';
  }
  function proseOf(body) {
    var s = String(body || '');
    var m = s.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
    return m ? s.slice(m[0].length).trim() : s.trim();
  }

  /* ---------- نداء دالة المحتوى (لا توكن GitHub في المتصفح) ---------- */
  function saveContent(payload) {
    var cfg = window.SUPABASE_CONFIG || {};
    var url = String(cfg.url || '').replace(/\/$/, '') + '/functions/v1/save-content';
    return (window.Auth.freshSession ? window.Auth.freshSession() : window.Auth.getSession()).then(function (session) {
      if (!session) throw new Error('سجّل الدخول أولًا.');
      return fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.anonKey || '',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify(payload)
      });
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = {};
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { error: t }; }
        if (!r.ok || j.ok === false) {
          var err = new Error(j.error || ('فشل الطلب (' + r.status + ')'));
          err.code = j.code;
          err.status = r.status;
          throw err;
        }
        return j;
      });
    });
  }

  /* ---------- تنبيه الأجهزة بعد النشر ----------
     الدالة تتحقق من صلاحية المُرسل لهذه الرواية بنفسها، وترسل للمشتركين
     وتختم pushed_at. فشل التنبيه لا يُبطل النشر، لكنه يُقال بصراحة. */
  function notifyPublished(slug, chapterId) {
    var cfg = window.SUPABASE_CONFIG || {};
    var url = String(cfg.url || '').replace(/\/$/, '') + '/functions/v1/send-push';
    /* رقم إشعار الفصل الذي أنشأته القاعدة: الدالة تختم pushed_at عليه فلا يتكرر الإرسال */
    var notifyId = null;
    return state.client.from('notifications')
      .select('id,body')
      .order('created_at', { ascending: false })
      .limit(10)
      .then(function (nr) {
        var needle = 'الفصل ' + chapterId + ' ';
        var hit = ((nr && nr.data) || []).filter(function (n) {
          return String(n.body || '').indexOf(needle) > -1 && String(n.body || '').indexOf(slug) > -1;
        })[0];
        notifyId = hit ? hit.id : null;
        return state.client.from('novel_favourites').select('user_id').eq('novel_slug', slug);
      })
      .then(function (f) {
        if (f.error) throw new Error('تعذّر قراءة متابعي الرواية: ' + f.error.message);
        var ids = (f.data || []).map(function (x) { return x.user_id; }).filter(Boolean);
        if (!ids.length) return { skipped: 'no-recipients' };
        return (window.Auth.freshSession ? window.Auth.freshSession() : window.Auth.getSession()).then(function (session) {
          if (!session) throw new Error('لا جلسة.');
          return fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: cfg.anonKey || '',
              Authorization: 'Bearer ' + session.access_token
            },
            body: JSON.stringify({
              user_ids: ids,
              notification_ids: notifyId ? [notifyId] : undefined,
              novel_slug: slug,
              title: 'فصل جديد',
              body: novelTitle(slug) + ' · الفصل ' + chapterId,
              url: 'reader/?n=' + encodeURIComponent(slug) + '&c=' + encodeURIComponent(chapterId),
              tag: slug + '-' + chapterId
            })
          });
        });
      }).then(function (r) {
        if (r && r.skipped) return { ok: true, status: 200, json: { skipped: r.skipped, sent: 0 } };
      return r.text().then(function (t) {
        var j = {};
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { error: t }; }
        return { ok: r.ok && j.ok !== false, status: r.status, json: j };
      });
    });
  }

  /* ---------- النشر: ملف، ثم حالة، ثم فهرسة ---------- */
  function publish(sub, note) {
    var slug = sub.novel_slug;
    var path = chapterFile(slug, sub.chapter_id);
    var exists = false;
    /* الملف الجديد ليس خطأ: الدالة تُرجع NOT_FOUND، وهذا يعني «اكتب بلا sha» */
    return saveContent({ op: 'get', path: path }).catch(function (e) {
      if (e && e.code === 'NOT_FOUND') return { sha: null };
      throw e;
    }).then(function (j) {
      exists = !!(j && j.sha);
      return saveContent({
        op: 'put',
        path: path,
        text: sub.body,
        message: 'نشر فصل مترجم: ' + slug + ' / ' + sub.chapter_id,
        sha: exists ? j.sha : null
      });
    }).then(function () {
      var patch = { status: 'published' };
      if (note) patch.reviewer_note = note;
      return state.client.from('translation_submissions').update(patch).eq('id', sub.id).select('id');
    }).then(function (r) {
      if (r && r.error) throw new Error('كُتب ملف الفصل، لكن تعذّر تحديث حالة الطلب: ' + r.error.message);
      return state.client.from('chapter_catalog')
        .upsert({ novel_slug: slug, chapter_id: String(sub.chapter_id) }, { onConflict: 'novel_slug,chapter_id' });
    }).then(function (r2) {
      if (r2 && r2.error) throw new Error('نُشر الفصل وسُجّل، لكن تعذّرت فهرسته للإحصاءات: ' + r2.error.message);
      return notifyPublished(slug, sub.chapter_id).then(function (n) {
        return { replaced: exists, notified: n };
      }).catch(function (e) {
        return { replaced: exists, notified: { ok: false, error: (e && e.message) || 'فشل التنبيه' } };
      });
    });
  }

  /* ---------- عرض ---------- */
  function novelTitle(slug) { return state.titles[slug] || slug; }

  function itemHead(sub, extra) {
    return '<div class="tr-item-head">' +
        '<h3>' + esc(novelTitle(sub.novel_slug)) + ' · الفصل ' + esc(sub.chapter_id) +
          (sub.chapter_title ? ' — ' + esc(sub.chapter_title) : '') + '</h3>' +
        '<span class="tr-status ' + esc(sub.status || '') + '">' + esc(statusLabel(sub.status)) + '</span>' +
      '</div>' +
      (extra || '');
  }

  function renderMine(rows) {
    var box = $('trMineList');
    if (!box) return;
    if (!rows.length) { box.innerHTML = '<p class="hint">لا ترجمات مرسلة بعد.</p>'; }
    else {
      box.innerHTML = rows.map(function (s) {
        var meta = 'أُرسل ' + esc((s.submitted_at || '').slice(0, 10)) +
          (s.published_at ? ' · نُشر ' + esc((s.published_at || '').slice(0, 10)) : '') +
          (s.reviewed_at && !s.published_at ? ' · رُوجع ' + esc((s.reviewed_at || '').slice(0, 10)) : '');
        var extra = '<p class="tr-note">' + meta + '</p>' +
          (s.translator_note ? '<p class="tr-note">ملاحظتك: ' + esc(s.translator_note) + '</p>' : '') +
          (s.reviewer_note ? '<p class="tr-note">ملاحظة الناشر: ' + esc(s.reviewer_note) + '</p>' : '');
        if (state.canDirect && s.status !== 'published') {
          extra += '<div class="tr-item-actions"><button class="btn btn-ghost" type="button" data-publish="' + esc(s.id) + '">نشر مباشر</button></div>';
        }
        return '<div class="tr-item">' + itemHead(s, extra) + '</div>';
      }).join('');
      box.querySelectorAll('[data-publish]').forEach(function (b) {
        b.addEventListener('click', function () {
          var sub = rows.filter(function (x) { return String(x.id) === b.getAttribute('data-publish'); })[0];
          if (!sub) return;
          b.disabled = true;
          b.textContent = 'جارٍ النشر…';
          publish(sub, '').then(function () {
            return refreshMine();
          }).catch(function (err) {
            b.disabled = false;
            b.textContent = 'نشر مباشر';
            alert('تعذّر النشر: ' + err.message);
          });
        });
      });
    }
    var c = $('trMineCount');
    if (c) c.textContent = rows.length ? rows.length + ' طلبًا' : '';
  }

  function renderQueue(rows) {
    var box = $('trQueueList');
    if (!box) return;
    state.queue = rows;
    if (!rows.length) { box.innerHTML = '<p class="hint">لا فصول بانتظارك.</p>'; return; }
    box.innerHTML = rows.map(function (s, i) {
      var extra = '<p class="tr-note">المترجم: ' + esc(s.translator_name || 'مترجم') +
        ' · أُرسل ' + esc((s.submitted_at || '').slice(0, 10)) + '</p>' +
        (s.translator_note ? '<p class="tr-note">ملاحظة المترجم: ' + esc(s.translator_note) + '</p>' : '') +
        '<div class="tr-body-preview">' + esc(proseOf(s.body)) + '</div>' +
        '<div class="tr-item-actions">' +
          '<button class="btn btn-primary" type="button" data-approve="' + i + '">نشر</button>' +
          '<button class="btn btn-ghost" type="button" data-reject="' + i + '">رفض</button>' +
          '<span class="count" data-msg="' + i + '"></span>' +
        '</div>';
      return '<div class="tr-item">' + itemHead(s, extra) + '</div>';
    }).join('');
    box.querySelectorAll('[data-approve]').forEach(function (b) {
      b.addEventListener('click', function () { approve(rows[+b.getAttribute('data-approve')], b); });
    });
    box.querySelectorAll('[data-reject]').forEach(function (b) {
      b.addEventListener('click', function () { reject(rows[+b.getAttribute('data-reject')], b); });
    });
  }

  function msgAt(i, text, bad) {
    var el = document.querySelector('[data-msg="' + i + '"]');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'count' + (bad ? ' is-err' : '');
  }

  function approve(sub, btn) {
    if (!sub) return;
    var i = state.queue.indexOf(sub);
    btn.disabled = true;
    btn.textContent = 'جارٍ النشر…';
    msgAt(i, '');
    publish(sub, '').then(function (res) {
      return refreshQueue().then(function () { return refreshMine(); }).then(function () {
        var note = '';
        if (res && res.replaced) note = 'نُشر واستُبدل نص الفصل الموجود.';
        if (res && res.notified && !res.notified.ok) {
          note += ' لكن لم يُرسل تنبيه الأجهزة: ' +
            ((res.notified.json && (res.notified.json.error || res.notified.json.code)) || res.notified.error || 'سبب غير معروف');
        }
        msgAt(i, note);
      });
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = 'نشر';
      msgAt(i, 'تعذّر النشر: ' + err.message, true);
    });
  }

  function reject(sub, btn) {
    if (!sub) return;
    var i = state.queue.indexOf(sub);
    var note = prompt('سبب الرفض (يقرأه المترجم):', '');
    if (note === null) return;
    note = String(note).trim();
    if (!note) { msgAt(i, 'الرفض يحتاج سببًا.', true); return; }
    btn.disabled = true;
    btn.textContent = 'جارٍ الرفض…';
    state.client.from('translation_submissions')
      .update({ status: 'rejected', reviewer_note: note })
      .eq('id', sub.id).select('id')
      .then(function (r) {
        if (r && r.error) throw new Error(r.error.message);
        return refreshQueue().then(function () { return refreshMine(); });
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = 'رفض';
        msgAt(i, 'تعذّر الرفض: ' + err.message, true);
      });
  }

  /* ---------- التحميل ---------- */
  function refreshMine() {
    if (!state.session) return Promise.resolve();
    return state.client.from('translation_submissions')
      .select('id,novel_slug,chapter_id,chapter_title,status,translator_note,reviewer_note,submitted_at,reviewed_at,published_at')
      .eq('translator_id', state.session.user.id)
      .order('submitted_at', { ascending: false })
      .then(function (r) {
        var box = $('trMineList');
        if (r.error) { if (box) box.innerHTML = '<p class="hint">تعذّر التحميل: ' + esc(r.error.message) + '</p>'; return; }
        renderMine(r.data || []);
      });
  }

  function refreshQueue() {
    if (!state.publisherOf.length) return Promise.resolve();
    var slugs = state.publisherOf;
    return state.client.from('translation_submissions')
      .select('id,novel_slug,chapter_id,chapter_title,status,translator_id,translator_note,reviewer_note,body,submitted_at')
      .in('novel_slug', slugs)
      .in('status', ['pending', 'approved'])
      .order('submitted_at', { ascending: true })
      .then(function (r) {
        var box = $('trQueueList');
        if (r.error) { if (box) box.innerHTML = '<p class="hint">تعذّر التحميل: ' + esc(r.error.message) + '</p>'; return; }
        var rows = r.data || [];
        /* أسماء المترجمين من الدالة العامة (profiles ممنوعة بالاختيار الكامل) */
        var ids = rows.map(function (x) { return x.translator_id; }).filter(Boolean);
        if (!ids.length) { renderQueue(rows); return; }
        return fetch(String((window.SUPABASE_CONFIG || {}).url).replace(/\/$/, '') + '/rest/v1/rpc/comment_authors', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: (window.SUPABASE_CONFIG || {}).anonKey || '',
            Authorization: 'Bearer ' + ((window.SUPABASE_CONFIG || {}).anonKey || '')
          },
          body: JSON.stringify({ ids: ids })
        }).then(function (rr) { return rr.ok ? rr.json() : []; }).then(function (people) {
          var by = {};
          (people || []).forEach(function (p) { by[p.user_id] = p; });
          rows.forEach(function (x) {
            x.translator_name = (by[x.translator_id] && by[x.translator_id].display_name) || 'مترجم';
          });
          renderQueue(rows);
        }).catch(function () { renderQueue(rows); });
      });
  }

  /* القائمة تعرض كل الروايات: القاعدة هي من يقرر قبول الطلب،
     فنتركها تجيب بدل أن نحجب الخيارات في الواجهة. روايات المترجم أولًا. */
  function fillNovelSelect() {
    var sel = $('trNovel');
    if (!sel) return;
    var list = state.translatorOf.slice();
    ((state.library && state.library.novels) || []).forEach(function (n) {
      if (list.indexOf(n.slug) === -1) list.push(n.slug);
    });
    sel.innerHTML = list.map(function (s) {
      var mine = state.translatorOf.indexOf(s) > -1;
      return '<option value="' + esc(s) + '">' + esc(novelTitle(s)) + (mine ? '' : ' — لست مسجّلًا كمترجم') + '</option>';
    }).join('');
  }

  function updateCount() {
    var body = ($('trBody') || {}).value || '';
    var title = ($('trChapterTitle') || {}).value || '';
    var c = $('trCount');
    if (!c) return;
    var total = composeChapter(title, body).length;
    c.textContent = total ? total + ' / 40000 حرفًا' : '';
    c.className = 'count' + (total > 40000 ? ' is-err' : '');
  }

  function submit() {
    var st = $('trStatus');
    var slug = ($('trNovel') || {}).value || '';
    var chapterId = String(($('trChapterId') || {}).value || '').replace(/[^0-9]/g, '');
    var title = String(($('trChapterTitle') || {}).value || '').trim();
    var prose = String(($('trBody') || {}).value || '').trim();
    var note = String(($('trNote') || {}).value || '').trim();
    if (!slug) { setStatus(st, 'اختر الرواية.', 'err'); return; }
    if (!chapterId) { setStatus(st, 'اكتب رقم الفصل بالأرقام.', 'err'); return; }
    if (!title) { setStatus(st, 'اكتب عنوان الفصل.', 'err'); return; }
    if (!prose) { setStatus(st, 'اكتب نص الفصل.', 'err'); return; }
    var body = composeChapter(title, prose);
    if (body.length > 40000) { setStatus(st, 'النص أطول من الحد المسموح (40000 حرف).', 'err'); return; }
    var btn = $('trSubmit');
    btn.disabled = true;
    setStatus(st, state.canDirect ? 'جارٍ النشر…' : 'جارٍ الإرسال…');
    state.client.from('translation_submissions').insert({
      novel_slug: slug,
      chapter_id: chapterId,
      chapter_title: title,
      translator_id: state.session.user.id,
      body: body,
      translator_note: note || null,
      status: 'pending'
    }).select('id').then(function (r) {
      if (r.error) throw new Error(r.error.message);
      var row = (r.data || [])[0];
      if (!state.canDirect) {
        setStatus(st, 'وصل الفصل إلى ناشر الرواية. سترى حالته في «ترجماتي».', 'ok');
        return refreshMine();
      }
      /* النشر المباشر: لا خطوة إرسال لمن يملك publish.direct */
      return publish({ id: row.id, novel_slug: slug, chapter_id: chapterId, body: body }, '')
        .then(function () {
          setStatus(st, 'نُشر الفصل مباشرة.', 'ok');
          return refreshMine();
        });
    }).then(function () {
      ['trChapterId', 'trChapterTitle', 'trBody', 'trNote'].forEach(function (id) {
        var el = $(id); if (el) el.value = '';
      });
      updateCount();
      btn.disabled = false;
    }).catch(function (err) {
      btn.disabled = false;
      setStatus(st, 'تعذّر: ' + err.message, 'err');
    });
  }

  function showGate(html) {
    var g = $('trGate');
    if (!g) return;
    g.hidden = false;
    if (html) g.querySelector('.hint').innerHTML = html;
    /* زر الدخول يخصّ الزائر غير المسجّل وحده */
    var signin = g.querySelector('a[href="account/"]');
    if (signin) signin.hidden = !!state.session;
  }

  function start() {
    if (!window.Auth || !window.Auth.configured()) { showGate(); return; }
    window.Auth.getSession().then(function (session) {
      if (!session) { showGate(); return null; }
      state.session = session;
      return Promise.all([
        window.Auth.getProfile().catch(function () { return null; }),
        window.Auth.client()
      ]).then(function (out) {
        state.profile = out[0];
        state.client = out[1];
        var perms = (state.profile && state.profile.permissions) || [];
        state.canDirect = perms.indexOf('publish.direct') > -1;
        return window.App.loadLibrary().then(function (lib) {
          state.library = lib;
          (lib.novels || []).forEach(function (n) { state.titles[n.slug] = n.title; });
          return state.client.from('novel_attributions')
            .select('novel_slug,role')
            .eq('user_id', session.user.id);
        });
      }).then(function (r) {
        var rows = (r && r.data) || [];
        rows.forEach(function (x) {
          if (x.role === 'translator' || x.role === 'co_translator') {
            if (state.translatorOf.indexOf(x.novel_slug) === -1) state.translatorOf.push(x.novel_slug);
          } else if (x.role === 'publisher' || x.role === 'co_publisher') {
            if (state.publisherOf.indexOf(x.novel_slug) === -1) state.publisherOf.push(x.novel_slug);
          }
        });
        /* نموذج الإرسال ظاهر لكل مسجّل دخول: القاعدة ترفض غير المترجم المسجّل على الرواية،
           ونعرض رسالتها كما هي بدل أن نخفي الخيار ونبدو كأننا نمنع. */
        $('trSubmitCard').hidden = false;
        fillNovelSelect();
        (function () {
          var mode = $('trSubmitMode');
          if (mode) mode.textContent = state.canDirect ? 'النشر المباشر' : 'بانتظار مراجعة الناشر';
          var hint = $('trSubmitHint');
          if (!hint) return;
          if (state.canDirect) {
            hint.textContent = 'أنت تملك صلاحية النشر المباشر: ما ترسله هنا يُنشر في الموقع فورًا بلا مراجعة ناشر.';
          } else if (!state.translatorOf.length) {
            hint.textContent = 'تُقبل الطلبات من المترجمين المسجّلين على الرواية. إن لم تكن مسجّلًا عليها سترفض القاعدة الطلب وتظهر لك رسالتها.';
          }
        })();
        (function () {
          var b = $('trSubmit');
          if (b) b.textContent = state.canDirect ? 'نشر مباشر' : 'إرسال للمراجعة';
          var body = $('trBody');
          if (body) body.addEventListener('input', updateCount);
          var t = $('trChapterTitle');
          if (t) t.addEventListener('input', updateCount);
          $('trSubmit').addEventListener('click', submit);
        })();
        if (state.publisherOf.length) $('trQueueCard').hidden = false;
        return Promise.all([refreshMine(), refreshQueue()]);
      });
    }).catch(function (err) {
      showGate('تعذّر تحميل الصفحة: ' + esc(err.message));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
