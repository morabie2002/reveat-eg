/* ============================================================
   comments.js — تعليقات القرّاء على الفصل
   ------------------------------------------------------------
   - القراءة العامة تُرجع المعتمد فقط (سياسة RLS)، والواجهة لا تفلتر.
   - لا شيء يظهر إن لم تكن هناك تعليقات معتمدة، أو إن لم يُهيّأ Supabase،
     أو إن لم يوجد جدول: القسم يبقى مخفياً تماماً بلا صندوق فارغ.
   - الإرسال للمستخدم المسجّل فقط، ويُحفظ بحالة انتظار للمراجعة.
   ============================================================ */
(function () {
  'use strict';

  var COLUMNS = 'id, body, created_at, parent_id, user_id, deleted_at';

  function configured() {
    return !!(window.Auth && window.Auth.configured());
  }

  function client() {
    return window.Auth.client();
  }

  /* قراءة مباشرة عبر REST بمفتاح anon: لا ننتظر عميل supabase-js،
     لأنه قد يعلق بعد التنقّل من صفحة إلى أخرى فتظل التعليقات لا تُطلب أصلًا. */
  function restGet(path, params) {
    var cfg = window.SUPABASE_CONFIG || {};
    var base = String(cfg.url || '').replace(/\/$/, '');
    if (!base) return Promise.reject(new Error('no config'));
    var url = base + '/rest/v1/' + path + (params ? '?' + params : '');
    return fetch(url, {
      headers: { apikey: cfg.anonKey || '', Authorization: 'Bearer ' + (cfg.anonKey || '') },
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function load(slug, scope, chapterId) {
    if (!configured()) return Promise.resolve([]);
    var qs = [
      'select=' + encodeURIComponent(COLUMNS),
      'novel_slug=eq.' + encodeURIComponent(slug),
      'scope=eq.' + encodeURIComponent(scope),
      'chapter_id=eq.' + encodeURIComponent(String(chapterId)),
      'order=created_at.asc'
    ].join('&');
    return restGet('comments', qs).then(function (rows) {
      return withAuthors(rows || []);
    });
  }

  /* بيانات الكاتب من دالة تعيد الحقول العامة فقط (لا تُفتح profiles) */
  function withAuthors(rows) {
    if (!rows.length) return rows;
    var ids = [];
    rows.forEach(function (r) { if (r.user_id && ids.indexOf(r.user_id) < 0) ids.push(r.user_id); });
    if (!ids.length) return rows;
    var cfg = window.SUPABASE_CONFIG || {};
    var base = String(cfg.url || '').replace(/\/$/, '');
    return fetch(base + '/rest/v1/rpc/comment_authors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey || '', Authorization: 'Bearer ' + (cfg.anonKey || '') },
      body: JSON.stringify({ ids: ids })
    }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) return rows;
        var byId = {};
        data.forEach(function (a) { byId[a.user_id] = a; });
        rows.forEach(function (r) { r.author = byId[r.user_id] || null; });
        return rows;
      })
      .catch(function () { return rows; });
  }

  /* النشر يمر عبر دالة الخادم: تتحقق من Turnstile ثم تُدرج بجلسة المستخدم.
     RLS ومشغّل الحد الزمني ومرشّح الكلمات تبقى في المسار. */
  function submit(slug, scope, chapterId, body, userId, parentId) {
    if (!userId) return Promise.reject(new Error('سجّل الدخول أولًا.'));
    var cfg = window.SUPABASE_CONFIG || {};
    var url = cfg.url ? String(cfg.url).replace(/\/$/, '') + '/functions/v1/save-comment' : '';
    if (!url) return Promise.reject(new Error('لم يُضبط اتصال Supabase.'));
    var token = window.TurnstileGate ? window.TurnstileGate.token('commentTurnstile') : '';
    if (!token) return Promise.reject(new Error('أكمل التحقق من الإنسان أولًا.'));
    return window.Auth.getSession().then(function (session) {
      if (!session) throw new Error('سجّل الدخول أولًا.');
      return fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.anonKey || '',
          Authorization: 'Bearer ' + session.access_token
        },
        body: JSON.stringify({
          novel_slug: slug,
          scope: scope,
          chapter_id: String(chapterId),
          body: body,
          parent_id: parentId || null,
          turnstile_token: token
        })
      });
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = {};
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { error: t }; }
        if (!r.ok || j.ok === false) {
          var err = new Error(j.error || ('تعذّر النشر (' + r.status + ')'));
          err.code = j.code;
          throw err;
        }
        return j.comment;
      });
    });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function when(iso) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' })
        .format(new Date(iso));
    } catch (e) { return ''; }
  }

  function render(box, rows, slug, scope, chapterId, session, label, placeholder) {
    function itemHtml(r) {
      /* تعليق محذوف: الصف يبقى، والنص يُفرَّغ في القاعدة، فنعرض شاهدة ويظل الردود تحتها */
      if (r.deleted_at) {
        return '<li class="comment is-deleted" id="comment-' + esc(r.id) + '">' +
          '<div class="comment-head"><span class="comment-avatar comment-avatar-fallback">—</span>' +
          '<div class="comment-who"><span class="comment-name comment-name-gone">تم حذف هذا التعليق</span></div>' +
          '<span class="comment-date">' + esc(when(r.created_at)) + '</span></div>' +
          '<p class="comment-body comment-body-gone">لم يعد هذا التعليق متاحًا.</p>' +
          '<div class="comment-foot"><span class="comment-del-msg" data-delmsg="' + esc(r.id) + '"></span></div></div></li>';
      }
      var a = r.author || {};
      var name = a.display_name || (r.profiles && r.profiles.display_name) || 'قارئ';
      var initial = name.trim().charAt(0).toUpperCase() || '؟';
      var avatar = a.avatar_url
        ? '<img class="comment-avatar" src="' + esc(a.avatar_url) + '" alt="" width="40" height="40" loading="lazy" onerror="this.replaceWith(document.createTextNode(this.dataset.i||\'؟\'))" data-i="' + esc(initial) + '">'
        : '<span class="comment-avatar comment-avatar-fallback">' + esc(initial) + '</span>';
      var roleChip = a.role_label ? '<span class="comment-role">' + esc(a.role_label) + '</span>' : '';
      var badgeChip = a.badge ? '<span class="comment-badge">' + esc(a.badge) + '</span>' : '';
      return '<li class="comment" id="comment-' + esc(r.id) + '"><div class="comment-head">' + avatar +
        '<div class="comment-who">' + (r.user_id
          ? '<a class="comment-name" href="user/?u=' + encodeURIComponent(r.user_id) + '">' + esc(name) + '</a>'
          : '<span class="comment-name">' + esc(name) + '</span>') + roleChip + badgeChip + '</div>' +
        '<span class="comment-date">' + esc(when(r.created_at)) + '</span></div>' +
        '<p class="comment-body">' + esc(r.body) + '</p>' +
        '<div class="comment-foot"><div class="reactions" data-cid="' + esc(r.id) + '"></div>' +
        (session ? '<button class="comment-reply" type="button" data-reply="' + esc(r.id) + '" data-name="' + esc(name) + '">ردّ</button>' : '') +
        ((session && r.user_id && r.user_id === session.user.id) || viewer.staff
          ? '<button class="comment-del" type="button" data-del="' + esc(r.id) + '">حذف</button>' : '') +
        (window.Report ? window.Report.button('comment', r.id, 'تعليق') : '') +
        '<span class="comment-del-msg" data-delmsg="' + esc(r.id) + '"></span></div></li>';
    }

    var byParent = {};
    rows.forEach(function (r) {
      var key = r.parent_id || 'root';
      (byParent[key] = byParent[key] || []).push(r);
    });
    /* شجرة بلا حد للعمق: كل تعليق يجيب الذي فوقه، وكل عقدة تُطوى وتعرض عدد المخفي */
    function renderTree(parentId, depth) {
      var kids = byParent[parentId] || [];
      if (!kids.length) return '';
      var level = depth + 1;
      return kids.map(function (r) {
        var sub = renderTree(r.id, level);
        var count = (byParent[r.id] || []).length;
        var head = itemHtml(r);
        var toggle = count
          ? '<button class="comment-toggle" type="button" data-toggle="' + esc(r.id) + '" aria-expanded="true">' +
            'إخفاء الردود (' + count + ')</button>'
          : '';
        var nested = sub
          ? '<ul class="comment-replies depth-' + Math.min(level, 4) + '" data-children="' + esc(r.id) + '">' + sub + '</ul>'
          : '';
        return head.replace(/<\/li>$/, toggle + nested + '</li>');
      }).join('');
    }
    var items = renderTree('root', 0);

    var count = rows.length;
    box.innerHTML =
      '<h2 class="comments-title">' + esc(label || 'تعليقات القرّاء') +
        (count ? ' <span class="comments-count">' + count + '</span>' : '') + '</h2>' +
      (count
        ? '<ul class="comments-list">' + items + '</ul>'
        : '<p class="comments-empty">لسه مفيش تعليقات — كن أول من يعلّق.</p>') +
      (session
        ? '<form class="comment-form" id="commentForm"><textarea id="commentBody" maxlength="2000" placeholder="' + esc(placeholder) + '" required></textarea>' +
          '<div class="turnstile-box" id="commentTurnstile"></div>' +
          '<div class="comment-form-row"><button class="btn btn-primary" type="submit">أرسل</button>' +
          '<span class="status" id="commentStatus">يُنشر التعليق فورًا، وقد يُحجز للمراجعة إذا احتوى كلمة ممنوعة.</span></div></form>'
        : '<p class="comments-signin"><a href="account/">سجّل الدخول</a> لتكتب تعليقًا.</p>');
    box.hidden = false;
    if (session && window.TurnstileGate) window.TurnstileGate.mount('commentTurnstile');
    focusFromHash();

  }

  /* رابط التنبيه ينتهي بـ #comment-<id>: نمرّ إلى التعليق ونبرزه */
  function focusFromHash() {
    var m = /^#comment-(.+)$/.exec(location.hash || '');
    if (!m) return;
    var el = document.getElementById('comment-' + m[1]);
    if (!el) return;
    setTimeout(function () {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('is-target');
      setTimeout(function () { el.classList.remove('is-target'); }, 4000);
    }, 300);
  }

  /* مَن يشاهد الآن: الحذف يظهر لصاحب التعليق وللمشرفين فقط. القاعدة هي من يفرض. */
  var viewer = { id: null, staff: false };

  var EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];

  function loadReactions(ids) {
    if (!configured() || !ids.length) return Promise.resolve([]);
    return client().then(function (c) {
      return c.from('comment_reactions').select('comment_id, emoji, user_id').in('comment_id', ids);
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data || [];
    });
  }

  /* رسالة فشل واضحة بدل إخفاء القسم، مع زر إعادة محاولة */
  function showRetry(box, opts, msg) {
    box.hidden = false;
    box.innerHTML = '<h2 class="comments-title">' + esc(opts.title || 'تعليقات القرّاء') + '</h2>' +
      '<p class="comments-signin">' + esc(msg) + ' ' +
      '<button class="btn btn-ghost" type="button" data-comments-retry>أعد المحاولة</button></p>';
    var btn = box.querySelector('[data-comments-retry]');
    if (btn) btn.addEventListener('click', function () {
      box.innerHTML = '';
      box.hidden = true;
      window.Comments.mount(opts);
    });
  }

  function paintReactions(box, rows, session) {
    if (!rows.length) return;
    var ids = rows.map(function (r) { return r.id; });
    loadReactions(ids).then(function (all) {
      var mine = session && session.user ? session.user.id : null;
      rows.forEach(function (r) {
        var host = box.querySelector('.reactions[data-cid="' + r.id + '"]');
        if (!host) return;
        var rel = all.filter(function (x) { return x.comment_id === r.id; });
        host.innerHTML = EMOJIS.map(function (em) {
          var count = rel.filter(function (x) { return x.emoji === em; }).length;
          var isMine = mine && rel.some(function (x) { return x.emoji === em && x.user_id === mine; });
          if (!count && !mine) return '';
          return '<button class="reaction' + (isMine ? ' is-mine' : '') + '" type="button" data-cid="' +
            esc(r.id) + '" data-emoji="' + esc(em) + '">' + em +
            (count ? '<span class="reaction-count">' + count + '</span>' : '') + '</button>';
        }).join('') || '';
        if (mine && !host.innerHTML) {
          // للمسجّل: نعرض قائمة الإيموجي كاملة حتى يستطيع التفاعل أول مرة
          host.innerHTML = EMOJIS.map(function (em) {
            return '<button class="reaction" type="button" data-cid="' + esc(r.id) + '" data-emoji="' + esc(em) + '">' + em + '</button>';
          }).join('');
        }
      });
      host_bind(box, session);
    }).catch(function () {});
  }

  function host_bind(box, session) {
    box.querySelectorAll('.reaction').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!session) return;
        var cid = btn.dataset.cid, em = btn.dataset.emoji;
        var uid = session.user.id;
        var c = client();
        c.then(function (cl) {
          var isMine = btn.classList.contains('is-mine');
          if (isMine) {
            return cl.from('comment_reactions').delete()
              .eq('comment_id', cid).eq('user_id', uid).eq('emoji', em);
          }
          return cl.from('comment_reactions').insert({ comment_id: cid, user_id: uid, emoji: em });
        }).then(function (res) {
          if (res && res.error) throw new Error(res.error.message);
          var host = box.querySelector('.reactions[data-cid="' + cid + '"]');
          if (host) host.innerHTML = '';
          paintReactions(box, [{ id: cid }], session);
        }).catch(function () {});
      });
    });
  }


  /* الحذف: ضغطة أولى تؤكّد، والثانية تحذف. الخطأ يُعرض نصًا لا يُبتلع. */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-del]');
    if (!b) return;
    e.preventDefault();
    var id = b.getAttribute('data-del');
    var li = b.closest('.comment');
    var msg = li && li.querySelector('[data-delmsg]');
    function say(text, bad) {
      if (!msg) return;
      msg.className = 'comment-del-msg' + (bad ? ' is-err' : '');
      msg.textContent = text || '';
    }
    if (b.getAttribute('data-armed') !== '1') {
      b.setAttribute('data-armed', '1');
      b.textContent = 'تأكيد الحذف';
      say('');
      setTimeout(function () {
        if (b.getAttribute('data-armed') === '1') {
          b.removeAttribute('data-armed');
          b.textContent = 'حذف';
        }
      }, 6000);
      return;
    }
    b.disabled = true;
    say('جارٍ الحذف…');
    client().then(function (c) {
      /* حذف ناعم: الصف يبقى والردود تظل معلّقة عليه، والقاعدة تفرّغ النص */
      return c.from('comments').update({ deleted_at: new Date().toISOString() }).eq('id', id).select('id,deleted_at');
    }).then(function (res) {
      if (res && res.error) throw new Error(res.error.message);
      var done = res && res.data && res.data.length;
      if (!done) throw new Error('رفضت القاعدة الحذف.');
      if (li) {
        li.classList.add('is-deleted');
        var who = li.querySelector('.comment-name');
        if (who) { who.classList.add('comment-name-gone'); who.textContent = 'تم حذف هذا التعليق'; }
        var bodyEl = li.querySelector('.comment-body');
        if (bodyEl) { bodyEl.classList.add('comment-body-gone'); bodyEl.textContent = 'لم يعد هذا التعليق متاحًا.'; }
        var av = li.querySelector('.comment-avatar');
        if (av) {
          var ph = document.createElement('span');
          ph.className = 'comment-avatar comment-avatar-fallback';
          ph.textContent = '—';
          av.replaceWith(ph);
        }
        var foot = li.querySelector(':scope > .comment-foot');
        if (foot) foot.querySelectorAll('[data-del],[data-reply]').forEach(function (x) { x.remove(); });
        say('');
      }
    }).catch(function (err) {
      b.disabled = false;
      b.removeAttribute('data-armed');
      b.textContent = 'حذف';
      say('تعذّر الحذف. ' + String(err && err.message || ''), true);
    });
  });

  /* طيّ الردود: يخفي كل ما تحت العقدة، ويعرض العدد المخفي */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-toggle]');
    if (!b) return;
    e.preventDefault();
    var li = b.closest('.comment');
    var kids = li && li.querySelector(':scope > .comment-replies');
    if (!kids) return;
    var hidden = kids.hidden;
    kids.hidden = !hidden;
    var n = kids.querySelectorAll(':scope > .comment').length;
    b.setAttribute('aria-expanded', String(hidden));
    b.textContent = hidden ? 'إخفاء الردود (' + n + ')' : 'عرض الردود المخفية (' + n + ')';
  });

  /* الردّ: زر على كل تعليق يضع النموذج في وضع «ردّ على فلان»، ويُرسل مع parent_id */
  var replyTo = null;
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-reply]');
    if (!b) return;
    e.preventDefault();
    replyTo = { id: b.getAttribute('data-reply'), name: b.getAttribute('data-name') || '' };
    var form = document.getElementById('commentForm');
    if (!form) return;
    var bar = document.getElementById('replyBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'replyBar';
      bar.className = 'reply-bar';
      form.insertBefore(bar, form.firstChild);
    }
    bar.innerHTML = 'ردّ على <strong>' + esc(replyTo.name) + '</strong> ' +
      '<button type="button" class="link-btn" id="replyCancel">إلغاء</button>';
    bar.hidden = false;
    var ta = document.getElementById('commentBody');
    if (ta) { ta.focus(); ta.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  });

  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('#replyCancel')) return;
    replyTo = null;
    var bar = document.getElementById('replyBar');
    if (bar) bar.hidden = true;
  });

  /* ---------- إرسال التعليق (مستمع مفوَّض واحد) ---------- */
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.id !== 'commentForm') return;
    e.preventDefault();
    var box = form.closest('.comments') || form.parentElement;
    if (!box) return;
    var textarea = form.querySelector('#commentBody');
    var st = form.querySelector('#commentStatus');
    var body = (textarea && textarea.value || '').trim();
    if (!body) return;
    var tsMsg = window.TurnstileGate ? window.TurnstileGate.requireToken('commentTurnstile') : '';
    if (tsMsg) { st.className = 'status err'; st.textContent = tsMsg; return; }
    st.className = 'status';
    st.textContent = 'جارٍ الإرسال…';
    var ds = box.dataset;
    (window.Auth && window.Auth.getSession ? window.Auth.getSession() : Promise.resolve(null))
      .then(function (session) {
        return submit(ds.slug, ds.scope, ds.chapterId, body, session && session.user ? session.user.id : null, replyTo && replyTo.id);
      })
      .then(function (row) {
        var pending = row && row.status === 'pending';
        st.className = 'status ok';
        st.textContent = pending
          ? 'تعليقك في قائمة المراجعة لأنه يحتوي على كلمات قد تكون غير مناسبة.'
          : 'نُشر تعليقك.';
        if (textarea) textarea.value = '';
        replyTo = null;
        var rb = document.getElementById('replyBar');
        if (rb) rb.hidden = true;
        if (window.TurnstileGate) window.TurnstileGate.reset('commentTurnstile');
        if (!pending) setTimeout(function () { window.location.reload(); }, 700);
      })
      .catch(function (err) {
        st.className = 'status err';
        st.textContent = 'تعذّر الإرسال: ' + err.message;
      });
  });

  window.Comments = {
    mount: function (opts) {
      var box = document.getElementById(opts.containerId || 'commentsSection');
      if (!box) return;
      /* auth.js قد يتأخر وصوله أو يفشل تحميله على زيارة أولى بطيئة.
         سابقًا كان القسم يُخفى نهائيًا في هذه الحالة، فلا يظهر إلا بعد تحديث الصفحة.
         الآن ننتظر قليلًا ثم نعرض رسالة مع زر إعادة محاولة، ولا نخفي القسم أبدًا. */
      if (!configured()) {
        var tries = 0;
        var timer = setInterval(function () {
          if (configured()) {
            clearInterval(timer);
            window.Comments.mount(opts);
            return;
          }
          if (++tries > 24) {
            clearInterval(timer);
            showRetry(box, opts, 'لم يكتمل تحميل الاتصال بعد.');
          }
        }, 250);
        return;
      }
      if (window.Profanity) window.Profanity.load();
      var scope = opts.scope || 'chapter';
      var chapterId = scope === 'novel' ? '' : String(opts.chapterId);
      box.dataset.slug = opts.slug;
      box.dataset.scope = scope;
      box.dataset.chapterId = chapterId;
      /* الجلسة قد تعلق بعد تنقّل داخل الموقع (قفل تحديث التوكن في supabase).
         لا نربط ظهور التعليقات بها: نعرض القائمة أولًا، والجلسة تأتي أو لا تأتي. */
      var sessionPromise = (window.Auth.getSession ? window.Auth.getSession().catch(function () { return null; }) : Promise.resolve(null));
      var sessionWithTimeout = Promise.race([
        sessionPromise,
        new Promise(function (resolve) { setTimeout(function () { resolve(null); }, 2500); })
      ]);
      var painted = false;
      var watchdog = setTimeout(function () {
        if (!painted) showRetry(box, opts, 'تأخّر تحميل التعليقات.');
      }, 8000);
      Promise.all([
        load(opts.slug, scope, chapterId),
        sessionWithTimeout
      ]).then(function (out) {
        painted = true;
        clearTimeout(watchdog);
        viewer.id = out[1] && out[1].user ? out[1].user.id : null;
        var paint = function () {
          render(box, out[0] || [], opts.slug, scope, chapterId, out[1], opts.title, opts.placeholder || 'اكتب تعليقك…');
        };
        if (viewer.id && window.Auth && window.Auth.getProfile) {
          /* الدور يأتي من القاعدة؛ إن تأخّر نرسم بلا زر حذف ثم نعيد الرسم */
          Promise.race([
            window.Auth.getProfile().catch(function () { return null; }),
            new Promise(function (r) { setTimeout(function () { r(null); }, 2000); })
          ]).then(function (prof) {
            var role = prof && prof.role;
            viewer.staff = role === 'owner' || role === 'admin' || role === 'moderator';
            paint();
            paintReactions(box, out[0] || [], out[1]);
          });
          return;
        }
        paint();
        paintReactions(box, out[0] || [], out[1]);
      }).catch(function () {
        /* فشل الشبكة ليس "لا تعليقات": نعرض حالة واضحة مع إعادة محاولة */
        showRetry(box, opts, 'تعذّر تحميل التعليقات الآن.');
      });
    }
  };
})();
