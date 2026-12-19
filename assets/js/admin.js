/* ============================================================
   admin.js — لوحة تحكم تعمل من المتصفح مع مستودع GitHub
   ------------------------------------------------------------
   تقرأ وتكتب ملفات content/ مباشرة عبر GitHub Contents API.
   لا سيرفر ولا قاعدة بيانات. كل حفظ = commit، وGitHub Actions
   يبني الموقع وينشره بعدها تلقائياً.
   التوكن يُخزَّن في هذا المتصفح فقط (localStorage) ولا يُرسل
   إلى أي جهة غير api.github.com.
   ============================================================ */
(function () {
  'use strict';

  var API = 'https://api.github.com';
  var CFG_KEY = 'gh.cfg';
  var NOVELS_DIR = 'content/novels';

  var state = { novels: [], current: null, chapters: [], chapterFile: null, chapterSha: null };

  /* ---------- أدوات ---------- */
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function b64(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function unb64(s) {
    var bin = atob(String(s).replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function setStatus(el, msg, kind) {
    var n = typeof el === 'string' ? $(el) : el;
    if (!n) return;
    n.textContent = msg || '';
    n.className = 'status' + (kind ? ' ' + kind : '');
  }

  /* ---------- الإعدادات ---------- */
  var TOKEN_KEY = 'gh.token';

  // الإعدادات غير السرية في localStorage، والتوكن في sessionStorage فقط:
  // يموت مع التبويب ولا يبقى على القرص بعد إغلاق المتصفح.
  function cfg() {
    var base = {};
    try { base = JSON.parse(localStorage.getItem(CFG_KEY) || '{}'); } catch (e) { base = {}; }
    // ترحيل: أي توكن قديم محفوظ في localStorage يُنقل للجلسة ثم يُحذف
    if (base.token) {
      try {
        sessionStorage.setItem(TOKEN_KEY, base.token);
        delete base.token;
        localStorage.setItem(CFG_KEY, JSON.stringify(base));
      } catch (e) {}
    }
    var token = '';
    try { token = sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { token = ''; }
    base.token = token || base.token || '';
    return base;
  }

  function saveCfg(c) {
    var copy = Object.assign({}, c);
    var token = (copy.token || '').trim();
    delete copy.token;
    if (!token) token = (c.token || '').trim();
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(CFG_KEY, JSON.stringify(copy));
    } catch (e) { /* وضع خاص/تخزين ممتلئ */ }
  }

  function clearToken() {
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (e) {}
    var c = cfg();
    delete c.token;
    try { localStorage.setItem(CFG_KEY, JSON.stringify({ owner: c.owner, repo: c.repo, branch: c.branch })); } catch (e) {}
  }
  function ready() {
    if (canEditContent) return true;            // وضع الدالة: لا يحتاج إعدادًا في المتصفح
    var c = cfg(); return !!(c.owner && c.repo);
  }
  function canWrite() { return !!(canEditContent || cfg().token); }
  function useFn() { return !cfg().token && canEditContent; }

  /* ---------- GitHub API ---------- */
  function headers() {
    var h = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (cfg().token) h.Authorization = 'Bearer ' + cfg().token;
    return h;
  }
  function gh(path, opts) {
    opts = opts || {};
    return fetch(API + path, {
      method: opts.method || 'GET',
      headers: Object.assign(headers(), opts.headers || {}),
      body: opts.body
    }).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) {
          var msg = t;
          try { msg = JSON.parse(t).message || t; } catch (e) {}
          var e = new Error(r.status + ' — ' + msg);
          e.status = r.status;
          e.path = path;
          throw e;
        }
        return t ? JSON.parse(t) : null;
      });
    });
  }
  function repoPath(p) {
    var c = cfg();
    return '/repos/' + c.owner + '/' + c.repo + '/contents/' + p + '?ref=' + encodeURIComponent(c.branch || 'main');
  }
  /* ---------- النقل عبر Edge Function (لا توكن في المتصفح) ---------- */
  function fnEndpoint() {
    var c = window.SUPABASE_CONFIG || {};
    return c.url ? String(c.url).replace(/\/$/, '') + '/functions/v1/save-content' : '';
  }

  function fnCall(payload) {
    var url = fnEndpoint();
    if (!url) return Promise.reject(new Error('لم يُضبط اتصال Supabase.'));
    return (window.Auth.freshSession ? window.Auth.freshSession() : window.Auth.getSession()).then(function (session) {
      if (!session) throw new Error('سجّل الدخول أولًا.');
      return fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.anonKey) || '',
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
          // جلسة ميتة: اخرج إلى بوابة الدخول برسالة واضحة بدل لوحة فارغة
          if (j.code === 'BAD_SESSION' || j.code === 'NO_SESSION' || r.status === 401) {
            try { sessionStorage.setItem('admin.notice', 'انتهت الجلسة. سجّل الدخول من جديد.'); } catch (e) {}
            if (window.Auth && window.Auth.signOut) window.Auth.signOut().then(function () { location.reload(); });
            else location.reload();
          }
          throw err;
        }
        return j;
      });
    });
  }

  function getFile(p) {
    if (useFn()) {
      return fnCall({ op: 'get', path: p }).then(function (j) {
        return { path: p, sha: j.sha, text: j.text, size: j.size };
      });
    }
    return gh(repoPath(encodeURI(p))).then(function (j) {
      return { path: p, sha: j.sha, text: unb64(j.content), size: j.size };
    });
  }
  function listDir(p) {
    if (useFn()) {
      return fnCall({ op: 'list', path: p }).then(function (j) { return j.items || []; });
    }
    return gh(repoPath(encodeURI(p))).then(function (j) { return Array.isArray(j) ? j : []; });
  }
  function putFile(p, text, message, sha) {
    if (useFn()) {
      return fnCall({ op: 'put', path: p, text: text, message: message, sha: sha || null })
        .then(function (j) { return { content: { sha: j.sha }, commit: j.commit }; });
    }
    var body = { message: message, content: b64(text), branch: cfg().branch || 'main' };
    if (sha) body.sha = sha;
    return gh('/repos/' + cfg().owner + '/' + cfg().repo + '/contents/' + encodeURI(p), {
      method: 'PUT', body: JSON.stringify(body)
    });
  }
  function delFile(p, sha, message) {
    if (useFn()) {
      return fnCall({ op: 'del', path: p, sha: sha, message: message })
        .then(function (j) { return { commit: j.commit }; });
    }
    return gh('/repos/' + cfg().owner + '/' + cfg().repo + '/contents/' + encodeURI(p), {
      method: 'DELETE', body: JSON.stringify({ message: message, sha: sha, branch: cfg().branch || 'main' })
    });
  }

  /* ---------- إعداد اللوحة ---------- */
  function renderMode() {
    var pill = $('modePill');
    if (canEditContent) { pill.textContent = 'قراءة وكتابة عبر الدالة'; pill.className = 'pill-mode'; }
    else if (!ready()) { pill.textContent = 'غير مربوط'; pill.className = 'pill-mode readonly'; }
    else if (!canWrite()) { pill.textContent = 'قراءة فقط (بلا صلاحية)'; pill.className = 'pill-mode readonly'; }
    else { pill.textContent = 'قراءة وكتابة (توكن الطوارئ)'; pill.className = 'pill-mode'; }
    var link = $('actionsLink');
    if (ready()) {
      link.hidden = false;
      link.href = 'https://github.com/' + cfg().owner + '/' + cfg().repo + '/actions';
    } else { link.hidden = true; }
    ['saveNovelBtn', 'saveChapterBtn', 'newNovelBtn', 'newChapterBtn', 'deleteNovelBtn', 'deleteChapterBtn'].forEach(function (id) {
      var b = $(id); if (!b) return;
      b.disabled = !canWrite();
      b.title = canWrite() ? '' : 'أضف توكن GitHub للكتابة';
      b.style.opacity = canWrite() ? '' : '0.5';
    });
  }

  function loadConfigForm() {
    var c = cfg();
    $('cfgOwner').value = c.owner || '';
    $('cfgRepo').value = c.repo || '';
    $('cfgBranch').value = c.branch || 'main';
    if ($('cfgToken')) {
      $('cfgToken').value = '';
      if (c.token) $('cfgToken').placeholder = 'التوكن محفوظ لهذه الجلسة — اتركه فارغًا للإبقاء عليه';
    }
    renderMode();
  }

  function diagnoseRepo(owner, repo) {
    var label = owner + '/' + repo;
    return gh('/repos/' + owner + '/' + repo).then(function (j) {
      var perms = j.permissions || {};
      if (perms.push) return j.full_name + ' · المستودع موجود ولديك صلاحية كتابة.';
      return label + ' · المستودع موجود، لكن التوكن بصلاحية قراءة فقط — يحتاج صلاحية Contents: Read and write.';
    }).catch(function (err) {
      var status = err.status || Number(String(err.message).split(' ')[0]);
      if (status !== 404 && status !== 403) {
        return 'فشل الاتصال بـ' + label + ': ' + err.message;
      }
      return fetch(API + '/repos/' + owner + '/' + repo, { headers: { Accept: 'application/vnd.github+json' } })
        .then(function (r) { return r.ok; })
        .catch(function () { return false; })
        .then(function (existsPublicly) {
          return gh('/user').catch(function () { return null; }).then(function (me) {
            var who = me && me.login ? ' (' + me.login + ')' : '';
            if (existsPublicly) {
              return 'المستودع ' + label + ' موجود، لكن التوكن الحالي' + who +
                ' لا يصل إليه. تأكد أن التوكن يملك الوصول لهذا المستودع وصلاحية Contents: Read and write.';
            }
            return 'لا يوجد مستودع بالاسم ' + label + who + ' — راجع التهجئة حرفًا بحرف. ' +
              'المستودع المستخدم فعليًا للنشر: morabie2002/reveat-eg';
          });
        });
    });
  }

  function testConnection() {
    var c = cfg();
    if (!c.owner || !c.repo) return Promise.reject(new Error('اكتب اسم صاحب المستودع واسم المستودع'));
    return diagnoseRepo(c.owner, c.repo);
  }

  /* ---------- الروايات ---------- */
  // سبب واضح بدل قائمة فارغة صامتة
  function novelsReason(err) {
    if (!authState.session) return 'سجّل الدخول لعرض الروايات.';
    if (!canWrite()) return 'لا تملك صلاحية تعديل المحتوى. المالك وحده يمنحها من تبويب الألقاب والشارات.';
    if (err) return 'تعذّر التحميل: ' + (err.message || String(err));
    return 'لا توجد روايات بعد.';
  }

  function loadNovels() {
    setStatus('novelsStatus', 'جارٍ التحميل…');
    if (!authState.session) {
      state.novels = [];
      renderNovels();
      setStatus('novelsStatus', novelsReason(null), 'err');
      return Promise.resolve([]);
    }
    return listDir(NOVELS_DIR).then(function (items) {
      var dirs = items.filter(function (i) { return i.type === 'dir'; });
      return Promise.all(dirs.map(function (d) {
        return getFile(NOVELS_DIR + '/' + d.name + '/novel.json')
          .then(function (f) { return { slug: d.name, meta: JSON.parse(f.text), sha: f.sha }; })
          .catch(function () { return null; });
      }));
    }).then(function (list) {
      state.novels = list.filter(Boolean);
      renderNovels();
      setStatus('novelsStatus', state.novels.length ? '' : novelsReason(null), state.novels.length ? '' : 'err');
    }).catch(function (err) {
      state.novels = [];
      renderNovels();
      setStatus('novelsStatus', novelsReason(err), 'err');
    });
  }


  /* ---------- التصنيفات (بيانات، لا نص حر) ---------- */
  var CATS_PATH = 'content/categories.json';
  var catsState = { list: [], sha: null };

  function catSlug(label) {
    return slugify(label).slice(0, 24) || ('cat-' + Math.random().toString(36).slice(2, 6));
  }

  function loadCategories() {
    var box = $('categoriesList');
    if (!box) return Promise.resolve();
    if (!authState.session) { box.innerHTML = ''; setStatus('categoriesStatus', 'سجّل الدخول أولًا.', 'err'); return Promise.resolve(); }
    setStatus('categoriesStatus', 'جارٍ التحميل…');
    return getFile(CATS_PATH).then(function (f) {
      catsState.sha = f.sha;
      var arr = [];
      try { arr = JSON.parse(f.text); } catch (e) { arr = []; }
      catsState.list = Array.isArray(arr) ? arr : [];
      var card = $('categoriesCard');
      if (card) card.hidden = false;
      renderCategories();
      setStatus('categoriesStatus', '');
    }).catch(function (err) {
      setStatus('categoriesStatus', 'تعذّر التحميل: ' + err.message, 'err');
    });
  }

  function renderCategories() {
    var box = $('categoriesList');
    if (!box) return;
    if (!catsState.list.length) { box.innerHTML = '<li><div class="grow"><div class="t">لا تصنيفات بعد</div></div></li>'; return; }
    box.innerHTML = catsState.list.map(function (c, i) {
      var kids = (c.children || []).map(function (k) { return k.label; }).join('، ');
      return '<li><div class="grow"><div class="t">' + esc(c.label) + '</div>' +
        '<div class="s">' + esc(c.key) + (kids ? ' · ' + esc(kids) : '') + '</div></div>' +
        '<button class="btn btn-ghost" data-rename="' + i + '" type="button">إعادة تسمية</button></li>';
    }).join('');
    box.querySelectorAll('[data-rename]').forEach(function (b) {
      b.addEventListener('click', function () { renameCategory(parseInt(b.dataset.rename, 10)); });
    });
  }

  function saveCategories(message) {
    return putFile(CATS_PATH, JSON.stringify(catsState.list, null, 2) + '\n', message, catsState.sha)
      .then(function (res) {
        catsState.sha = (res && res.content && res.content.sha) || catsState.sha;
        renderCategories();
        setStatus('categoriesStatus', 'تم الحفظ. النشر التلقائي يبدأ الآن.', 'ok');
      })
      .catch(function (err) { setStatus('categoriesStatus', 'فشل الحفظ: ' + err.message, 'err'); });
  }

  function addCategory() {
    var label = ($('newCategoryLabel').value || '').trim();
    if (!label) { setStatus('categoriesStatus', 'اكتب اسم التصنيف.', 'err'); return; }
    var exists = catsState.list.some(function (c) { return c.label === label; });
    if (exists) { setStatus('categoriesStatus', 'هذا التصنيف موجود بالفعل.', 'err'); return; }
    var key = catSlug(label);
    if (catsState.list.some(function (c) { return c.key === key; })) key = key + '-' + (catsState.list.length + 1);
    catsState.list.push({ key: key, label: label, children: [] });
    $('newCategoryLabel').value = '';
    saveCategories('تصنيف جديد: ' + label);
  }

  function renameCategory(i) {
    var c = catsState.list[i];
    if (!c) return;
    var label = prompt('الاسم الجديد للتصنيف', c.label);
    if (!label || !label.trim() || label.trim() === c.label) return;
    c.label = label.trim();
    saveCategories('إعادة تسمية تصنيف: ' + c.label);
  }

  function renderNovels() {
    var ul = $('novelsList');
    $('novelsCard').hidden = false;
    ul.innerHTML = state.novels.map(function (n) {
      var m = n.meta;
      return '<li>' +
        '<img src="' + esc(m.cover || '') + '" alt="">' +
        '<div class="grow"><div class="t">' + esc(m.title || n.slug) + '</div>' +
        '<div class="s">' + esc(n.slug) + ' · ' + (m.status === 'completed' ? 'مكتملة' : 'مستمرة') +
        ' · ' + esc((m.genres || []).join('، ')) + '</div></div>' +
        '<button class="btn btn-ghost" data-edit="' + esc(n.slug) + '" type="button">تعديل</button>' +
        '<button class="btn btn-ghost" data-chapters="' + esc(n.slug) + '" type="button">الفصول</button>' +
      '</li>';
    }).join('');
    ul.querySelectorAll('[data-edit]').forEach(function (b) {
      b.addEventListener('click', function () { openNovel(b.dataset.edit); });
    });
    ul.querySelectorAll('[data-chapters]').forEach(function (b) {
      b.addEventListener('click', function () { openChapters(b.dataset.chapters); });
    });
  }


  /* منتقي التصنيفات: من القائمة المعرّفة فقط، فلا تكرار ولا أخطاء إملائية */
  function genreOptions() {
    var out = [];
    (catsState.list || []).forEach(function (c) {
      out.push({ label: c.label, parent: true });
      (c.children || []).forEach(function (k) { out.push({ label: k.label, parent: false }); });
    });
    return out;
  }


  function renderGenrePickerInto(box, selected) {
    if (!box) return;
    var opts = genreOptions();
    var chosen = selected || [];
    chosen.forEach(function (g) {
      if (!opts.some(function (o) { return o.label === g; })) opts.push({ label: g, parent: false, legacy: true });
    });
    if (!opts.length) { box.innerHTML = '<p class="hint">لا تصنيفات معرّفة بعد.</p>'; return; }
    box.innerHTML = opts.map(function (o) {
      var on = chosen.indexOf(o.label) > -1;
      return '<label class="genre-item"><input type="checkbox" value="' + esc(o.label) + '"' + (on ? ' checked' : '') + '> ' + esc(o.label) + '</label>';
    }).join('');
  }

  function pickedGenresIn(root) {
    if (!root) return [];
    return Array.prototype.slice.call(root.querySelectorAll('.genre-picker input[type=checkbox]'))
      .filter(function (i) { return i.checked; })
      .map(function (i) { return i.value; });
  }

  function renderGenrePicker(selected) {
    var box = $('nGenresPicker');
    if (!box) return;
    var opts = genreOptions();
    var chosen = selected || [];
    // أي تصنيف قديم غير موجود في القائمة يظهر محددًا حتى لا يضيع بصمت
    chosen.forEach(function (g) {
      if (!opts.some(function (o) { return o.label === g; })) opts.push({ label: g, parent: false, legacy: true });
    });
    if (!opts.length) {
      box.innerHTML = '<p class="hint">لا تصنيفات معرّفة بعد. أضفها من بطاقة «التصنيفات».</p>';
      return;
    }
    box.innerHTML = opts.map(function (o) {
      var id = 'g_' + o.label.replace(/\s+/g, '_');
      var on = chosen.indexOf(o.label) > -1;
      return '<label class="genre-item"><input type="checkbox" value="' + esc(o.label) + '"' + (on ? ' checked' : '') + '> ' + esc(o.label) + '</label>';
    }).join('');
  }

  function pickedGenres() {
    var box = $('nGenresPicker');
    if (!box) return [];
    return Array.prototype.slice.call(box.querySelectorAll('input[type=checkbox]'))
      .filter(function (i) { return i.checked; })
      .map(function (i) { return i.value; });
  }

  /* قائمة الحسابات للنسبة: تُقرأ من profiles لأن الموظف يملك قراءتها */
  var accountCache = null;
  function loadAccounts() {
    if (accountCache) return Promise.resolve(accountCache);
    if (!window.Auth || !window.Auth.client) return Promise.resolve([]);
    return window.Auth.client().then(function (c) {
      return c.from('profiles').select('id, display_name, role').order('display_name');
    }).then(function (r) {
      accountCache = (r.error ? [] : (r.data || []));
      return accountCache;
    }).catch(function () { return []; });
  }

  function fillAccountPicker(sel, currentId) {
    if (!sel) return;
    loadAccounts().then(function (rows) {
      sel.innerHTML = '<option value="">بلا نسبة</option>' + rows.map(function (a) {
        return '<option value="' + esc(a.id) + '"' + (a.id === currentId ? ' selected' : '') + '>' +
          esc(a.display_name || a.id) + ' · ' + esc(a.role || '') + '</option>';
      }).join('');
    });
  }

  function openNovel(slug) {
    var n = state.novels.filter(function (x) { return x.slug === slug; })[0];
    if (!n) return;
    state.current = n;
    var m = n.meta;
    $('novelEditorTitle').textContent = 'تعديل: ' + (m.title || slug);
    $('nTitle').value = m.title || '';
    $('nAuthor').value = m.author || '';
    $('nStatus').value = m.status === 'completed' ? 'completed' : 'ongoing';
    $('nPublished').value = m.published || '';
    renderGenrePicker(m.genres || []);
    var slugLine = $('nSlugLine');
    if (slugLine) {
      slugLine.textContent = 'معرّف الرواية في الرابط: ' + n.slug + ' (ثابت بعد الإنشاء)';
    }

    fillAccountPicker($('nPublisher'), m.publisher_id);
    fillAccountPicker($('nTranslator'), m.translator_id);
    $('nExcerpt').value = m.excerpt || '';
    $('nDescription').value = m.description || '';
    state.coverUrl = m.cover || '';
    var pv = $('coverPreview');
    if (pv) {
      if (m.cover) { pv.src = m.cover; pv.hidden = false; } else { pv.hidden = true; pv.removeAttribute('src'); }
    }
    setStatus('coverStatus', '');
    $('novelEditor').hidden = false;
    setStatus('novelStatus', '');
    $('novelEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* النسبة في القاعدة: نستبدل صفوف هذه الرواية بما يقوله سجلّها الآن،
     لأن إشعارات التعليقات تُقرأ من novel_attributions لا من ملفات المحتوى. */
  function syncAttribution(slug, meta) {
    if (!window.Auth || !window.Auth.client) return;
    var rows = [];
    if (meta.publisher_id) rows.push({ novel_slug: slug, user_id: meta.publisher_id, role: 'publisher' });
    if (meta.translator_id) rows.push({ novel_slug: slug, user_id: meta.translator_id, role: 'translator' });
    (meta.contributors || []).forEach(function (c) {
      if (!c || !c.user_id) return;
      rows.push({ novel_slug: slug, user_id: c.user_id, role: c.role === 'publisher' ? 'co_publisher' : 'co_translator' });
    });
    window.Auth.client().then(function (c) {
      return c.from('novel_attributions').delete().eq('novel_slug', slug).then(function (d) {
        if (d.error) throw d.error;
        if (!rows.length) return null;
        return c.from('novel_attributions').insert(rows);
      });
    }).then(function (r) {
      if (r && r.error) setStatus('novelStatus', 'حُفظت الرواية، لكن نسبة الحسابات لم تُكتب: ' + r.error.message, 'err');
    }).catch(function (err) {
      setStatus('novelStatus', 'حُفظت الرواية، لكن نسبة الحسابات لم تُكتب: ' + err.message, 'err');
    });
  }

  function saveNovel() {
    var n = state.current;
    if (!n) return;
    var meta = Object.assign({}, n.meta || {}, {
      title: $('nTitle').value.trim(),
      author: $('nAuthor').value.trim(),
      cover: (state.coverUrl !== undefined ? state.coverUrl : (n.meta && n.meta.cover) || ''),
      status: $('nStatus').value,
      genres: pickedGenres(),
      excerpt: $('nExcerpt').value.trim(),
      description: $('nDescription').value.trim(),
      published: $('nPublished').value.trim(),
      publisher_id: ($('nPublisher') && $('nPublisher').value) || null,
      translator_id: ($('nTranslator') && $('nTranslator').value) || null
    });
    if (!meta.title) { setStatus('novelStatus', 'العنوان مطلوب قبل الحفظ.', 'err'); return; }
    if (meta.genres.length > 6) { setStatus('novelStatus', 'التصنيفات كثيرة: 6 كحد أقصى.', 'err'); return; }
    if (meta.published && !/^\d{4}-\d{2}-\d{2}$/.test(meta.published)) {
      setStatus('novelStatus', 'تاريخ النشر يجب أن يكون بالشكل 2026-12-17.', 'err'); return;
    }
    setStatus('novelStatus', 'جارٍ الحفظ…');
    putFile(NOVELS_DIR + '/' + n.slug + '/novel.json', JSON.stringify(meta, null, 2) + '\n',
      'تحديث بيانات الرواية: ' + n.slug, n.sha)
      .then(function (res) {
        n.meta = meta; n.sha = res.content.sha;
        syncAttribution(n.slug, meta);
        renderNovels();
        setStatus('novelStatus', 'تم الحفظ في GitHub. النشر التلقائي يبدأ الآن.', 'ok');
      })
      .catch(function (err) { setStatus('novelStatus', 'فشل الحفظ: ' + err.message, 'err'); });
  }


  /* ---------- توليد معرّفات آمنة ----------
     العربية لا تُنقل إلى لاتيني بشكل موثوق، فنستخدم خريطة نقل بسيطة،
     وإن لم ينتج شيء صالح نستخدم معرّفًا قصيرًا مقروءًا. لا تصادم صامت:
     نتحقق من القائمة الحالية ونضيف لاحقة رقمية عند اللزوم. */
  var AR2LAT = {
    'ا':'a','أ':'a','إ':'a','آ':'a','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh',
    'د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z',
    'ع':'a','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w',
    'ي':'y','ى':'y','ة':'h','ء':'','ؤ':'w','ئ':'y','ـ':''
  };

  function slugify(title) {
    var t = String(title || '');
    var out = '';
    for (var i = 0; i < t.length; i++) {
      var ch = t[i];
      if (AR2LAT[ch] !== undefined) out += AR2LAT[ch];
      else out += ch;
    }
    out = out.toLowerCase()
      .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/g, '');
    if (!out || !/^[a-z0-9][a-z0-9-]*$/.test(out)) {
      out = 'novel-' + Math.random().toString(36).slice(2, 7);
    }
    return out;
  }

  function uniqueSlug(base, taken) {
    var slug = base;
    var n = 2;
    while (taken.indexOf(slug) > -1) {
      slug = base + '-' + n;
      n++;
    }
    return slug;
  }

  function takenSlugs() {
    return (state.novels || []).map(function (n) { return n.slug; });
  }


  /* ---------- نافذة موحّدة للنماذج (بدل prompt) ---------- */
  var modalState = { onSubmit: null, busy: false };

  function modalEl() { return $('adminModal'); }

  function openModal(opts) {
    var dlg = modalEl();
    if (!dlg) return;
    $('adminModalTitle').textContent = opts.title || '';
    $('adminModalBody').innerHTML = opts.body || '';
    $('adminModalSubmit').textContent = opts.submit || 'حفظ';
    setStatus('adminModalStatus', '');
    modalState.onSubmit = opts.onSubmit || null;
    modalState.busy = false;
    modalState.coverFile = null;
    if (opts.afterRender) opts.afterRender($('adminModalBody'));
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    var first = $('adminModalBody').querySelector('input, select, textarea');
    if (first) first.focus();
  }

  function closeModal() {
    var dlg = modalEl();
    if (!dlg) return;
    if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
    modalState.onSubmit = null;
  }

  function modalField(id, label, opts) {
    opts = opts || {};
    var help = opts.help ? '<p class="hint">' + esc(opts.help) + '</p>' : '';
    if (opts.type === 'textarea') {
      return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' +
        '<textarea id="' + id + '" rows="' + (opts.rows || 5) + '" placeholder="' + esc(opts.placeholder || '') + '">' +
        esc(opts.value || '') + '</textarea>' + help + '</div>';
    }
    if (opts.type === 'select') {
      return '<div class="field"><label for="' + id + '">' + esc(label) + '</label><select id="' + id + '">' +
        (opts.options || []).map(function (o) {
          return '<option value="' + esc(o.value) + '"' + (o.value === opts.value ? ' selected' : '') + '>' +
            esc(o.label) + '</option>';
        }).join('') + '</select>' + help + '</div>';
    }
    return '<div class="field"><label for="' + id + '">' + esc(label) + '</label>' +
      '<input id="' + id + '" type="' + (opts.type || 'text') + '" value="' + esc(opts.value || '') + '" ' +
      (opts.readonly ? 'readonly ' : '') + (opts.dir ? 'dir="' + opts.dir + '" ' : '') +
      'placeholder="' + esc(opts.placeholder || '') + '">' + help + '</div>';
  }

  /* ---------- رفع الصور إلى Supabase Storage ----------
     الموظفون فقط (سياسات المخزن تفرض ذلك). لا مسارات GitHub هنا. */
  var IMG_MAX = 2 * 1024 * 1024;
  var IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

  function imageError(file) {
    if (!file) return 'اختر ملف صورة.';
    if (IMG_TYPES.indexOf(file.type) < 0) return 'النوع غير مدعوم. المسموح: PNG أو JPEG أو WebP.';
    if (file.size > IMG_MAX) return 'الحجم أكبر من 2 ميجابايت (' + Math.round(file.size / 1024) + ' كيلوبايت).';
    return '';
  }

  function uploadImage(bucket, path, file) {
    return window.Auth.freshSession().then(function (session) {
      if (!session) throw new Error('سجّل الدخول أولًا.');
      return window.Auth.client().then(function (c) {
        return c.storage.from(bucket).upload(path, file, { contentType: file.type });
      });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return window.Auth.client().then(function (c) {
        return c.storage.from(bucket).getPublicUrl(path).data.publicUrl;
      });
    });
  }

  /* حذف كائن قديم من المخزن إن كان من نفس المخزن.
     إن تعذّر الحذف لا نفشل الحفظ: يُسجَّل الكائن المتبقي ويُكمَل العمل. */
  var leftoverObjects = [];

  function logLeftover(bucket, path, message) {
    leftoverObjects.push({ bucket: bucket, path: path, error: message });
    if (window.console && console.warn) {
      console.warn('[storage] لم يُحذف الكائن القديم', bucket, path, message);
    }
  }

  /* حذف الكائن القديم.
     الحذف المباشر من المتصفح ممنوع (لا سياسة قراءة على الكائنات)، فالمسار
     المعتمد هو عملية rm-object في الدالة بمفتاح الخدمة.
     "الكائن غير موجود" يعني أنه محذوف فعلًا، وليس فشلًا.
     ملاحظة: فحص الوجود عبر التنزيل غير موثوق لأن شبكة التخزين تخدم نسخة
     مخزّنة مؤقتًا بعد الحذف، لذلك لا نبني القرار عليه. */
  function looksMissing(message) {
    var m = String(message || '');
    return m.indexOf('NoSuchKey') > -1 || m.indexOf('not_found') > -1 || m.indexOf('Object not found') > -1;
  }

  function removeOldObject(bucket, url) {
    if (!url || url.indexOf('/storage/v1/object/public/' + bucket + '/') < 0) {
      return Promise.resolve({ deleted: true, skipped: true });
    }
    var path = decodeURIComponent(url.split('/storage/v1/object/public/' + bucket + '/')[1] || '');
    if (!path) return Promise.resolve({ deleted: true, skipped: true });

    if (useFn()) {
      return fnCall({ op: 'rm-object', bucket: bucket, object: path }).then(function () {
        return { deleted: true, path: path };
      }).catch(function (err) {
        var msg = (err && err.message) || String(err);
        if (looksMissing(msg)) return { deleted: true, path: path, alreadyGone: true };
        logLeftover(bucket, path, msg);
        return { deleted: false, path: path, why: msg };
      });
    }

    return window.Auth.client().then(function (c) {
      return c.storage.from(bucket).remove([path]);
    }).then(function (res) {
      if (res && res.error) {
        logLeftover(bucket, path, res.error.message);
        return { deleted: false, path: path };
      }
      if (res && res.data && res.data.length) return { deleted: true, path: path };
      logLeftover(bucket, path, 'refused');
      return { deleted: false, path: path };
    }).catch(function (err) {
      var msg = (err && err.message) || String(err);
      logLeftover(bucket, path, msg);
      return { deleted: false, path: path, why: msg };
    });
  }

  function bindCoverUpload() {
    var pick = $('coverPickBtn');
    var input = $('coverFile');
    if (pick && input) {
      pick.addEventListener('click', function () { input.click(); });
      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        var bad = imageError(file);
        if (bad) { setStatus('coverStatus', bad, 'err'); input.value = ''; return; }
        var slug = state.current && state.current.slug;
        if (!slug) { setStatus('coverStatus', 'افتح رواية أولًا.', 'err'); return; }
        setStatus('coverStatus', 'جارٍ الرفع…');
        var ext = file.type === 'image/png' ? 'png' : (file.type === 'image/webp' ? 'webp' : 'jpg');
        var prev = (state.current && state.current.meta && state.current.meta.cover) || '';
        uploadImage('covers', slug + '/cover-' + Date.now() + '.' + ext, file).then(function (url) {
          state.coverUrl = url;
          var img = $('coverPreview');
          if (img) { img.src = url + '?t=' + Date.now(); img.hidden = false; }
          return removeOldObject('covers', prev).then(function (rm) {
            var note = 'تم الرفع. احفظ الرواية لتثبيت الغلاف.';
            if (rm && rm.deleted === false) note += ' (تعذّر حذف الغلاف القديم، بقي في المخزن.)';
            setStatus('coverStatus', note, rm && rm.deleted === false ? 'warn' : 'ok');
            return url;
          });
        }).catch(function (err) {
          setStatus('coverStatus', 'فشل الرفع: ' + err.message, 'err');
        });
      });
    }

    var rm = $('coverRemoveBtn');
    if (rm) rm.addEventListener('click', function () {
      state.coverUrl = '';
      var img = $('coverPreview');
      if (img) { img.hidden = true; img.removeAttribute('src'); }
      setStatus('coverStatus', 'أُزيل الغلاف من النموذج. احفظ الرواية.', 'ok');
    });

    var ciBtn = $('chapterImageBtn');
    var ciInput = $('chapterImageFile');
    if (ciBtn && ciInput) {
      ciBtn.addEventListener('click', function () { ciInput.click(); });
      ciInput.addEventListener('change', function () {
        var file = ciInput.files && ciInput.files[0];
        var bad2 = imageError(file);
        if (bad2) { setStatus('chapterImageStatus', bad2, 'err'); ciInput.value = ''; return; }
        var slug2 = state.current && state.current.slug;
        if (!slug2) { setStatus('chapterImageStatus', 'افتح فصلًا أولًا.', 'err'); return; }
        setStatus('chapterImageStatus', 'جارٍ الرفع…');
        var ext2 = file.type === 'image/png' ? 'png' : (file.type === 'image/webp' ? 'webp' : 'jpg');
        var name = 'img-' + Date.now() + '.' + ext2;
        uploadImage('chapter-images', slug2 + '/' + name, file).then(function (url) {
          var ta = $('chapterText');
          var marker = '[[img:' + url + ']]';
          var pos = ta.selectionStart || ta.value.length;
          var before = ta.value.slice(0, pos);
          var after = ta.value.slice(pos);
          var pad = (before.slice(-2) === '\n\n' || before === '') ? '' : '\n\n';
          ta.value = before + pad + marker + '\n\n' + after;
          ta.focus();
          setStatus('chapterImageStatus', 'أُدرجت الصورة. احفظ الفصل.', 'ok');
        }).catch(function (err) {
          setStatus('chapterImageStatus', 'فشل الرفع: ' + err.message, 'err');
        });
      });
    }
  }

  function newNovel() {
    var today = new Date().toISOString().slice(0, 10);
    var body =
      modalField('nnTitle', 'عنوان الرواية', { placeholder: 'مثال: ظلّ المدينة الأخير', help: 'هذا ما يظهر في المكتبة وفي صفحة الرواية.' }) +
      modalField('nnAuthor', 'المؤلف', { value: (authState.profile && authState.profile.display_name) || '', placeholder: 'اسم المؤلف' }) +
      modalField('nnStatus', 'الحالة', { type: 'select', value: 'ongoing', options: [
        { value: 'ongoing', label: 'مستمرة' }, { value: 'completed', label: 'مكتملة' } ] }) +
      modalField('nnPublished', 'تاريخ أول نشر', { type: 'date', value: today, dir: 'ltr' }) +
      '<div class="field"><label>التصنيفات</label><div id="nnGenres" class="genre-picker"></div>' +
      '<p class="hint">اختر من التصنيفات المعرّفة. لإضافة تصنيف جديد استخدم بطاقة «التصنيفات».</p></div>' +
      modalField('nnExcerpt', 'سطر التعريف', { placeholder: 'جملة واحدة تظهر في البطاقة' }) +
      modalField('nnDescription', 'الوصف الكامل', { type: 'textarea', rows: 4 }) +
      '<div class="field"><label>الغلاف (اختياري)</label>' +
      '<input type="file" id="nnCoverFile" accept="image/png,image/jpeg,image/webp" hidden>' +
      '<button class="btn btn-ghost" id="nnCoverPick" type="button">اختر صورة من جهازك</button>' +
      '<img id="nnCoverPreview" class="cover-preview" alt="" hidden width="96" height="144" style="margin-top:.6rem">' +
      '<p class="hint" id="nnCoverStatus">PNG أو JPEG أو WebP، بحد أقصى 2 ميجابايت.</p></div>' +
      '<p class="hint">المعرّف في الرابط يُولَّد تلقائيًا من العنوان، ويُعرض بعد الإنشاء.</p>';

    openModal({
      title: 'رواية جديدة',
      submit: 'أنشئ الرواية',
      body: body,
      afterRender: function (box) {
        renderGenrePickerInto(box.querySelector('#nnGenres'), []);
        var pick = box.querySelector('#nnCoverPick');
        var file = box.querySelector('#nnCoverFile');
        pick.addEventListener('click', function () { file.click(); });
        file.addEventListener('change', function () {
          var f = file.files && file.files[0];
          var bad = imageError(f);
          if (bad) { setStatus('nnCoverStatus', bad, 'err'); file.value = ''; return; }
          modalState.coverFile = f;
          var img = box.querySelector('#nnCoverPreview');
          img.src = URL.createObjectURL(f);
          img.hidden = false;
          setStatus('nnCoverStatus', 'ستُرفع مع الحفظ.', 'ok');
        });
      },
      onSubmit: function () {
        var title = ($('nnTitle').value || '').trim();
        if (!title) { setStatus('adminModalStatus', 'العنوان مطلوب.', 'err'); return; }
        var published = ($('nnPublished').value || '').trim();
        if (published && !/^\d{4}-\d{2}-\d{2}$/.test(published)) {
          setStatus('adminModalStatus', 'تاريخ النشر غير صالح.', 'err'); return;
        }
        var genres = pickedGenresIn($('adminModalBody'));
        var slug = uniqueSlug(slugify(title), takenSlugs());
        var meta = {
          title: title,
          author: ($('nnAuthor').value || '').trim(),
          cover: '',
          status: $('nnStatus').value,
          genres: genres,
          excerpt: ($('nnExcerpt').value || '').trim(),
          description: ($('nnDescription').value || '').trim(),
          published: published || new Date().toISOString().slice(0, 10)
        };
        var coverFile = modalState.coverFile;
        setStatus('adminModalStatus', coverFile ? 'جارٍ رفع الغلاف…' : 'جارٍ الإنشاء…');
        var chain = Promise.resolve('');
        if (coverFile) {
          var ext = coverFile.type === 'image/png' ? 'png' : (coverFile.type === 'image/webp' ? 'webp' : 'jpg');
          chain = uploadImage('covers', slug + '/cover-' + Date.now() + '.' + ext, coverFile);
        }
        chain.then(function (url) {
          if (url) meta.cover = url;
          setStatus('adminModalStatus', 'جارٍ الإنشاء…');
          return putFile(NOVELS_DIR + '/' + slug + '/novel.json', JSON.stringify(meta, null, 2) + '\n', 'رواية جديدة: ' + slug, null);
        }).then(function () {
          return putFile(NOVELS_DIR + '/' + slug + '/chapters/001.md', 'الفصل الأول. اكتب هنا.\n\nفقرة ثانية.', 'أول فصل: ' + slug, null);
        }).then(function () {
          /* أول فصل: يُسجّل في الكتالوج فورًا حتى تُقبل قراءته. */
          return syncCatalog(slug, '1', true);
        }).then(function () {
          closeModal();
          modalState.coverFile = null;
          return loadNovels();
        }).then(function () {
          setStatus('novelsStatus', 'تم إنشاء «' + meta.title + '» بمعرّف ' + slug + '.', 'ok');
        }).catch(function (err) {
          setStatus('adminModalStatus', 'فشل الإنشاء: ' + err.message, 'err');
        });
      }
    });
  }

  function deleteNovel() {
    var n = state.current;
    if (!n) return;
    if (!confirm('حذف «' + (n.meta.title || n.slug) + '» وكل فصولها من المستودع؟')) return;
    setStatus('novelStatus', 'جارٍ الحذف…');
    listDir(NOVELS_DIR + '/' + n.slug + '/chapters').then(function (items) {
      var files = items.filter(function (i) { return i.type === 'file'; });
      return files.reduce(function (chain, f) {
        return chain.then(function () {
          return delFile(NOVELS_DIR + '/' + n.slug + '/chapters/' + f.name, f.sha, 'حذف فصل: ' + f.name);
        });
      }, Promise.resolve());
    }).then(function () {
      return delFile(NOVELS_DIR + '/' + n.slug + '/novel.json', n.sha, 'حذف رواية: ' + n.slug);
    }).then(function () {
      /* كتالوج فصول الرواية: صفوفه تُحذف بجلسة المستخدم (سياسة الموظفين). */
      return window.Auth.client().then(function (c) {
        return c.from('chapter_catalog').delete().eq('novel_slug', n.slug);
      }).then(function (res) {
        if (res && res.error && window.console) {
          console.warn('[catalog] تعذّر حذف فصول الرواية', n.slug, res.error.message);
        }
        return res;
      }).catch(function () { return null; });
    }).then(function () {
      /* صور الرواية في المخزن (الغلاف وصور الفصول) تُحذف بمفتاح الخدمة عبر الدالة.
         إن تعذّر ذلك لا نفشل حذف الرواية نفسها، بل نسجّل ما بقي. */
      if (!useFn()) return null;
      return fnCall({ op: 'rm-novel-media', slug: n.slug }).then(function (j) {
        if (j && j.failed && j.failed.length && window.console) {
          console.warn('[storage] بقيت صور أو صفوف لم تُحذف', n.slug, j.failed);
        }
        if (j && typeof j.readsDeleted === 'number' && window.console) {
          console.info('[storage] حُذفت صفوف قراءة الرواية', n.slug, j.readsDeleted);
        }
        return j;
      }).catch(function (err) {
        if (window.console && console.warn) {
          console.warn('[storage] لم تُحذف صور الرواية', n.slug, (err && err.message) || err);
        }
        return null;
      });
    }).then(function () {
      $('novelEditor').hidden = true;
      $('chaptersCard').hidden = true;
      setStatus('novelStatus', '');
      return loadNovels();
    }).catch(function (err) { setStatus('novelStatus', 'فشل الحذف: ' + err.message, 'err'); });
  }

  /* ---------- الفصول ---------- */
  function openChapters(slug) {
    var n = state.novels.filter(function (x) { return x.slug === slug; })[0];
    state.current = n || { slug: slug, meta: {} };
    $('chaptersTitle').textContent = 'فصول: ' + ((n && n.meta.title) || slug);
    $('chaptersCard').hidden = false;
    setStatus('chaptersStatus', 'جارٍ التحميل…');
    listDir(NOVELS_DIR + '/' + slug + '/chapters').then(function (items) {
      state.chapters = items.filter(function (i) { return i.type === 'file' && /\.md$/.test(i.name); })
        .sort(function (a, b) { return a.name.localeCompare(b.name); });
      $('chaptersList').innerHTML = state.chapters.map(function (f) {
        var num = (f.name.match(/^(\d+)/) || [])[1] || '—';
        return '<li><div class="grow"><div class="t">' + esc(f.name) + '</div>' +
          '<div class="s">الفصل ' + esc(num) + ' · ' + Math.max(1, Math.round((f.size || 0) / 1024)) + ' كيلوبايت</div></div>' +
          '<button class="btn btn-ghost" data-file="' + esc(f.name) + '" type="button">تحرير</button></li>';
      }).join('') || '<li><div class="grow"><div class="t">لا فصول بعد</div></div></li>';
      $('chaptersList').querySelectorAll('[data-file]').forEach(function (b) {
        b.addEventListener('click', function () { openChapter(b.dataset.file); });
      });
      setStatus('chaptersStatus', '');
      $('chaptersCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(function (err) {
      setStatus('chaptersStatus', 'تعذّر التحميل: ' + err.message, 'err');
    });
  }

  function openChapter(file) {
    var slug = state.current.slug;
    setStatus('chapterStatus', 'جارٍ التحميل…');
    getFile(NOVELS_DIR + '/' + slug + '/chapters/' + file).then(function (f) {
      state.chapterFile = file;
      state.chapterSha = f.sha;
      $('chapterEditorTitle').textContent = 'تحرير: ' + file;
      $('chapterText').value = f.text;
      $('chapterEditor').hidden = false;
      setStatus('chapterStatus', '');
      $('chapterEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(function (err) { setStatus('chapterStatus', 'تعذّر التحميل: ' + err.message, 'err'); });
  }

  /* تنبيه الأجهزة بعد نشر فصل: الدالة تتحقق من صلاحية المُرسل لهذه الرواية،
     ترسل لمن اشترك، وتختم pushed_at بعد نجاح الإرسال. الفشل هنا لا يُبطل النشر. */
  function notifyPush(slug, chapterId) {
    var cfg = window.SUPABASE_CONFIG || {};
    var url = String(cfg.url || '').replace(/\/$/, '') + '/functions/v1/send-push';
    var novelTitle = (state.current && state.current.meta && state.current.meta.title) || slug;
    /* المستقبِلون تجلبهم الدالة بنفسها من متابعي الرواية (مفتاح الخدمة عندها)،
       فلا تعتمد على صلاحية قارئ المتابعين في المتصفح. */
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
          novel_slug: slug,
          title: 'فصل جديد',
          body: novelTitle + ' · الفصل ' + chapterId,
          url: 'reader/?n=' + encodeURIComponent(slug) + '&c=' + encodeURIComponent(chapterId),
          tag: slug + '-' + chapterId
        })
      });
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = {};
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { error: t }; }
        return { ok: r.ok && j.ok !== false, status: r.status, json: j };
      });
    });
  }

  /* ملخّص نتيجة التنبيه كما أعادته الدالة، بلا تجميل */
  function pushNote(res) {
    if (!res) return '';
    if (!res.ok) {
      var j = res.json || {};
      return ' ولم يُرسل التنبيه: ' + (j.error || j.code || ('HTTP ' + res.status));
    }
    var j2 = res.json || {};
    return ' التنبيه: أُرسل ' + (j2.sent || 0) + '، أُبطل ' + (j2.pruned || 0) + '، فشل ' + (j2.failed || 0) +
      (j2.skipped ? ' (' + j2.skipped + ')' : '') + '.';
  }

  function saveChapter() {
    if (!state.chapterFile) return;
    var slug = state.current.slug;
    setStatus('chapterStatus', 'جارٍ الحفظ…');
    putFile(NOVELS_DIR + '/' + slug + '/chapters/' + state.chapterFile, $('chapterText').value,
      'تحديث الفصل: ' + state.chapterFile, state.chapterSha)
      .then(function (res) {
        state.chapterSha = res.content.sha;
        return syncCatalog(slug, chapterIdFromFile(state.chapterFile), true).then(function (cat) {
          var cid = chapterIdFromFile(state.chapterFile);
          return notifyPush(slug, cid).catch(function (e) { return { ok: false, status: 0, json: { error: e.message } }; })
            .then(function (res) {
              setStatus('chapterStatus',
                catalogNote('تم الحفظ. النشر التلقائي يبدأ الآن.', cat) + pushNote(res),
                cat.ok && res.ok ? 'ok' : 'warn');
              return loadNovels();
            });
        });
      })
      .catch(function (err) { setStatus('chapterStatus', 'فشل الحفظ: ' + err.message, 'err'); });
  }

  function newChapter() {
    var slug = state.current.slug;
    var nums = (state.chapters || []).map(function (f) { return parseInt((f.name.match(/^(\d+)/) || [0, 0])[1], 10) || 0; });
    var next = (nums.length ? Math.max.apply(null, nums) : 0) + 1;
    var today = new Date().toISOString().slice(0, 10);
    var body =
      modalField('ncNumber', 'رقم الفصل', { type: 'number', value: String(next), dir: 'ltr',
        help: 'مقترح تلقائيًا. الرقم الموجود مرفوض — لن يُستبدل فصل قائم.' }) +
      modalField('ncTitle', 'عنوان الفصل', { value: 'الفصل ' + next, placeholder: 'مثال: الظرف الأول' }) +
      modalField('ncDate', 'تاريخ النشر', { type: 'date', value: today, dir: 'ltr' }) +
      modalField('ncBody', 'نص الفصل', { type: 'textarea', rows: 10,
        placeholder: 'اكتب الفصل هنا. اترك سطرًا فارغًا بين الفقرات.',
        help: 'يمكنك إدراج صورة بعد الإنشاء من محرر الفصل.' });

    openModal({
      title: 'فصل جديد — ' + ((state.current.meta && state.current.meta.title) || slug),
      submit: 'أنشئ الفصل',
      body: body,
      onSubmit: function () {
        var num = parseInt($('ncNumber').value, 10);
        if (!num || num < 1 || num > 9999) { setStatus('adminModalStatus', 'رقم الفصل بين 1 و9999.', 'err'); return; }
        if (nums.indexOf(num) > -1) {
          setStatus('adminModalStatus', 'الفصل ' + num + ' موجود بالفعل. اختر رقمًا آخر.', 'err'); return;
        }
        var text = ($('ncBody').value || '').trim();
        if (!text) { setStatus('adminModalStatus', 'نص الفصل مطلوب.', 'err'); return; }
        var name = String(num).padStart(3, '0') + '.md';
        var head = '---\ntitle: ' + (($('ncTitle').value || '').trim() || ('الفصل ' + num)) +
          '\ndate: ' + (($('ncDate').value || '').trim() || today) + '\n---\n';
        setStatus('adminModalStatus', 'جارٍ الإنشاء…');
        putFile(NOVELS_DIR + '/' + slug + '/chapters/' + name, head + text + '\n', 'فصل جديد: ' + slug + ' / ' + name, null)
          .then(function () { return syncCatalog(slug, chapterIdFromFile(name), true); })
          .then(function (cat) {
            state.lastCatalog = cat;
            return notifyPush(slug, chapterIdFromFile(name))
              .catch(function (e) { return { ok: false, status: 0, json: { error: e.message } }; })
              .then(function (res) { state.lastPush = res; });
          })
          .then(function () { return loadNovels(); })
          .then(function () { return openChapters(slug); })
          .then(function () {
            closeModal();
            var cat2 = state.lastCatalog;
            setStatus('chaptersStatus', catalogNote('أُنشئ الفصل ' + num + '.', cat2) + pushNote(state.lastPush),
              cat2 && cat2.ok && state.lastPush && state.lastPush.ok ? 'ok' : 'warn');
          })
          .catch(function (err) { setStatus('adminModalStatus', 'فشل الإنشاء: ' + err.message, 'err'); });
      }
    });
  }

  function deleteChapter() {
    if (!state.chapterFile) return;
    var slug = state.current.slug;
    if (!confirm('حذف ' + state.chapterFile + ' من المستودع؟')) return;
    setStatus('chapterStatus', 'جارٍ الحذف…');
    delFile(NOVELS_DIR + '/' + slug + '/chapters/' + state.chapterFile, state.chapterSha,
      'حذف فصل: ' + state.chapterFile)
      .then(function () {
        $('chapterEditor').hidden = true;
        return syncCatalog(slug, chapterIdFromFile(state.chapterFile), false).then(function (cat) {
          if (!cat.ok) setStatus('chapterStatus', catalogNote('حُذف الفصل.', cat), 'warn');
          return openChapters(slug);
        });
      })
      .catch(function (err) { setStatus('chapterStatus', 'فشل الحذف: ' + err.message, 'err'); });
  }


  /* ---------- صلاحية تعديل المحتوى (منح المالك فقط) ---------- */
  function refreshEditorUsers() {
    var sel = $('ceUser');
    if (!sel) return;
    if (!authState.session) { sel.innerHTML = '<option value="">سجّل الدخول أولًا</option>'; return; }
    window.Auth.listProfiles().then(function (rows) {
      sel.innerHTML = (rows || []).map(function (r) {
        return '<option value="' + esc(r.id) + '">' + esc(r.display_name || r.email || r.id) + '</option>';
      }).join('') || '<option value="">لا مستخدمون</option>';
    }).catch(function (err) {
      sel.innerHTML = '<option value="">تعذّر التحميل</option>';
      setStatus('ceStatus', 'تعذّر تحميل المستخدمين: ' + err.message, 'err');
    });
  }

  function refreshEditors() {
    var box = $('ceList');
    if (!box) return;
    if (!authState.session) { box.innerHTML = '<p class="hint">سجّل الدخول أولًا.</p>'; return; }
    window.Auth.client().then(function (c) { return c.rpc('list_content_editors'); })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        var rows = res.data || [];
        if (!rows.length) { box.innerHTML = '<p class="hint">لا أحد غير المالك يملك الصلاحية الآن.</p>'; return; }
        box.innerHTML = rows.map(function (r) {
          return '<div class="grant-item"><span class="grant-kind">محرّر</span>' +
            '<span class="grant-label">' + esc(r.display_name || r.user_id) + '</span>' +
            '<span class="grant-src">' + esc(String(r.granted_at || '').slice(0, 10)) + '</span></div>';
        }).join('');
      })
      .catch(function (err) { box.innerHTML = '<p class="hint">تعذّر التحميل: ' + esc(err.message) + '</p>'; });
  }

  function setContentEditor(allow) {
    var sel = $('ceUser');
    var target = sel && sel.value;
    if (!target) { setStatus('ceStatus', 'اختر مستخدمًا أولًا.', 'err'); return; }
    setStatus('ceStatus', allow ? 'جارٍ المنح…' : 'جارٍ السحب…');
    window.Auth.client().then(function (c) {
      return c.rpc('set_content_editor', { target: target, allow: !!allow });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      setStatus('ceStatus', allow ? 'تم منح الصلاحية.' : 'تم سحب الصلاحية.', 'ok');
      refreshEditors();
      refreshContentPermission();
    }).catch(function (err) {
      var msg = err.message || '';
      if (/owner only/i.test(msg)) msg = 'القاعدة ترفض: المنح للمالك فقط.';
      setStatus('ceStatus', 'تعذّر: ' + msg, 'err');
    });
  }

  /* ---------- الإحصاءات: أرقام من جدول chapter_reads فقط ---------- */
  function refreshStats() {
    var elR = $('statReaders'), elC = $('statChapters'), elN = $('statNovel'), elP = $('statCompletion');
    if (!elR) return;
    setStatus('statsStatus', 'جارٍ الحساب…');
    window.Auth.client().then(function (c) {
      var now = new Date();
      var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      var weekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000).toISOString();
      return c.from('chapter_reads').select('user_id,novel_slug,chapter_id,last_read_at,completed').gte('last_read_at', weekAgo);
    }).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      var rows = r.data || [];
      var now = new Date();
      var dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      var todayRows = rows.filter(function (x) { return new Date(x.last_read_at).getTime() >= dayStart; });
      var readers = {};
      todayRows.forEach(function (x) { readers[x.user_id] = 1; });
      var perNovel = {};
      rows.forEach(function (x) { perNovel[x.novel_slug] = (perNovel[x.novel_slug] || 0) + 1; });
      var topCount = 0, topSlugs = [];
      Object.keys(perNovel).forEach(function (k) {
        if (perNovel[k] > topCount) { topCount = perNovel[k]; topSlugs = [k]; }
        else if (perNovel[k] === topCount) { topSlugs.push(k); }
      });
      topSlugs.sort();
      var done = rows.filter(function (x) { return x.completed === true; }).length;
      elR.textContent = String(Object.keys(readers).length);
      elC.textContent = String(todayRows.length);
      var titles = {};
      (state.novels || []).forEach(function (n) { titles[n.slug] = (n.meta && n.meta.title) || n.slug; });
      elN.textContent = topSlugs.length
        ? (topSlugs.map(function (sl) { return titles[sl] || sl; }).join(' / ') + ' (' + topCount + ')')
        : 'لا قراءات';
      elP.textContent = rows.length ? (Math.round((done / rows.length) * 100) + '٪') : 'لا قراءات';
      setStatus('statsStatus', rows.length
        ? 'مصدر الأرقام: ' + rows.length + ' صف قراءة خلال آخر 7 أيام.'
        : 'لا صفوف قراءة في آخر 7 أيام، لذلك كل الأرقام أصفار وليست تقديرات.', 'ok');
    }).catch(function (err) {
      setStatus('statsStatus', 'تعذّر حساب الإحصاءات: ' + err.message, 'err');
    });
  }

  /* ---------- الرسائل ----------
     الإدراج في notifications ممنوع من المتصفح، فالإرسال يمرّ بدالة القاعدة
     send_message التي تتحقق من الصلاحية بنفسها. */
  var msgReady = false;

  function loadMessages() {
    if (!$('msgSend')) return;
    if (!msgReady) {
      msgReady = true;
      $('msgSend').addEventListener('click', sendMessage);
      if (window.Auth && window.Auth.listProfiles) {
        window.Auth.listProfiles().then(function (rows) {
          var sel = $('msgTarget');
          if (!sel) return;
          /* الحساب الموقوف لا يظهر كمستلم: الرسالة لن تُقرأ أبدًا */
          var live = (rows || []).filter(function (u) { return u.is_active !== false; });
          sel.innerHTML = '<option value="">كل المستخدمين النشطين</option>' +
            live.map(function (u) {
              return '<option value="' + esc(u.id) + '">' + esc(u.display_name || u.email || u.id) + '</option>';
            }).join('');
        }).catch(function () {});
      }
    }
    setStatus('msgStatus', '');
  }

  function sendMessage() {
    var title = ($('msgTitle').value || '').trim();
    var body = ($('msgBody').value || '').trim();
    var link = ($('msgLink').value || '').trim();
    var target = ($('msgTarget').value || '').trim();
    if (!title) { setStatus('msgStatus', 'اكتب عنوان الرسالة.', 'err'); return; }
    var btn = $('msgSend');
    btn.disabled = true;
    setStatus('msgStatus', 'جارٍ الإرسال…');
    window.Auth.client().then(function (c) {
      return c.rpc('send_message', {
        target_user_id: target || null,
        msg_title: title,
        msg_body: body || null,
        msg_link: link || null
      });
    }).then(function (r) {
      btn.disabled = false;
      if (r.error) {
        var m = String(r.error.message || '');
        if (/Could not find the function|PGRST202|schema cache/i.test(m)) {
          setStatus('msgStatus', 'دالة الإرسال غير موجودة في القاعدة بعد (send_message). لم يُرسل شيء.', 'err');
          return;
        }
        setStatus('msgStatus', 'تعذّر الإرسال: ' + m, 'err');
        return;
      }
      var n = (typeof r.data === 'number') ? r.data : (r.data && r.data.sent);
      setStatus('msgStatus', 'أُرسلت إلى ' + (n == null ? 'المستلمين' : n + ' مستخدمًا') + '.', 'ok');
      ['msgTitle', 'msgBody', 'msgLink'].forEach(function (id) { var el = $(id); if (el) el.value = ''; });
    }).catch(function (err) {
      btn.disabled = false;
      setStatus('msgStatus', 'تعذّر الإرسال: ' + err.message, 'err');
    });
  }

  /* ---------- التبويبات ----------
     كل دور يرى التبويبات التي يستطيع استخدامها فعلًا. الإخفاء ترتيب واجهة،
     والقاعدة تبقى هي الحكم: أي محاولة خارج الصلاحية تُرفض هناك. */
  var TAB_NEEDS = {
    content: 'content',
    stats: 'stats.view',
    mods: 'owner',
    comments: 'comments.moderate',
    grants: 'staff',
    reports: 'staff',
    requests: ['submissions.review', 'submissions.delete'],
    support: 'support.record',
    boards: 'staff',
    messages: ['users.manage', 'moderators.manage'],
    account: 'any'
  };

  function isStaffRole() {
    var r = authState.profile && authState.profile.role;
    return r === 'owner' || r === 'admin';
  }

  function hasPerm(key) {
    if (isStaffRole()) return true;
    var perms = (authState.profile && authState.profile.permissions) || [];
    if (Array.isArray(key)) return key.some(function (k) { return perms.indexOf(k) > -1; });
    return perms.indexOf(key) > -1;
  }

  function canUseTab(tab) {
    var need = TAB_NEEDS[tab] || 'staff';
    if (need === 'any') return true;
    /* إدارة المشرفين والصلاحيات للمالك وحده: admin_set_access ترفض غيره */
    if (need === 'owner') return (authState.profile && authState.profile.role) === 'owner';
    /* البلاغات: المشرف يراها بالدور لأنه هو من يعالجها، ولو لم تُمنح له صلاحية أخرى. */
    if (tab === 'reports') return isStaffRole() || (authState.profile && authState.profile.role) === 'moderator';
    if (need === 'staff') return isStaffRole();
    /* can_edit_content في القاعدة هي المرجع: صارت تعيد true للمالك والمدير
       ولمن يملك منحة صريحة، فالتبويب يظهر لمن يستطيع الحفظ فعلًا فقط. */
    if (need === 'content') return canEditContent;
    return hasPerm(need);
  }

  /* صفحة الترجمة ليست تبويبًا إداريًا: بابها مفتوح للمترجم بلا أي صلاحية،
     فنعرض لها رابطًا في شريط اللوحة لمن له صفة مترجم أو ناشر على رواية. */
  function gateTranslateTab(session) {
    var tab = document.getElementById('translateTab');
    if (!tab || !session || !window.Auth || !window.Auth.client) return;
    window.Auth.client().then(function (c) {
      return c.from('novel_attributions').select('role').eq('user_id', session.user.id).limit(1);
    }).then(function (r) {
      if (!r.error && (r.data || []).length) tab.hidden = false;
    }).catch(function () {});
  }

  function applyTabVisibility() {
    var tabs = document.querySelectorAll('.admin-tab');
    var firstShown = null;
    var activeHidden = false;
    tabs.forEach(function (t) {
      var ok = canUseTab(t.dataset.tab);
      t.hidden = !ok;
      if (ok && !firstShown) firstShown = t;
      if (!ok && t.classList.contains('is-active')) activeHidden = true;
    });
    /* الفتح المباشر: العنوان هو المصدر، وإن كان ممنوعًا لا نفتح بديلًا صامتًا */
    var wanted = tabFromHash();
    if (wanted) {
      if (!canUseTab(wanted)) {
        var fallback = firstAllowedTab();
        /* العنوان يعود إلى القسم المعروض فعلًا، واللافتة تشرح ما طُلب وما رُفض */
        /* لا نعيد كتابة العنوان: بقاؤه على القسم المطلوب يجعل الرفض ثابتًا ومفهومًا */
        refusedTab = wanted;
        if (fallback) activateTab(fallback, { silent: true });
        showTabNotice('لا تملك صلاحية فتح «' + tabLabel(wanted) + '».');
      } else {
        refusedTab = '';
        activateTab(wanted, { silent: true });
      }
      return;
    }
    if (activeHidden && firstShown) firstShown.click();
  }

  /* ---------- التبويبات ----------
     لكل قسم عنوانه (#content، #reports…) حتى يُشارك ويُفتح مباشرة،
     والفتح المباشر لقسم بلا صلاحية يُرفض ولا يفتح شيئًا. */
  var TAB_LABEL = {};
  var refusedTab = '';   /* قسم طُلب بالعنوان ورُفض: تبقى لافتته حتى يختار المستخدم غيره */

  function tabLabel(tab) {
    if (!TAB_LABEL[tab]) {
      var el = document.querySelector('.admin-tab[data-tab="' + tab + '"]');
      TAB_LABEL[tab] = el ? el.textContent.trim() : tab;
    }
    return TAB_LABEL[tab];
  }

  function showTabNotice(text) {
    var n = $('tabNotice');
    if (!n) return;
    n.hidden = !text;
    n.textContent = text || '';
  }

  function tabFromHash() {
    var h = String(location.hash || '').replace(/^#/, '');
    return h && document.querySelector('.admin-tab[data-tab="' + h + '"]') ? h : '';
  }

  function firstAllowedTab() {
    var first = null;
    document.querySelectorAll('.admin-tab').forEach(function (t) {
      if (!t.hidden && !first && t.dataset.tab) first = t.dataset.tab;
    });
    return first;
  }

  /* يحوّل اللوحة إلى تبويب واحد: يظهر لوحده ويُحمَّل ما يحتاجه من بيانات */
  function activateTab(tab, opts) {
    if (!canUseTab(tab)) {
      showTabNotice('لا تملك صلاحية فتح «' + tabLabel(tab) + '».');
      return false;
    }
    if (refusedTab) showTabNotice('لا تملك صلاحية فتح «' + tabLabel(refusedTab) + '».');
    else showTabNotice('');
    document.querySelectorAll('.admin-tab').forEach(function (x) {
      var on = x.dataset.tab === tab;
      x.classList.toggle('is-active', on);
      x.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.tab-panel').forEach(function (p) {
      p.hidden = p.id !== 'tab-' + tab;
    });
    if (!(opts && opts.silent)) {
      /* المسار مطلق: <base href="../"> يجعل '#tab' نسبيًا فيهبط إلى جذر الموقع */
      var here = location.pathname + location.search + '#' + tab;
      try { history.replaceState(null, '', here); } catch (e) { location.hash = tab; }
    }
    if (tab === 'stats') refreshStats();
    if (tab === 'support') { initScopePicker(); loadDonations(); loadSupport(); }
    if (tab === 'requests') loadRequests();
    if (tab === 'boards') loadBoards();
    if (tab === 'messages') loadMessages();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return true;
  }

  /* ---------- التبويبات ---------- */
  function initTabs() {
    var tabs = document.querySelectorAll('.admin-tab');
    tabs.forEach(function (t) {
      t.addEventListener('click', function () {
        if (!t.dataset.tab) return;         /* رابط خارجي مثل الترجمة */
        refusedTab = '';
        activateTab(t.dataset.tab);
      });
    });
    window.addEventListener('hashchange', function () {
      var tab = tabFromHash();
      if (tab) activateTab(tab, { silent: true });
    });
  }

  /* ---------- المصادقة وبوابة الدخول ---------- */
  var authState = { session: null, profile: null };
  // صلاحية تعديل المحتوى كما تقرّرها القاعدة (content.edit) — الواجهة تعرض فقط
  var canEditContent = false;

  var STAFF_ROLES = { owner: 1, admin: 1, moderator: 1 };

  /* الدخول للوحة: دور إداري، أو صلاحية تفتح عملًا حقيقيًا في اللوحة.
     القاعدة هي من يفرض كل إجراء؛ هذا يمنع حالة «تبويب ظاهر وصفحة ترفض». */
  var PANEL_PERMS = ['submissions.review', 'submissions.delete', 'comments.moderate', 'novels.manage', 'chapters.manage', 'reports.view', 'support.record'];

  function allowedRole(profile) {
    if (!profile) return false;
    if (STAFF_ROLES[profile.role]) return true;
    var perms = profile.permissions || [];
    return PANEL_PERMS.some(function (k) { return perms.indexOf(k) > -1; });
  }

  // رفض بلا أي محتوى: لا تبويبات ولا عدّادات ولا تفاصيل
  function refuseAccess() {
    document.querySelector('.admin-tabs').hidden = true;
    document.querySelectorAll('.tab-panel').forEach(function (p) { p.hidden = true; });
    var box = document.getElementById('accessRefused');
    if (box) box.hidden = false;
    var gate = $('authGate');
    if (gate) gate.hidden = true;
  }

  function enterPanel(mode) {
    $('authGate').hidden = true;
    gateTranslateTab(authState.session);
    document.querySelector('.admin-tabs').hidden = false;
    document.querySelectorAll('.tab-panel').forEach(function (p) {
      p.hidden = p.id !== 'tab-content';
    });
    document.querySelectorAll('.admin-tab').forEach(function (t) {
      t.classList.toggle('is-active', t.dataset.tab === 'content');
      t.setAttribute('aria-selected', String(t.dataset.tab === 'content'));
    });
    var note = $('tokenModeNote');
    if (note) note.hidden = mode !== 'token';
  }

  function updatePills() {
    var pill = $('authPill');
    var statePill = $('authState');
    if (!window.Auth || !window.Auth.configured()) {
      pill.textContent = 'الدخول: غير مُهيّأ';
      statePill.textContent = 'غير مُهيّأ';
      return;
    }
    if (!authState.session) {
      pill.textContent = 'الدخول: غير مسجّل';
      statePill.textContent = 'غير مسجّل';
      return;
    }
    var roleKey = (authState.profile && authState.profile.role) || 'بلا دور';
    pill.textContent = 'الدخول: ' + authState.session.user.email + ' · ' + roleKey;
    statePill.textContent = 'مسجّل';
  }

  function afterSignIn() {
    return window.Auth.getProfile().then(function (profile) {
      authState.profile = profile;
      applyTabVisibility();
      updatePills();
      $('authSessionBox').hidden = false;
      $('authWho').textContent = authState.session.user.email;
      $('authRole').textContent = (profile && profile.role) || 'بلا دور';
      $('loginForm').hidden = true;
      if (!allowedRole(profile)) { refuseAccess(); return; }
      enterPanel('session');
      return loadPermissionsCatalog().then(function () {
        return refreshContentPermission();
      }).then(function () {
      refreshModerators();
      refreshComments();
      refreshGrantUsers();
      refreshReports();
      refreshEditors();
      if (ready()) {
        setStatus('cfgStatus', 'متصل عبر الدالة. جارٍ تحميل المحتوى…');
        loadNovels().then(function () { return loadCategories(); }).then(function () { setStatus('cfgStatus', '', 'ok'); });
      }
      });
    });
  }

  // الصلاحية تُقرأ من القاعدة عبر دالة can_edit_content — لا حساب في الواجهة
  function refreshContentPermission() {
    if (!window.Auth || !window.Auth.client) { canEditContent = false; return Promise.resolve(false); }
    return window.Auth.client().then(function (c) { return c.rpc('can_edit_content'); })
      .then(function (res) {
        canEditContent = !res.error && res.data === true;
        applyTabVisibility();
        renderMode();
        return canEditContent;
      })
      .catch(function () { canEditContent = false; renderMode(); return false; });
  }

  function initAuth() {
    var gate = $('authGate');
    var form = $('gateForm');
    var statePill = $('authState');
    var notice = $('authNotConfigured');

    if (!window.Auth || !window.Auth.configured()) {
      // بلا إعداد: لا بوابة ولا دخول وهمي، والمحتوى يعمل بتوكن GitHub
      gate.hidden = true;
      notice.hidden = false;
      $('authEmail').disabled = true;
      $('authPass').disabled = true;
      $('loginBtn').disabled = true;
      $('loginBtn').style.opacity = '0.5';
      setStatus('authStatus', 'لن يعمل الدخول قبل ضبط اتصال Supabase.', 'err');
      updatePills();
      return;
    }

    notice.hidden = true;
    gate.hidden = false;
    if (window.TurnstileGate) window.TurnstileGate.mount('gateTurnstile');
    try {
      var saved = sessionStorage.getItem('admin.notice');
      if (saved) { sessionStorage.removeItem('admin.notice'); setStatus('gateStatus', saved, 'err'); }
    } catch (e) {}
    document.querySelector('.admin-tabs').hidden = true;
    document.querySelectorAll('.tab-panel').forEach(function (p) { p.hidden = true; });

    window.Auth.getSession().then(function (session) {
      authState.session = session;
      if (!session) { updatePills(); return null; }
      return afterSignIn();
    }).catch(function (err) {
      setStatus('gateStatus', err.message, 'err');
      updatePills();
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var email = $('gateEmail').value.trim();
      var pass = $('gatePass').value;
      if (!email || !pass) { setStatus('gateStatus', 'أدخل البريد وكلمة المرور', 'err'); return; }
      var tsMsg = window.TurnstileGate ? window.TurnstileGate.requireToken('gateTurnstile') : '';
      if (tsMsg) { setStatus('gateStatus', tsMsg, 'err'); return; }
      setStatus('gateStatus', 'جارٍ تسجيل الدخول…');
      window.Auth.signIn(email, pass, window.TurnstileGate ? window.TurnstileGate.token('gateTurnstile') : '').then(function (session) {
        authState.session = session;
        setStatus('gateStatus', 'تم تسجيل الدخول.', 'ok');
        $('gatePass').value = '';
        return afterSignIn();
      }).catch(function (err) {
        setStatus('gateStatus', 'تعذّر الدخول: ' + err.message, 'err');
      });
    });

    $('gateSkip').addEventListener('click', function () { enterPanel('token'); });

    $('logoutBtn').addEventListener('click', function () {
      window.Auth.signOut().then(function () {
        authState.session = null; authState.profile = null;
        updatePills();
        $('authSessionBox').hidden = true;
        $('loginForm').hidden = false;
        setStatus('authStatus', 'تم تسجيل الخروج.', 'ok');
        // العودة إلى بوابة الدخول
        $('authGate').hidden = false;
        document.querySelector('.admin-tabs').hidden = true;
        document.querySelectorAll('.tab-panel').forEach(function (p) { p.hidden = true; });
        refreshModerators();
      }).catch(function (err) { setStatus('authStatus', err.message, 'err'); });
    });

    // نموذج الدخول داخل تبويب «الحساب» يستخدم نفس المسار
    $('loginForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var email = $('authEmail').value.trim();
      var pass = $('authPass').value;
      if (!email || !pass) { setStatus('authStatus', 'أدخل البريد وكلمة المرور', 'err'); return; }
      setStatus('authStatus', 'جارٍ تسجيل الدخول…');
      window.Auth.signIn(email, pass).then(function (session) {
        authState.session = session;
        setStatus('authStatus', 'تم تسجيل الدخول.', 'ok');
        $('authPass').value = '';
        return afterSignIn();
      }).catch(function (err) {
        setStatus('authStatus', 'تعذّر الدخول: ' + err.message, 'err');
      });
    });
    void statePill;
  }

  /* ---------- المشرفون والصلاحيات ----------
     القائمة تُقرأ من جدول profiles بجلسة المستخدم، وسياسات RLS هي التي
     تحدد من يرى أي صف. الحفظ يمرّ عبر admin_set_access(target, new_role,
     new_permissions, new_active). الواجهة لا تفرض شيئاً. */
  var ACCESS_ROLES = null;

  function roleLabel(key) {
    var roles = (window.ACCESS_MODEL && window.ACCESS_MODEL.roles) || [];
    for (var i = 0; i < roles.length; i++) if (roles[i].key === key) return roles[i].label;
    return key || '—';
  }

  /* الصلاحيات تأتي من جدول permissions_catalog في القاعدة،
     فأي صلاحية جديدة تظهر هنا بلا تعديل كود. */
  var permissionsCatalog = null;
  function loadPermissionsCatalog() {
    if (!window.Auth || !window.Auth.client) return Promise.resolve(null);
    return window.Auth.client().then(function (c) {
      return c.from('permissions_catalog').select('key, label, description');
    }).then(function (r) {
      if (!r.error && r.data && r.data.length) permissionsCatalog = r.data;
      return permissionsCatalog;
    }).catch(function () { return null; });
  }

  function permGrid(selected, disabled) {
    var perms = permissionsCatalog || (window.ACCESS_MODEL && window.ACCESS_MODEL.permissions) || [];
    return perms.map(function (p) {
      var on = (selected || []).indexOf(p.key) > -1;
      return '<label title="' + esc(p.description || '') + '"><input type="checkbox" value="' +
        esc(p.key) + '"' + (on ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' + esc(p.label) + '</label>';
    }).join('');
  }

  function renderAccessRows(rows, editable) {
    if (!rows.length) return '<p class="hint">لا صفوف في جدول الملفات الشخصية بعد.</p>';
    var me = authState.session ? authState.session.user.id : null;
    return rows.map(function (r) {
      var isMe = r.id === me;
      return '<div class="mod-row" data-user="' + esc(r.id) + '" data-active="' + (r.is_active !== false ? '1' : '0') + '">' +
        '<div class="mod-head">' +
          '<div class="who"><strong>' + esc(r.display_name || r.email || r.id) +
            (isMe ? ' <span class="you-tag">أنت</span>' : '') + '</strong>' +
          '<small>' + esc(r.email || '') + ' · ' + esc(r.id) + '</small></div>' +
          '<select class="mod-role"' + (editable ? '' : ' disabled') + '>' +
            ((window.ACCESS_MODEL && window.ACCESS_MODEL.roles) || []).map(function (role) {
              return '<option value="' + esc(role.key) + '"' + (role.key === r.role ? ' selected' : '') + '>' +
                esc(role.label) + '</option>';
            }).join('') +
          '</select>' +
          '<label class="mod-active"><input type="checkbox" class="mod-active-box"' +
            (r.is_active !== false ? ' checked' : '') + (editable ? '' : ' disabled') + '> نشط</label>' +
          '<button class="btn btn-primary" data-save type="button"' + (editable ? '' : ' disabled style="opacity:.5"') + '>حفظ</button>' +
        '</div>' +
        '<div class="perm-grid">' + permGrid(r.permissions, !editable) + '</div>' +
        '<p class="status" data-status></p>' +
      '</div>';
    }).join('');
  }

  function bindAccessRows() {
    document.querySelectorAll('#moderatorsList [data-save]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var row = btn.closest('.mod-row');
        var target = row.dataset.user;
        var role = row.querySelector('.mod-role').value;
        var active = row.querySelector('.mod-active-box').checked;
        var perms = [].map.call(row.querySelectorAll('.perm-grid input:checked'), function (i) { return i.value; });
        var st = row.querySelector('[data-status]');
        st.className = 'status';
        st.textContent = 'جارٍ الحفظ…';
        var wasActive = row.dataset.active !== '0';
        window.Auth.setAccess(target, role, perms, active).then(function () {
          /* الإيقاف لا يكتمل بتحديث الملف: الجلسة القائمة تبقى صالحة حتى
             يُبلَّغ Auth. نستدعي الدالة فقط عند تغيّر الحالة فعلًا. */
          if (active === wasActive) {
            st.className = 'status ok';
            st.textContent = 'تم الحفظ في قاعدة البيانات.';
            return null;
          }
          return window.Auth.setUserStatus(target, active).then(function () {
            row.dataset.active = active ? '1' : '0';
            st.className = 'status ok';
            st.textContent = active
              ? 'تم رفع الإيقاف: الملف والدخول معًا.'
              : 'تم الإيقاف: الملف والدخول معًا.';
          }).catch(function (err) {
            row.dataset.active = active ? '1' : '0';
            st.className = 'status err';
            st.textContent = 'تحدّث الملف، لكن الدخول لم يُضبط: ' + err.message;
          });
        }).catch(function (err) {
          st.className = 'status err';
          st.textContent = 'فشل الحفظ: ' + err.message;
        });
      });
    });
  }

  function refreshModerators() {
    var box = $('moderatorsList');
    if (!box) return;
    var configured = !!(window.Auth && window.Auth.configured());
    var signedIn = !!authState.session;
    var isOwner = signedIn && authState.profile && authState.profile.role === 'owner';

    if (!configured) { box.innerHTML = ''; setStatus('moderatorsStatus', 'إدارة الوصول تحتاج اتصال Supabase أولاً.'); return; }
    if (!signedIn) {
      box.innerHTML = '';
      setStatus('moderatorsStatus', 'سجّل الدخول لعرض الحسابات. القائمة يحددها جدول profiles وسياسات RLS، لا هذه الصفحة.');
      return;
    }
    setStatus('moderatorsStatus', 'جارٍ تحميل الحسابات…');
    window.Auth.listProfiles().then(function (rows) {
      box.innerHTML = renderAccessRows(rows, isOwner);
      bindAccessRows();
      var notes = [];
      if (!isOwner) notes.push('أنت لست المالك: العرض للقراءة فقط، وأي حفظ يرفضه القاعدة.');
      if (rows.length <= 1) notes.push('يوجد حساب واحد فقط في القاعدة الآن، فلم نتحقق من ظهور حسابات أخرى — الاختبار الحقيقي يحتاج حساباً ثانياً.');
      setStatus('moderatorsStatus', notes.join(' '), isOwner && rows.length > 1 ? '' : '');
    }).catch(function (err) {
      box.innerHTML = '';
      setStatus('moderatorsStatus', 'تعذّر تحميل الحسابات: ' + err.message, 'err');
    });
  }

  function initModerators() {
    refreshModerators();
  }


  /* ---------- مراجعة التعليقات ---------- */
  var cmtState = { filter: 'all', busy: false };

  function canModerateComments() {
    var p = authState.profile || {};
    if (p.role === 'owner' || p.role === 'admin') return true;
    return (p.permissions || []).indexOf('comments.moderate') > -1;
  }

  function cmtWhen(iso) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn',
        { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
        .format(new Date(iso));
    } catch (e) { return ''; }
  }

  function statusLabel(st) {
    return st === 'approved' ? 'معتمد' : st === 'rejected' ? 'مرفوض' : 'قيد المراجعة';
  }

  function renderComments(rows) {
    var box = $('cmtList');
    if (!rows.length) {
      box.innerHTML = '<p class="hint">لا تعليقات في هذا التصنيف.</p>';
      return;
    }
    var editable = canModerateComments();
    box.innerHTML = rows.map(function (c) {
      var name = (c.profiles && c.profiles.display_name) || 'قارئ';
      return '<div class="cmt-row" data-id="' + esc(c.id) + '">' +
        '<div class="cmt-meta">' +
          '<strong>' + esc(name) + '</strong>' +
          '<span class="cmt-loc">' + esc(c.novel_slug) + ' · ' + (c.scope === 'novel' ? 'تعليق على الرواية' : 'الفصل ' + esc(c.chapter_id)) + '</span>' +
          '<span class="cmt-status cmt-' + esc(c.status) + '">' + statusLabel(c.status) + '</span>' +
          '<span class="cmt-date">' + cmtWhen(c.created_at) + '</span>' +
        '</div>' +
        '<p class="cmt-body">' + esc(c.body) + '</p>' +
        '<div class="cmt-actions">' +
          '<button class="btn btn-primary" data-act="approve" type="button"' + (editable ? '' : ' disabled') + '>اعتماد</button>' +
          '<button class="btn btn-ghost" data-act="reject" type="button"' + (editable ? '' : ' disabled') + '>رفض</button>' +
          '<button class="btn btn-danger" data-act="delete" type="button"' + (editable ? '' : ' disabled') + '>حذف</button>' +
          '<span class="status" data-row-status></span>' +
        '</div>' +
      '</div>';
    }).join('');
    bindCommentRows();
  }

  function bindCommentRows() {
    document.querySelectorAll('#cmtList [data-act]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (cmtState.busy) return;
        var row = btn.closest('.cmt-row');
        var id = row.dataset.id;
        var act = btn.dataset.act;
        var st = row.querySelector('[data-row-status]');
        if (act === 'delete' && !confirm('حذف التعليق نهائياً من قاعدة البيانات؟')) return;
        cmtState.busy = true;
        st.className = 'status';
        st.textContent = 'جارٍ التنفيذ…';
        window.Auth.client().then(function (c) {
          if (act === 'delete') return c.from('comments').delete().eq('id', id);
          var patch = { status: act === 'approve' ? 'approved' : 'rejected' };
          if (act === 'approve') {
            patch.approved_at = new Date().toISOString();
            patch.approved_by = authState.session.user.id;
          } else {
            patch.approved_at = null;
            patch.approved_by = null;
          }
          return c.from('comments').update(patch).eq('id', id).select('id');
        }).then(function (res) {
          if (res.error) throw new Error(res.error.message);
          if (Array.isArray(res.data) && res.data.length === 0) {
            throw new Error('لم يتغيّر أي صف — القاعدة رفضت العملية (تحتاج صلاحية comments.moderate).');
          }
          return refreshComments();
        }).catch(function (err) {
          st.className = 'status err';
          st.textContent = 'فشل: ' + err.message;
        }).then(function () { cmtState.busy = false; });
      });
    });
  }

  function refreshComments() {
    var box = $('cmtList');
    if (!box) return;
    var configured = !!(window.Auth && window.Auth.configured());
    if (!configured) { box.innerHTML = ''; setStatus('cmtStatus', 'مراجعة التعليقات تحتاج اتصال Supabase أولاً.'); return; }
    if (!authState.session) { box.innerHTML = ''; setStatus('cmtStatus', 'سجّل الدخول لعرض التعليقات.'); return; }
    setStatus('cmtStatus', 'جارٍ تحميل التعليقات…');
    window.Auth.client().then(function (c) {
      var q = c.from('comments')
        .select('id, novel_slug, scope, chapter_id, body, status, created_at, profiles!comments_user_id_fkey(display_name)')
        .order('created_at', { ascending: false })
        .limit(100);
      if (cmtState.filter !== 'all') q = q.eq('status', cmtState.filter);
      return q;
    }).then(function (res) {
      if (res.error) {
        var m = res.error.message || '';
        if (/does not exist|schema cache|42P01|PGRST205/i.test(m)) {
          $('cmtList').innerHTML = '';
          setStatus('cmtStatus', 'جدول التعليقات غير موجود في المشروع بعد. نفّذ supabase/comments.sql في SQL Editor ثم أعد التحميل.', 'err');
          return;
        }
        throw new Error(m);
      }
      var rows = res.data || [];
      renderComments(rows);
      var notes = ['عدد الصفوف: ' + rows.length];
      if (!canModerateComments()) notes.push('حسابك لا يملك comments.moderate — القاعدة سترفض أي تغيير.');
      if (!rows.length) notes.push(cmtState.filter === 'all' ? 'لا توجد تعليقات بعد.' : 'لا تعليقات بهذه الحالة.');
      setStatus('cmtStatus', notes.join(' · '));
    }).catch(function (err) {
      $('cmtList').innerHTML = '';
      setStatus('cmtStatus', 'تعذّر تحميل التعليقات: ' + err.message, 'err');
    });
  }

  function initComments() {
    var filters = $('cmtFilters');
    if (filters) {
      filters.addEventListener('click', function (e) {
        var b = e.target.closest('[data-filter]');
        if (!b) return;
        cmtState.filter = b.dataset.filter;
        filters.querySelectorAll('[data-filter]').forEach(function (x) {
          x.classList.toggle('is-active', x === b);
        });
        refreshComments();
      });
    }
    refreshComments();
  }


  /* ---------- مزامنة كتالوج الفصول مع القاعدة (اختيارية وغير معطِّلة) ----------
     الكتالوج هو ما يسمح للقاعدة برفض قراءات لفصول غير موجودة.
     لو لم تكن جلسة Supabase متاحة نكمل بدون مزامنة. */
  /* معرّف الفصل في القاعدة بلا أصفار بادئة: 001.md ← 1 */
  function chapterIdFromFile(file) {
    var raw = String(file || '').replace(/\.[^.]+$/, '');
    return raw.replace(/^0+(?=\d)/, '');
  }

  /* كتابة الكتالوج بجلسة المستخدم نفسه: سياسة القاعدة تسمح للموظفين فقط.
     ترجع { ok } حتى يقول المنادي بصراحة إن الحفظ نجح لكن الفهرسة لم تتم،
     بدل أن يبدو الأمران ناجحين. */
  function syncCatalog(slug, chapterId, present) {
    if (!window.Auth || !window.Auth.configured()) {
      return Promise.resolve({ ok: false, error: 'لا اتصال بقاعدة البيانات.' });
    }
    return window.Auth.getSession().then(function (session) {
      if (!session) return { ok: false, error: 'لا جلسة دخول.' };
      return window.Auth.client().then(function (c) {
        if (present) {
          return c.from('chapter_catalog').upsert(
            { novel_slug: slug, chapter_id: String(chapterId) },
            { onConflict: 'novel_slug,chapter_id' }
          );
        }
        return c.from('chapter_catalog').delete()
          .eq('novel_slug', slug).eq('chapter_id', String(chapterId));
      }).then(function (res) {
        if (res && res.error) return { ok: false, error: res.error.message };
        return { ok: true };
      });
    }).catch(function (err) {
      return { ok: false, error: (err && err.message) || String(err) };
    });
  }

  function catalogNote(base, res) {
    if (res && res.ok) return base;
    return base + ' لكن لم تُحدَّث فهرسة الفصل للإحصاءات' +
      (res && res.error ? ' (' + res.error + ')' : '') + '.';
  }

  /* مطابقة الكتالوج مع الملفات فعليًا عند فتح اللوحة: أي فصل موجود في
     المستودع وغير مسجّل يُضاف، حتى لو أُضيف بتعديل مباشر لا من اللوحة.
     لا نحذف هنا؛ الحذف له مساراته الصريحة. */
  function reconcileCatalog() {
    if (!state.novels || !state.novels.length) return Promise.resolve();
    return state.novels.reduce(function (chain, n) {
      return chain.then(function () {
        return listDir(NOVELS_DIR + '/' + n.slug + '/chapters').then(function (items) {
          var ids = items.filter(function (i) { return i.type === 'file' && /\.md$/.test(i.name); })
            .map(function (i) { return chapterIdFromFile(i.name); });
          if (!ids.length) return null;
          return window.Auth.client().then(function (c) {
            return c.from('chapter_catalog').select('chapter_id').eq('novel_slug', n.slug);
          }).then(function (res) {
            if (res.error) return null;
            var have = {};
            (res.data || []).forEach(function (r) { have[r.chapter_id] = 1; });
            var missing = ids.filter(function (id) { return !have[id]; });
            if (!missing.length) return null;
            return window.Auth.client().then(function (c) {
              return c.from('chapter_catalog').upsert(
                missing.map(function (id) { return { novel_slug: n.slug, chapter_id: id }; }),
                { onConflict: 'novel_slug,chapter_id' }
              );
            }).then(function (r2) {
              if (r2 && r2.error && window.console) {
                console.warn('[catalog] تعذّر إضافة فصول', n.slug, r2.error.message);
              }
            });
          });
        }).catch(function () { return null; });
      });
    }, Promise.resolve());
  }

  /* ---------- منح الألقاب والشارات ---------- */
  var grantState = { users: [], current: null };

  function grantKindLabel(k) { return k === 'title' ? 'لقب' : 'شارة'; }
  function grantSourceLabel(s) {
    return s === 'support' ? 'دعم مالي' : (s === 'role' ? 'دور' : 'إداري');
  }

  function refreshGrantUsers() {
    var sel = $('grantUser');
    if (!sel) return;
    if (!authState.session) { sel.innerHTML = '<option value="">سجّل الدخول أولًا</option>'; return; }
    window.Auth.listProfiles().then(function (rows) {
      grantState.users = rows || [];
      sel.innerHTML = rows.map(function (r) {
        return '<option value="' + esc(r.id) + '">' + esc(r.display_name || r.email || r.id) + '</option>';
      }).join('') || '<option value="">لا مستخدمون</option>';
      grantState.current = sel.value || null;
      refreshGrantList();
    }).catch(function (err) {
      sel.innerHTML = '<option value="">تعذّر التحميل</option>';
      setStatus('grantStatus', 'تعذّر تحميل المستخدمين: ' + err.message, 'err');
    });
  }

  function refreshGrantList() {
    var box = $('grantList');
    if (!box) return;
    if (!grantState.current) { box.innerHTML = '<p class="hint">اختر مستخدمًا لعرض ألقابه وشاراته.</p>'; return; }
    window.Auth.client().then(function (c) {
      return c.from('profile_grants')
        .select('kind, key, label, source, granted_at')
        .eq('user_id', grantState.current)
        .order('granted_at', { ascending: true });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      var rows = res.data || [];
      if (!rows.length) { box.innerHTML = '<p class="hint">لا شيء ممنوح لهذا المستخدم.</p>'; return; }
      box.innerHTML = rows.map(function (r) {
        return '<div class="grant-item"><span class="grant-kind">' + grantKindLabel(r.kind) + '</span>' +
          '<strong>' + esc(r.label) + '</strong>' +
          '<span class="grant-src">' + grantSourceLabel(r.source) + '</span>' +
          '<button class="btn btn-danger" data-revoke="' + esc(r.kind) + '|' + esc(r.key) + '" type="button">إلغاء</button></div>';
      }).join('');
      box.querySelectorAll('[data-revoke]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var parts = btn.dataset.revoke.split('|');
          setStatus('grantStatus', 'جارٍ الإلغاء…');
          window.Auth.client().then(function (c) {
            return c.rpc('revoke_badge', { target: grantState.current, gkind: parts[0], gkey: parts[1] });
          }).then(function (res) {
            if (res.error) throw new Error(res.error.message);
            setStatus('grantStatus', 'تم الإلغاء.', 'ok');
            refreshGrantList();
          }).catch(function (err) { setStatus('grantStatus', 'تعذّر الإلغاء: ' + err.message, 'err'); });
        });
      });
    }).catch(function (err) {
      box.innerHTML = '<p class="hint">تعذّر تحميل الألقاب: ' + esc(err.message) + '</p>';
    });
  }

  function doGrant() {
    if (!grantState.current) { setStatus('grantStatus', 'اختر مستخدمًا.', 'err'); return; }
    var label = $('grantLabel').value.trim();
    var key = $('grantKey').value.trim();
    if (!label) { setStatus('grantStatus', 'اكتب اسم اللقب أو الشارة.', 'err'); return; }
    if (!key) {
      key = 'g-' + Date.now().toString(36);
      $('grantKey').value = key;
    }
    setStatus('grantStatus', 'جارٍ المنح…');
    window.Auth.client().then(function (c) {
      return c.rpc('grant_badge', {
        target: grantState.current,
        gkind: $('grantKind').value,
        gkey: key,
        glabel: label,
        gsource: $('grantSource').value
      });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      setStatus('grantStatus', 'تم المنح.', 'ok');
      $('grantLabel').value = '';
      $('grantKey').value = '';
      refreshGrantList();
    }).catch(function (err) {
      setStatus('grantStatus', 'تعذّر المنح: ' + err.message, 'err');
    });
  }

  function initGrants() {
    var sel = $('grantUser');
    if (!sel) return;
    sel.addEventListener('change', function () {
      grantState.current = sel.value;
      refreshGrantList();
    });
    var btn = $('grantBtn');
    if (btn) btn.addEventListener('click', doGrant);
    refreshGrantUsers();
  }


  /* ---------- البلاغات ---------- */
  var reportState = { status: 'open', type: 'all', busy: false };

  var REASON_LABELS = {
    spam: 'سبام/إعلان', abuse: 'إساءة أو بذيء', copyright: 'حقوق نشر',
    broken: 'ناقص أو خاطئ', other: 'آخر'
  };
  var TYPE_LABELS = { novel: 'رواية', chapter: 'فصل', comment: 'تعليق', donation: 'تبرع' };

  function reportLink(type, itemId) {
    if (type === 'novel') return 'novel/?n=' + encodeURIComponent(itemId);
    if (type === 'chapter') {
      var p = String(itemId).split('|');
      return 'reader/?n=' + encodeURIComponent(p[0] || '') + '&c=' + encodeURIComponent(p[1] || '');
    }
    return '';
  }

  function renderReports(rows) {
    var box = $('reportsList');
    if (!rows.length) { box.innerHTML = '<p class="hint">لا بلاغات في هذا التصنيف.</p>'; return; }
    box.innerHTML = rows.map(function (r) {
      var who = (r.profiles && (r.profiles.display_name || r.profiles.email)) || r.user_id;
      var link = reportLink(r.item_type, r.item_id);
      return '<div class="report-row" data-id="' + esc(r.id) + '">' +
        '<div class="report-meta">' +
          '<span class="report-type">' + esc(TYPE_LABELS[r.item_type] || r.item_type) + '</span>' +
          '<span class="report-reason">' + esc(REASON_LABELS[r.reason] || r.reason) + '</span>' +
          '<span class="report-item" dir="ltr">' + esc(r.item_id) + '</span>' +
          '<span class="report-status report-' + esc(r.status) + '">' +
            (r.status === 'open' ? 'مفتوح' : r.status === 'resolved' ? 'تم الحل' : 'تم التجاهل') + '</span>' +
        '</div>' +
        (r.note ? '<p class="report-note">' + esc(r.note) + '</p>' : '') +
        '<div class="report-foot">' +
          '<span class="report-who">أبلغ: ' + esc(who) + '</span>' +
          (link ? '<a class="btn btn-ghost" href="' + link + '" target="_blank" rel="noopener">افتح العنصر</a>' : '') +
          '<button class="btn btn-primary" data-ract="resolved" type="button">تم الحل</button>' +
          '<button class="btn btn-ghost" data-ract="dismissed" type="button">تجاهل</button>' +
          '<button class="btn btn-ghost" data-rdel type="button">حذف</button>' +
          '<span class="status" data-row-status></span>' +
        '</div>' +
      '</div>';
    }).join('');
    bindReports();
  }

  function bindReports() {
    /* الحذف نهائي: ضغطتان، والثانية هي التأكيد. القاعدة ترفض غير المالك/المدير/المشرف. */
    document.querySelectorAll('#reportsList [data-rdel]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (reportState.busy) return;
        var row = btn.closest('.report-row');
        var st = row.querySelector('[data-row-status]');
        if (btn.getAttribute('data-armed') !== '1') {
          btn.setAttribute('data-armed', '1');
          btn.textContent = 'تأكيد الحذف؟';
          st.className = 'status';
          st.textContent = 'الحذف نهائي. اضغط مرة أخرى للتأكيد.';
          return;
        }
        reportState.busy = true;
        st.className = 'status';
        st.textContent = 'جارٍ الحذف…';
        window.Auth.client().then(function (c) {
          return c.from('reports').delete().eq('id', row.dataset.id).select('id');
        }).then(function (res) {
          if (res.error) throw new Error(res.error.message);
          if (!Array.isArray(res.data) || res.data.length === 0) throw new Error('لم يُحذف أي صف — القاعدة رفضت العملية.');
          return refreshReports();
        }).catch(function (err) {
          st.className = 'status err';
          st.textContent = 'فشل الحذف: ' + err.message;
          btn.removeAttribute('data-armed');
          btn.textContent = 'حذف';
        }).then(function () { reportState.busy = false; });
      });
    });

    document.querySelectorAll('#reportsList [data-ract]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (reportState.busy) return;
        var row = btn.closest('.report-row');
        var st = row.querySelector('[data-row-status]');
        reportState.busy = true;
        st.className = 'status';
        st.textContent = 'جارٍ التنفيذ…';
        window.Auth.client().then(function (c) {
          return c.from('reports')
            .update({ status: btn.dataset.ract, resolved_by: authState.session.user.id, resolved_at: new Date().toISOString() })
            .eq('id', row.dataset.id).select('id');
        }).then(function (res) {
          if (res.error) throw new Error(res.error.message);
          if (Array.isArray(res.data) && res.data.length === 0) throw new Error('لم يتغيّر أي صف — القاعدة رفضت العملية.');
          return refreshReports();
        }).catch(function (err) {
          st.className = 'status err';
          st.textContent = 'فشل: ' + err.message;
        }).then(function () { reportState.busy = false; });
      });
    });
  }

  function refreshReports() {
    var box = $('reportsList');
    if (!box) return;
    if (!window.Auth || !window.Auth.configured()) { box.innerHTML = ''; setStatus('reportsStatus', 'يحتاج اتصال Supabase.'); return; }
    if (!authState.session) { box.innerHTML = ''; setStatus('reportsStatus', 'سجّل الدخول لعرض البلاغات.'); return; }
    setStatus('reportsStatus', 'جارٍ التحميل…');
    var client = null;
    window.Auth.client().then(function (c) {
      client = c;
      var q = c.from('reports')
        .select('id, item_type, item_id, reason, note, status, created_at, user_id')
        .order('created_at', { ascending: false })
        .limit(100);
      if (reportState.status !== 'all') q = q.eq('status', reportState.status);
      if (reportState.type !== 'all') q = q.eq('item_type', reportState.type);
      return q;
    }).then(function (res) {
      if (res.error) return res;
      // خطوة ثانية: أسماء المُبلِّغين (لا نعتمد على embed قد يفشل)
      var rows = res.data || [];
      var ids = rows.map(function (r) { return r.user_id; }).filter(Boolean);
      var uniq = ids.filter(function (v, i) { return ids.indexOf(v) === i; });
      if (!uniq.length) return res;
      return client.from('profiles').select('id, display_name, email').in('id', uniq).then(function (p) {
        if (!p.error && p.data) {
          var byId = {};
          p.data.forEach(function (u) { byId[u.id] = u; });
          rows.forEach(function (r) { r.profiles = byId[r.user_id] || null; });
        }
        return res;
      });
    }).then(function (res) {
      if (res.error) {
        var m = res.error.message || '';
        if (/does not exist|schema cache|42P01|PGRST205/i.test(m)) {
          box.innerHTML = '';
          setStatus('reportsStatus', 'جدول البلاغات غير موجود بعد. نفّذ supabase/reports.sql.', 'err');
          return;
        }
        throw new Error(m);
      }
      renderReports(res.data || []);
      setStatus('reportsStatus', 'عدد البلاغات: ' + (res.data || []).length);
    }).catch(function (err) {
      box.innerHTML = '';
      setStatus('reportsStatus', 'تعذّر التحميل: ' + err.message, 'err');
    });
  }

  function initReports() {
    var f = $('reportFilters');
    if (f) f.addEventListener('click', function (e) {
      var b = e.target.closest('[data-rstatus]');
      if (!b) return;
      reportState.status = b.dataset.rstatus;
      f.querySelectorAll('[data-rstatus]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      refreshReports();
    });
    var t = $('reportTypeFilters');
    if (t) t.addEventListener('click', function (e) {
      var b = e.target.closest('[data-rtype]');
      if (!b) return;
      reportState.type = b.dataset.rtype;
      t.querySelectorAll('[data-rtype]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      refreshReports();
    });
    refreshReports();
  }

  /* ---------- ربط الأحداث ---------- */
  document.addEventListener('DOMContentLoaded', function () {
    initTabs();
    initAuth();
    initModerators();
    initComments();
    initGrants();
    initReports();
    loadConfigForm();

    $('saveCfg').addEventListener('click', function () {
      var c = {
        owner: $('cfgOwner').value.trim(),
        repo: $('cfgRepo').value.trim(),
        branch: $('cfgBranch').value.trim() || 'main',
        token: $('cfgToken').value.trim() || cfg().token || ''
      };
      saveCfg(c);
      renderMode();
      setStatus('cfgStatus', 'جارٍ اختبار الاتصال…');
      testConnection()
        .then(function (who) {
          setStatus('cfgStatus', 'متصل: ' + who, 'ok');
          return loadNovels();
        })
        .catch(function (err) { setStatus('cfgStatus', 'تعذّر الاتصال: ' + err.message, 'err'); });
    });

    if ($('clearToken')) {
      $('clearToken').addEventListener('click', function () {
        clearToken();
        renderMode();
        setStatus('cfgStatus', 'تم مسح التوكن من هذه الجلسة.', 'ok');
      });
    }

    if ($('ceGrant')) $('ceGrant').addEventListener('click', function () { setContentEditor(true); });
    if ($('ceRevoke')) $('ceRevoke').addEventListener('click', function () { setContentEditor(false); });
    if ($('ceUser')) $('ceUser').addEventListener('focus', refreshEditorUsers, { once: true });

    if ($('addCategoryBtn')) $('addCategoryBtn').addEventListener('click', addCategory);
    bindCoverUpload();

    var dlg = $('adminModal');
    if (dlg) {
      var form = $('adminModalForm');
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (modalState.busy || !modalState.onSubmit) return;
        modalState.busy = true;
        try { modalState.onSubmit(); } finally { modalState.busy = false; }
      });
      $('adminModalClose').addEventListener('click', closeModal);
      $('adminModalCancel').addEventListener('click', closeModal);
    }

    if ($('retryNovelsBtn')) {
      $('retryNovelsBtn').addEventListener('click', function () {
        refreshContentPermission().then(function () { return loadNovels(); });
      });
    }

    $('newNovelBtn').addEventListener('click', newNovel);
    $('saveNovelBtn').addEventListener('click', saveNovel);
    $('deleteNovelBtn').addEventListener('click', deleteNovel);
    $('manageChaptersBtn').addEventListener('click', function () { openChapters(state.current.slug); });
    $('closeNovelEditor').addEventListener('click', function () { $('novelEditor').hidden = true; });
    $('newChapterBtn').addEventListener('click', newChapter);
    $('saveChapterBtn').addEventListener('click', saveChapter);
    $('deleteChapterBtn').addEventListener('click', deleteChapter);
    $('closeChapterEditor').addEventListener('click', function () { $('chapterEditor').hidden = true; });

    if (ready()) {
      setStatus('cfgStatus', 'جارٍ الاتصال…');
      testConnection()
        .then(function (who) { setStatus('cfgStatus', 'متصل: ' + who, 'ok'); return loadNovels(); })
        .then(function () { return reconcileCatalog(); })
        .catch(function (err) { setStatus('cfgStatus', 'تعذّر الاتصال: ' + err.message, 'err'); });
    }
  });

  /* ---------- قسم الدعم: المالك وحده يكتب ---------- */
  var donationsState = { row: null, available: null };

  function linksToText(list) {
    return (list || []).map(function (l) { return (l.label || '') + ' | ' + (l.value || l.url || ''); }).join('\n');
  }

  /* طرق الدفع: سطر لكل طريقة بالشكل «الاسم | القيمة».
     القيمة قد تكون رابطًا أو رقمًا يُنسخ (محفظة، تحويل بنكي)، فلم نعد نرفض غير الروابط. */
  function textToLinks(text) {
    var out = [];
    String(text || '').split('\n').forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var i = t.indexOf('|');
      var label = i > -1 ? t.slice(0, i).trim() : '';
      var value = (i > -1 ? t.slice(i + 1) : t).trim();
      if (!value) return;
      var row = { label: label || value, value: value };
      if (/^https?:\/\//i.test(value) || /^mailto:/i.test(value)) row.url = value;
      out.push(row);
    });
    return out;
  }

  function setDonationStatus(msg, kind) {
    var el = $('donationsStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  /* نطاق الدعم: donations للموقع، donations:novel:<slug>، donations:chapter:<slug>:<chapter> */
  function donationScopeKey() {
    var kind = (($('scopeKind') || {}).value) || 'site';
    var slug = (($('scopeNovel') || {}).value) || '';
    var ch = (($('scopeChapter') || {}).value) || '';
    if (kind === 'novel') return slug ? 'donations:novel:' + slug : '';
    if (kind === 'chapter') return (slug && ch) ? 'donations:chapter:' + slug + ':' + ch : '';
    return 'donations';
  }

  function syncScopeUi() {
    var kind = (($('scopeKind') || {}).value) || 'site';
    var nw = $('scopeNovelWrap'), cw = $('scopeChapterWrap'), hint = $('scopeKeyHint');
    if (nw) nw.hidden = kind === 'site';
    if (cw) cw.hidden = kind !== 'chapter';
    var key = donationScopeKey();
    if (hint) hint.textContent = key || 'اختر رواية' + (kind === 'chapter' ? ' ورقم الفصل' : '');
  }

  function initScopePicker() {
    var kind = $('scopeKind');
    if (!kind) return;
    window.App.loadLibrary().then(function (lib) {
      var sel = $('scopeNovel');
      if (!sel) return;
      sel.innerHTML = ((lib && lib.novels) || []).map(function (n) {
        return '<option value="' + esc(n.slug) + '">' + esc(n.title) + '</option>';
      }).join('');
      syncScopeUi();
    }).catch(function () {});
    ['scopeKind', 'scopeNovel', 'scopeChapter'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('change', function () { syncScopeUi(); loadDonations(); });
    });
    syncScopeUi();
  }

  function loadDonations() {
    if (!ready()) return;
    setDonationStatus('جارٍ التحميل…');
    window.Auth.client().then(function (c) {
      return c.from('site_sections').select('key, title, body, links, is_published').eq('key', donationScopeKey()).maybeSingle();
    }).then(function (res) {
      if (res.error) {
        donationsState.available = false;
        var miss = $('donationsMissing');
        if (miss) miss.hidden = false;
        setDonationStatus('تعذّر التحميل: ' + res.error.message, 'err');
        return;
      }
      donationsState.available = true;
      var miss = $('donationsMissing');
      if (miss) miss.hidden = true;
      var row = res.data || { key: 'donations', title: '', body: '', links: [], is_published: false };
      donationsState.row = row;
      $('donationTitle').value = row.title || '';
      $('donationBody').value = row.body || '';
      $('donationLinks').value = linksToText(row.links);
      $('donationPublished').checked = !!row.is_published;
      setDonationStatus(row.key && row.title ? '' : 'لا يوجد صف بعد؛ الحفظ ينشئه.', row.key && row.title ? '' : 'ok');
    }).catch(function (err) {
      setDonationStatus('تعذّر التحميل: ' + (err && err.message ? err.message : 'خطأ'), 'err');
    });
  }

  function saveDonations() {
    if (!ready()) return;
    var btn = $('saveDonationsBtn');
    var scopeKey = donationScopeKey();
    if (!scopeKey) { setDonationStatus('اختر رواية (وفصلًا إن كان النطاق فصلًا) قبل الحفظ.', 'err'); return; }
    var payload = {
      key: scopeKey,
      title: $('donationTitle').value.trim(),
      body: $('donationBody').value.trim(),
      links: textToLinks($('donationLinks').value),
      is_published: !!$('donationPublished').checked
    };
    if (!payload.title) { setDonationStatus('اكتب عنوانًا للقسم.', 'err'); return; }
    if (payload.is_published && !payload.body && !payload.links.length) {
      setDonationStatus('لا يمكن النشر بلا نص ولا روابط.', 'err');
      return;
    }
    if (authState.session && authState.session.user) payload.updated_by = authState.session.user.id;
    btn.disabled = true;
    setDonationStatus('جارٍ الحفظ…');
    window.Auth.client().then(function (c) {
      /* الصف موجود أصلًا: نحدّثه، وإن لم يوجد ننشئه. updated_at يضبطه مشغّل في القاعدة. */
      return c.from('site_sections').update(payload).eq('key', donationScopeKey()).select('key, title, is_published')
        .then(function (res) {
          if (res.error) throw res.error;
          if (res.data && res.data.length) return res;
          return c.from('site_sections').insert(payload).select('key, title, is_published');
        });
    }).then(function (res) {
      if (res.error) throw res.error;
      setDonationStatus(payload.is_published ? 'تم الحفظ والنشر.' : 'تم الحفظ، والقسم مخفي عن القرّاء حتى تنشره.', 'ok');
    }).catch(function (err) {
      var msg = err && err.message ? err.message : 'خطأ غير معروف';
      if (/relation .* does not exist|schema cache/i.test(msg)) {
        var miss = $('donationsMissing'); if (miss) miss.hidden = false;
        setDonationStatus('جدول site_sections غير موجود بعد.', 'err');
      } else if (/row-level security|permission denied/i.test(msg)) {
        setDonationStatus('القاعدة رفضت الحفظ: الكتابة للمالك وحده.', 'err');
      } else {
        setDonationStatus('تعذّر الحفظ: ' + msg, 'err');
      }
    }).then(function () { btn.disabled = false; });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var b = $('saveDonationsBtn');
    if (b) b.addEventListener('click', saveDonations);
  });

  /* ---------- طلبات النشر والترجمة والروايات ---------- */
  var reqState = { status: 'pending', busy: false };
  var REQ_KINDS = { publisher: 'نشر', translator: 'ترجمة', novel: 'طلب رواية' };
  var REQ_STATUS = { pending: 'قيد المراجعة', accepted: 'مقبول', rejected: 'مرفوض' };

  function reqField(label, value) {
    if (value === null || value === undefined || value === '') return '';
    return '<div class="req-row"><span>' + esc(label) + '</span><strong>' + esc(String(value)) + '</strong></div>';
  }

  /* حذف الطلبات: المالك، أو من يملك submissions.delete */
  function canDeleteRequests() {
    var p = authState.profile || {};
    if (p.role === 'owner') return true;
    return (p.permissions || []).indexOf('submissions.delete') > -1;
  }

  function loadRequests() {
    if (!window.Auth || !window.Auth.client) return;
    setStatus('reqPanelStatus', 'جارٍ التحميل…');
    var q = window.Auth.client().then(function (c) {
      var base = c.from('content_requests').select('*').order('created_at', { ascending: false });
      return reqState.status === 'all' ? base : base.eq('status', reqState.status);
    });
    q.then(function (res) {
      if (res.error) { setStatus('reqPanelStatus', 'تعذّر التحميل: ' + res.error.message, 'err'); return; }
      var rows = res.data || [];
      setStatus('reqPanelStatus', 'عدد الطلبات: ' + rows.length);
      var box = $('reqList');
      if (!rows.length) { box.innerHTML = '<p class="hint">لا طلبات في هذا التصنيف.</p>'; return; }
      box.innerHTML = rows.map(function (r) {
        return '<div class="report-row" data-id="' + esc(r.id) + '">' +
          '<div class="report-meta">' +
            '<span class="report-type">' + esc(REQ_KINDS[r.kind] || r.kind) + '</span>' +
            '<span class="report-status">' + esc(REQ_STATUS[r.status] || r.status) + '</span>' +
            '<span class="report-item" dir="ltr">' + esc((r.created_at || '').slice(0, 10)) + '</span>' +
          '</div>' +
          reqField('الاسم', r.full_name) +
          reqField('التواصل', r.contact) +
          reqField('الرواية', r.novel_title) +
          reqField('المؤلف', r.novel_author) +
          reqField('على مواقع عربية', r.on_other_arabic_sites ? 'نعم' : 'لا') +
          reqField('الرابط', r.source_url) +
          reqField('مترجمة للإنجليزية', r.translated_to_english ? 'نعم' : 'لا') +
          reqField('الاسم الإنجليزي', r.english_title) +
          reqField('عدد الفصول', r.chapter_count) +
          reqField('الوصف', r.description) +
          reqField('ملاحظات', r.notes) +
          '<div class="report-foot">' +
            (r.status === 'pending'
              ? '<button class="btn btn-primary" data-ract="accepted" type="button">قبول</button>' +
                '<button class="btn btn-ghost" data-ract="rejected" type="button">رفض</button>'
              : '') +
            (canDeleteRequests()
              ? '<button class="btn btn-ghost" data-rdel="1" type="button">حذف الطلب</button>'
              : '') +
            '<span class="status" data-row-status></span>' +
          '</div>' +
        '</div>';
      }).join('');
      box.querySelectorAll('[data-rdel]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var row = btn.closest('.report-row');
          var st = row.querySelector('[data-row-status]');
          if (!window.confirm('حذف هذا الطلب نهائيًا؟ لا يمكن التراجع.')) return;
          if (reqState.busy) return;
          reqState.busy = true;
          st.className = 'status'; st.textContent = 'جارٍ الحذف…';
          window.Auth.client().then(function (c) {
            return c.from('content_requests').delete().eq('id', row.dataset.id).select('id');
          }).then(function (r) {
            if (r.error) throw new Error(r.error.message);
            if (!r.data || !r.data.length) throw new Error('لم يُحذف أي صف — القاعدة رفضت العملية.');
            return loadRequests();
          }).catch(function (err) {
            st.className = 'status err'; st.textContent = 'فشل: ' + err.message;
          }).then(function () { reqState.busy = false; });
        });
      });
      box.querySelectorAll('[data-ract]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (reqState.busy) return;
          var row = btn.closest('.report-row');
          var st = row.querySelector('[data-row-status]');
          reqState.busy = true;
          st.className = 'status'; st.textContent = 'جارٍ الحفظ…';
          window.Auth.client().then(function (c) {
            return c.from('content_requests')
              .update({ status: btn.dataset.ract, reviewed_by: authState.session.user.id, reviewed_at: new Date().toISOString() })
              .eq('id', row.dataset.id).select('id');
          }).then(function (r) {
            if (r.error) throw new Error(r.error.message);
            if (!r.data || !r.data.length) throw new Error('لم يتغيّر أي صف — القاعدة رفضت العملية.');
            return loadRequests();
          }).catch(function (err) {
            st.className = 'status err'; st.textContent = 'فشل: ' + err.message;
          }).then(function () { reqState.busy = false; });
        });
      });
    }).catch(function (err) { setStatus('reqPanelStatus', 'تعذّر التحميل: ' + err.message, 'err'); });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var f = $('reqFilters');
    if (f) f.addEventListener('click', function (e) {
      var b = e.target.closest('[data-rstatus]');
      if (!b) return;
      f.querySelectorAll('[data-rstatus]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      reqState.status = b.dataset.rstatus;
      loadRequests();
    });
  });

  /* ---------- الدعم والنجوم ---------- */
  var supState = { status: 'pending', board: 'global', busy: false, claimId: null };
  var supRateValue = 0;
  var SUP_STATUS = { pending: 'قيد المراجعة', confirmed: 'مؤكدة', rejected: 'مرفوضة' };
  var SUP_SCOPE = { novel: 'رواية', chapter: 'فصل', translator: 'مترجم', publishing: 'نشر', site: 'الموقع' };

  function loadSupport() {
    loadClaims();
    loadBoard();
    loadRate();
  }

  /* معدّل النجوم: يُقرأ من app_settings، وتغييره للمالك وحده في القاعدة */
  function loadRate() {
    if (!window.Auth || !window.Auth.client) return;
    window.Auth.client().then(function (c) {
      return c.from('app_settings').select('key, value').eq('key', 'support.stars_per_unit').maybeSingle();
    }).then(function (r) {
      if (r.error || !r.data) return;
      var el = $('supRate');
      if (el) el.value = r.data.value;
      supRateValue = parseInt(r.data.value, 10) || 0;
    }).catch(function () {});
  }

  function saveRate() {
    var el = $('supRate');
    var v = parseInt(el && el.value, 10);
    if (!v || v < 1) { setStatus('supRateStatus', 'اكتب رقمًا صحيحًا أكبر من صفر.', 'err'); return; }
    setStatus('supRateStatus', 'جارٍ الحفظ…');
    window.Auth.client().then(function (c) {
      return c.from('app_settings').update({ value: v, updated_by: authState.session.user.id }).eq('key', 'support.stars_per_unit').select('key, value');
    }).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      if (!r.data || !r.data.length) throw new Error('لم يتغيّر أي صف — القاعدة رفضت العملية.');
      setStatus('supRateStatus', 'حُفظ: ' + r.data[0].value + ' نجمة لكل وحدة. يسري على التسجيلات الجديدة.', 'ok');
    }).catch(function (err) { setStatus('supRateStatus', 'فشل: ' + err.message, 'err'); });
  }

  function loadClaims() {
    if (!window.Auth || !window.Auth.client) return;
    setStatus('supClaimsStatus', 'جارٍ التحميل…');
    window.Auth.client().then(function (c) {
      /* الدالة تعيد المطالبة كاملة مع الاسم والرقم المختصر والنجوم عند المعدّل */
      return c.rpc('support_claims_admin');
    }).then(function (res) {
      if (res.error) { setStatus('supClaimsStatus', 'تعذّر التحميل: ' + res.error.message, 'err'); return; }
      var rows = (res.data || []).filter(function (x) {
        return supState.status === 'all' || x.status === supState.status;
      });
      setStatus('supClaimsStatus', 'عدد المطالبات: ' + rows.length);
      paintClaims(rows);
    }).catch(function (err) { setStatus('supClaimsStatus', 'تعذّر التحميل: ' + err.message, 'err'); });
  }

  function paintClaims(rows) {
    (function () {
      var box = $('supClaims');
      if (!rows.length) { box.innerHTML = '<p class="hint">لا مطالبات في هذا التصنيف.</p>'; return; }
      box.innerHTML = rows.map(function (r) {
        return '<div class="report-row" data-claim="' + esc(r.id) + '">' +
          '<div class="report-meta">' +
            '<span class="report-type">' + esc(SUP_SCOPE[r.scope] || r.scope) + '</span>' +
            '<span class="report-status">' + esc(SUP_STATUS[r.status] || r.status) + '</span>' +
            '<span class="report-item" dir="ltr">' + esc((r.created_at || '').slice(0, 16).replace('T', ' ')) + '</span>' +
          '</div>' +
          '<div class="req-row"><span>المطالب</span><strong>' + esc(r.user_name || '—') + '</strong><strong dir="ltr">' + esc(r.user_short_id || '') + '</strong></div>' +
          '<div class="req-row"><span>المبلغ المطالب به</span><strong dir="ltr">' + esc(r.amount_claimed) + ' ' + esc(r.currency || '') + '</strong></div>' +
          '<div class="req-row"><span>النجوم عند المعدّل</span><strong>' + esc(r.stars_at_rate != null ? r.stars_at_rate : '—') + '</strong></div>' +
          (r.payment_method ? '<div class="req-row"><span>طريقة الدفع</span><strong>' + esc(r.payment_method) + '</strong></div>' : '') +
          (r.transaction_ref ? '<div class="req-row"><span>رقم العملية</span><strong dir="ltr">' + esc(r.transaction_ref) + '</strong></div>' : '') +
          (r.novel_slug ? '<div class="req-row"><span>الرواية</span><strong dir="ltr">' + esc(r.novel_slug) + '</strong></div>' : '') +
          (r.chapter_id ? '<div class="req-row"><span>الفصل</span><strong dir="ltr">' + esc(r.chapter_id) + '</strong></div>' : '') +
          (r.target_user_id ? '<div class="req-row"><span>المستفيد</span><strong dir="ltr">' + esc(r.target_user_id) + '</strong></div>' : '') +
          (r.note ? '<div class="req-row"><span>ملاحظته</span><strong>' + esc(r.note) + '</strong></div>' : '') +
          '<div class="report-foot">' +
            (r.status === 'pending'
              ? '<button class="btn btn-primary" data-claim-act="confirm" type="button">تأكيد</button>' +
                '<button class="btn btn-ghost" data-claim-act="reject" type="button">رفض</button>'
              : '') +
            '<span class="status" data-claim-status></span>' +
          '</div></div>';
      }).join('');
      box.querySelectorAll('[data-claim-act]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          if (supState.busy) return;
          var row = btn.closest('.report-row');
          var id = row.dataset.claim;
          var st = row.querySelector('[data-claim-status]');
          var claim = rows.filter(function (x) { return x.id === id; })[0] || {};
          if (btn.dataset.claimAct === 'confirm') {
            prefillRecord(claim);
            st.className = 'status ok'; st.textContent = 'املأ النموذج ثم سجّل.';
            return;
          }
          supState.busy = true;
          st.className = 'status'; st.textContent = 'جارٍ الرفض…';
          window.Auth.client().then(function (c) {
            return c.from('support_claims')
              .update({ status: 'rejected', handled_by: authState.session.user.id })
              .eq('id', id).select('id');
          }).then(function (r) {
            if (r.error) throw new Error(r.error.message);
            if (!r.data || !r.data.length) throw new Error('لم يتغيّر أي صف — القاعدة رفضت العملية.');
            return loadClaims();
          }).catch(function (err) {
            st.className = 'status err'; st.textContent = 'فشل: ' + err.message;
          }).then(function () { supState.busy = false; });
        });
      });
    })();
  }

  /* التسجيل يقرأ المطالبة نفسها: لا نطاق ولا رواية ولا مترجم يُختار هنا */
  function prefillRecord(claim) {
    var card = $('supRecordCard');
    if (!card) return;
    card.hidden = false;
    $('supSupporter').value = claim.user_id || '';
    $('supAmount').value = claim.amount_claimed || '';
    $('supNote').value = claim.note || '';
    supState.claimId = claim.id || null;
    supState.claim = claim;
    var sum = $('supClaimSummary');
    if (sum) {
      var lines = [
        'المطالب: ' + (claim.user_name || claim.user_id || '—'),
        'النطاق: ' + (SUP_SCOPE[claim.scope] || claim.scope || '—'),
        'المبلغ: ' + (claim.amount_claimed != null ? claim.amount_claimed : '—') + ' ' + (claim.currency || ''),
        'النجوم عند المعدّل: ' + (claim.stars_at_rate != null ? claim.stars_at_rate : '—')
      ];
      if (claim.novel_title || claim.novel_slug) lines.push('الرواية: ' + (claim.novel_title || claim.novel_slug));
      if (claim.chapter_id) lines.push('الفصل: ' + claim.chapter_id);
      if (claim.target_name) lines.push('المستفيد: ' + claim.target_name);
      else if (claim.target_user_id) lines.push('المستفيد: ' + claim.target_user_id);
      if (claim.chapters_requested) lines.push('فصول قادمة: ' + claim.chapters_requested);
      if (claim.payment_method) lines.push('طريقة الدفع: ' + claim.payment_method);
      if (claim.transaction_ref) lines.push('رقم العملية: ' + claim.transaction_ref);
      sum.innerHTML = lines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('');
      sum.hidden = false;
    }
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function recordSupport(claimId) {
    var st = $('supRecordStatus');
    var supporter = ($('supSupporter').value || '').trim();
    var amount = parseFloat($('supAmount').value);
    if (!supporter) { setStatus('supRecordStatus', 'معرّف الحساب الداعم مطلوب.', 'err'); return; }
    if (!amount || amount <= 0) { setStatus('supRecordStatus', 'اكتب مبلغًا صحيحًا.', 'err'); return; }
    /* القاعدة تقرأ بقية التفاصيل من المطالبة نفسها؛ نرسل ثلاثة حقول فقط */
    var payload = { supporter_id: supporter, amount: amount };
    var cid = claimId || supState.claimId;
    if (cid) payload.claim_id = cid;
    var noteText = ($('supNote').value || '').trim();
    if (noteText) payload.note = noteText;
    setStatus('supRecordStatus', 'جارٍ التسجيل…');
    window.Auth.client().then(function (c) { return c.rpc('support_record', payload); }).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      var row = Array.isArray(r.data) ? r.data[0] : r.data;
      setStatus('supRecordStatus', 'سُجّل: ' + (row && row.stars != null ? row.stars + ' نجمة' : 'تم'), 'ok');
      /* المطالبة التي جاء منها التسجيل تُغلق كمؤكدة، وإلا بقيت في القائمة للأبد */
      var claimId = supState.claimId;
      supState.claimId = null;
      if (claimId) {
        return window.Auth.client().then(function (c) {
          return c.from('support_claims').update({ status: 'confirmed', handled_by: authState.session.user.id }).eq('id', claimId);
        }).then(function () { loadBoard(); loadClaims(); });
      }
      loadBoard();
      return loadClaims();
    }).catch(function (err) { setStatus('supRecordStatus', 'فشل: ' + err.message, 'err'); });
  }

  function loadBoard() {
    if (!window.Auth || !window.Auth.client) return;
    var box = $('supBoard');
    var slugWrap = $('supBoardSlugWrap');
    if (slugWrap) slugWrap.hidden = supState.board !== 'novel';
    var fn = supState.board === 'publishing' ? 'support_leaderboard_publishing'
      : supState.board === 'novel' ? 'support_leaderboard_novel' : 'support_leaderboard';
    var args = supState.board === 'novel' ? { slug: ($('supBoardSlug').value || '').trim() } : {};
    if (supState.board === 'novel' && !args.slug) { box.innerHTML = '<p class="hint">اكتب معرّف الرواية.</p>'; return; }
    window.Auth.client().then(function (c) { return c.rpc(fn, args); }).then(function (r) {
      if (r.error) { box.innerHTML = '<p class="hint">تعذّر التحميل: ' + esc(r.error.message) + '</p>'; return; }
      var rows = r.data || [];
      if (!rows.length) { box.innerHTML = '<p class="hint">لا نجوم بعد.</p>'; return; }
      box.innerHTML = '<ul class="hist-list">' + rows.map(function (x) {
        return '<li><span class="hist-main">' + esc(x.display_name || x.supporter_id) + '</span>' +
          '<span class="hist-meta">' + esc(x.total_stars) + ' نجمة · ' + esc(x.entries) + ' مرة</span></li>';
      }).join('') + '</ul>';
    }).catch(function () {});
  }

  document.addEventListener('DOMContentLoaded', function () {
    var f = $('supFilters');
    if (f) f.addEventListener('click', function (e) {
      var b = e.target.closest('[data-sstatus]');
      if (!b) return;
      f.querySelectorAll('[data-sstatus]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      supState.status = b.dataset.sstatus;
      loadClaims();
    });
    var boards = document.querySelectorAll('[data-board]');
    boards.forEach(function (b) {
      b.addEventListener('click', function () {
        boards.forEach(function (x) { x.classList.toggle('is-active', x === b); });
        supState.board = b.dataset.board;
        loadBoard();
      });
    });
    var rateBtn = $('supRateBtn');
    if (rateBtn) rateBtn.addEventListener('click', saveRate);
    var rec = $('supRecordBtn');
    if (rec) rec.addEventListener('click', function () { recordSupport(); });
    var bs = $('supBoardSlug');
    if (bs) bs.addEventListener('change', function () { loadBoard(); });
  });

  /* ---------- محرّر طرق الدفع (يقرأ ويكتب نفس صف site_sections لكل نطاق) ---------- */
  var pmRows = [];

  /* طرق الدفع صارت قائمة واحدة للموقع كله: مفتاح واحد، ودمج أي صفوف قديمة
     كانت محفوظة لكل نطاق حتى لا تختفي من كان يراها. */
  var PM_KEY = 'donations:methods';

  function pmMerge(rows) {
    var seen = {};
    var out = [];
    (rows || []).forEach(function (row) {
      ((row && row.links) || []).forEach(function (l) {
        if (!l || !(l.value || l.url)) return;
        var k = String(l.label || '') + '\u0000' + String(l.value || l.url);
        if (seen[k]) return;
        seen[k] = 1;
        out.push(l);
      });
    });
    return out;
  }

  function pmAllRows() {
    return window.Auth.client().then(function (c) {
      return c.from('site_sections').select('key,title,body,links,is_published').like('key', 'donations%');
    }).then(function (r) {
      if (r.error) throw new Error(r.error.message);
      return r.data || [];
    });
  }

  function pmLoad() {
    var box = $('pmList');
    if (!window.Auth || !window.Auth.client) return;
    pmAllRows().then(function (rows) {
      pmRows = pmMerge(rows);
      pmPaint();
    }).catch(function (err) {
      if (box) box.innerHTML = '<p class="hint">تعذّر التحميل: ' + esc(err.message) + '</p>';
    });
  }

  function pmPaint() {
    var box = $('pmList');
    if (!box) return;
    if (!pmRows.length) { box.innerHTML = '<p class="hint">لا طرق دفع لهذا النطاق بعد.</p>'; return; }
    box.innerHTML = '<div class="pay-methods">' + pmRows.map(function (m, i) {
      return '<div class="pay-method"><span class="pay-name">' + esc(m.label || '') + '</span>' +
        '<code class="pay-value" dir="ltr">' + esc(m.value || m.url || '') + '</code>' +
        '<button class="btn btn-ghost" type="button" data-pm-del="' + i + '">احذف</button></div>';
    }).join('') + '</div>';
    box.querySelectorAll('[data-pm-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-pm-del'), 10);
        pmRows.splice(i, 1);
        pmSave('حُذفت الطريقة.');
      });
    });
  }

  function pmSave(okMsg) {
    setStatus('pmStatus', 'جارٍ الحفظ…');
    var c;
    pmAllRows().then(function (rows) {
      return window.Auth.client().then(function (client) {
        c = client;
        var keys = rows.map(function (r) { return r.key; });
        if (keys.indexOf(PM_KEY) === -1) keys.push(PM_KEY);
        return Promise.all(keys.map(function (key) {
          return c.from('site_sections').update({ links: pmRows }).eq('key', key).select('key')
            .then(function (r) {
              if (r.error) throw new Error(r.error.message);
              if (r.data && r.data.length) return r;
              return c.from('site_sections').insert({ key: key, title: 'الدعم', links: pmRows, is_published: false }).select('key');
            });
        }));
      });
    }).then(function () {
      setStatus('pmStatus', okMsg || 'حُفظت الطرق.', 'ok');
      pmPaint();
    }).catch(function (err) { setStatus('pmStatus', 'فشل: ' + err.message, 'err'); });
  }

  function pmAdd() {
    var name = ($('pmName').value || '').trim();
    var value = ($('pmValue').value || '').trim();
    if (!name || !value) { setStatus('pmStatus', 'اكتب اسم الطريقة وقيمتها.', 'err'); return; }
    var row = { label: name, value: value };
    if (/^https?:\/\//i.test(value) || /^mailto:/i.test(value)) row.url = value;
    pmRows.push(row);
    $('pmName').value = ''; $('pmValue').value = '';
    pmSave('أُضيفت الطريقة.');
  }

  function pmInit() {
    if (!$('pmList')) return;
    pmLoad();
    if ($('pmAdd')) $('pmAdd').addEventListener('click', pmAdd);
  }

  document.addEventListener('DOMContentLoaded', function () {
    var t = document.querySelector('.admin-tab[data-tab="support"]');
    if (t) t.addEventListener('click', function () { pmInit(); });
  });

  /* ---------- المتصدرون ---------- */
  var lbKind = 'readers';
  var LB_META = {
    readers: { fn: 'readers_leaderboard', metric: function (x) { return x.chapters_read + ' فصلًا قرأ · ' + x.novels_read + ' رواية'; } },
    publishers: { fn: 'publishers_leaderboard', metric: function (x) { return x.readers + ' قارئ · ' + x.works + ' عمل'; } },
    translators: { fn: 'translators_leaderboard', metric: function (x) { return x.readers + ' قارئ · ' + x.works + ' عمل'; } },
    /* جدول المساهمين: منشور ومترجم وقرّاء لكل شخص، مرتّبًا بعدد القرّاء المختلفين */
    contributors: { fn: 'contributors_leaderboard', table: true }
  };

  function renderContributors(rows) {
    var head = '<tr><th>المساهم</th><th>روايات منشورة</th><th>روايات مترجمة</th><th>القرّاء</th></tr>';
    var body = rows.map(function (x) {
      var name = esc(x.display_name || 'حساب');
      var who = x.user_id ? '<a href="../user/?u=' + encodeURIComponent(x.user_id) + '">' + name + '</a>' : name;
      return '<tr><td>' + who + '</td>' +
        '<td>' + (x.works_published || 0) + '</td>' +
        '<td>' + (x.works_translated || 0) + '</td>' +
        '<td>' + (x.readers || 0) + '</td></tr>';
    }).join('');
    return '<div class="table-wrap"><table class="matrix"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>';
  }

  function loadBoards() {
    if (!window.Auth || !window.Auth.client) return;
    var box = $('lbList');
    var meta = LB_META[lbKind];
    box.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    window.Auth.client().then(function (c) { return c.rpc(meta.fn); }).then(function (r) {
      if (r.error) { box.innerHTML = '<p class="hint">تعذّر التحميل: ' + esc(r.error.message) + '</p>'; return; }
      var rows = r.data || [];
      if (!rows.length) { box.innerHTML = '<p class="hint">لا بيانات بعد.</p>'; return; }
      if (meta.table) { box.innerHTML = renderContributors(rows); return; }
      box.innerHTML = '<ul class="hist-list">' + rows.map(function (x, i) {
        return '<li><span class="hist-main">' + (i + 1) + '. ' +
          (x.user_id ? '<a href="../user/?u=' + encodeURIComponent(x.user_id) + '">' + esc(x.display_name || 'قارئ') + '</a>' : esc(x.display_name || 'قارئ')) +
          '</span><span class="hist-meta">' + esc(meta.metric(x)) + '</span></li>';
      }).join('') + '</ul>';
    }).catch(function () { box.innerHTML = '<p class="hint">تعذّر التحميل.</p>'; });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var chips = document.querySelectorAll('[data-lb]');
    chips.forEach(function (b) {
      b.addEventListener('click', function () {
        chips.forEach(function (x) { x.classList.toggle('is-active', x === b); });
        lbKind = b.dataset.lb;
        loadBoards();
      });
    });
  });
})();
