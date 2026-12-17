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

  var COLUMNS = 'id, body, created_at, parent_id, profiles!comments_user_id_fkey(display_name)';

  function configured() {
    return !!(window.Auth && window.Auth.configured());
  }

  function client() {
    return window.Auth.client();
  }

  function load(slug, scope, chapterId) {
    if (!configured()) return Promise.resolve([]);
    return client().then(function (c) {
      return c.from('comments')
        .select(COLUMNS)
        .eq('novel_slug', slug)
        .eq('scope', scope)
        .eq('chapter_id', String(chapterId))
        .order('created_at', { ascending: true });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data || [];
    });
  }

  function submit(slug, scope, chapterId, body) {
    return client().then(function (c) {
      return c.from('comments').insert({
        novel_slug: slug,
        scope: scope,
        chapter_id: String(chapterId),
        body: body,
        status: 'pending'
      }).select('id').single();
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      return res.data;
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
    var items = rows.map(function (r) {
      var name = (r.profiles && r.profiles.display_name) || 'قارئ';
      return '<li class="comment"><div class="comment-head"><span class="comment-name">' + esc(name) +
        '</span><span class="comment-date">' + esc(when(r.created_at)) + '</span></div>' +
        '<p class="comment-body">' + esc(r.body) + '</p></li>';
    }).join('');

    var count = rows.length;
    box.innerHTML =
      '<h2 class="comments-title">' + esc(label || 'تعليقات القرّاء') +
        (count ? ' <span class="comments-count">' + count + '</span>' : '') + '</h2>' +
      (count
        ? '<ul class="comments-list">' + items + '</ul>'
        : '<p class="comments-empty">لسه مفيش تعليقات — كن أول من يعلّق.</p>') +
      (session
        ? '<form class="comment-form" id="commentForm"><textarea id="commentBody" maxlength="2000" placeholder="' + esc(placeholder) + '" required></textarea>' +
          '<div class="comment-form-row"><button class="btn btn-primary" type="submit">أرسل</button>' +
          '<span class="status" id="commentStatus">يظهر التعليق بعد المراجعة.</span></div></form>'
        : '<p class="comments-signin"><a href="account.html">سجّل الدخول</a> لتكتب تعليقًا.</p>');
    box.hidden = false;

    var form = box.querySelector('#commentForm');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var body = box.querySelector('#commentBody').value.trim();
      if (!body) return;
      var st = box.querySelector('#commentStatus');
      st.className = 'status';
      st.textContent = 'جارٍ الإرسال…';
      submit(slug, scope, chapterId, body).then(function () {
        st.className = 'status ok';
        st.textContent = 'وصل تعليقك، وسيظهر بعد المراجعة.';
        box.querySelector('#commentBody').value = '';
      }).catch(function (err) {
        st.className = 'status err';
        st.textContent = 'تعذّر الإرسال: ' + err.message;
      });
    });
  }

  window.Comments = {
    mount: function (opts) {
      var box = document.getElementById(opts.containerId || 'commentsSection');
      if (!box) return;
      if (!configured()) { box.hidden = true; box.innerHTML = ''; return; }
      var scope = opts.scope || 'chapter';
      var chapterId = scope === 'novel' ? '' : String(opts.chapterId);
      Promise.all([
        load(opts.slug, scope, chapterId).catch(function () { return []; }),
        (window.Auth.getSession ? window.Auth.getSession().catch(function () { return null; }) : Promise.resolve(null))
      ]).then(function (out) {
        render(box, out[0] || [], opts.slug, scope, chapterId, out[1], opts.title, opts.placeholder || 'اكتب تعليقك…');
      }).catch(function () { box.hidden = true; box.innerHTML = ''; });
    }
  };
})();
