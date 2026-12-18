/* ركن الطلبات: تقديم للنشر أو الترجمة أو طلب رواية. الإرسال لصاحب حساب، والقراءة للجميع. */
(function () {
  'use strict';
  var state = { kind: 'publisher', session: null, client: null };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  var FIELDS = {
    publisher: [
      ['full_name', 'اسمك الكامل', 'text', true],
      ['contact', 'وسيلة تواصل (بريد أو تيليجرام)', 'text', true],
      ['description', 'ماذا تكتب؟ وما أعمالك السابقة؟', 'textarea', true],
      ['notes', 'ملاحظات إضافية', 'textarea', false]
    ],
    translator: [
      ['full_name', 'اسمك الكامل', 'text', true],
      ['contact', 'وسيلة تواصل (بريد أو تيليجرام)', 'text', true],
      ['description', 'ماذا تترجم؟ ومن أي لغة؟', 'textarea', true],
      ['notes', 'ملاحظات إضافية', 'textarea', false]
    ],
    novel: [
      ['novel_title', 'اسم الرواية', 'text', true],
      ['novel_author', 'المؤلف', 'text', false],
      ['on_other_arabic_sites', 'موجودة على مواقع عربية أخرى؟', 'checkbox', false],
      ['source_url', 'رابطها إن وُجد', 'text', false],
      ['translated_to_english', 'مترجمة إلى الإنجليزية؟', 'checkbox', false],
      ['english_title', 'اسمها بالإنجليزية إن كان لها', 'text', false],
      ['chapter_count', 'عدد فصولها', 'number', false],
      ['description', 'نبذة عنها', 'textarea', false],
      ['contact', 'وسيلة تواصل للرد عليك', 'text', false],
      ['notes', 'أي تفاصيل أخرى تريد إضافتها', 'textarea', false]
    ]
  };

  function paintFields() {
    var box = $('reqFields');
    box.innerHTML = FIELDS[state.kind].map(function (f) {
      var id = 'rf_' + f[0];
      if (f[2] === 'checkbox') {
        return '<label class="check-line"><input type="checkbox" id="' + id + '"> ' + esc(f[1]) + '</label>';
      }
      if (f[2] === 'textarea') {
        return '<label>' + esc(f[1]) + (f[3] ? ' *' : '') + '<textarea id="' + id + '" rows="3"></textarea></label>';
      }
      return '<label>' + esc(f[1]) + (f[3] ? ' *' : '') + '<input type="' + f[2] + '" id="' + id + '"' + (f[0] === 'chapter_count' ? ' min="0" step="1" dir="ltr"' : '') + '></label>';
    }).join('');
  }

  function collect() {
    var out = { kind: state.kind };
    FIELDS[state.kind].forEach(function (f) {
      var el = $('rf_' + f[0]);
      if (!el) return;
      if (f[2] === 'checkbox') out[f[0]] = el.checked;
      else {
        var v = el.value.trim();
        if (f[0] === 'chapter_count') out[f[0]] = v ? parseInt(v, 10) : null;
        else out[f[0]] = v || null;
      }
    });
    return out;
  }

  function loadMine() {
    if (!state.session) return;
    var card = $('myRequests');
    card.parentElement.hidden = false;
    state.client.from('content_requests').select('*').eq('user_id', state.session.user.id).order('created_at', { ascending: false })
      .then(function (r) {
        if (r.error) { card.innerHTML = '<p class="hint">تعذّر تحميل طلباتك: ' + esc(r.error.message) + '</p>'; return; }
        var rows = r.data || [];
        if (!rows.length) { card.innerHTML = '<p class="hint">لا طلبات بعد.</p>'; return; }
        var KINDS = { publisher: 'نشر', translator: 'ترجمة', novel: 'طلب رواية' };
        var ST = { pending: 'قيد المراجعة', accepted: 'مقبول', rejected: 'مرفوض' };
        card.innerHTML = '<ul class="hist-list">' + rows.map(function (x) {
          var title = x.kind === 'novel' ? (x.novel_title || 'طلب رواية') : (x.full_name || KINDS[x.kind]);
          return '<li data-req="' + esc(x.id) + '"><span class="hist-main">' + esc(KINDS[x.kind] || x.kind) + ' — ' + esc(title) + '</span>' +
            '<span class="hist-meta">' + esc(ST[x.status] || x.status) +
            (x.status === 'pending' ? ' · <button class="link-btn" data-withdraw="' + esc(x.id) + '" type="button">سحب الطلب</button>' : '') +
            '</span></li>';
        }).join('') + '</ul>';
        card.querySelectorAll('[data-withdraw]').forEach(function (b) {
          b.addEventListener('click', function () {
            if (!window.confirm('سحب هذا الطلب؟ لا يمكن التراجع.')) return;
            b.disabled = true;
            state.client.from('content_requests').delete().eq('id', b.dataset.withdraw).eq('user_id', state.session.user.id)
              .select('id').then(function (r) {
                if (r.error || !r.data || !r.data.length) { b.disabled = false; b.textContent = 'تعذّر السحب'; return; }
                loadMine();
              });
          });
        });
      });
  }

  function submit(e) {
    e.preventDefault();
    var st = $('reqStatus');
    if (!state.session) { $('reqGuest').hidden = false; st.textContent = ''; return; }
    var payload = collect();
    payload.user_id = state.session.user.id;
    st.className = 'status';
    st.textContent = 'جارٍ الإرسال…';
    state.client.from('content_requests').insert(payload).select('id').then(function (r) {
      if (r.error) {
        st.className = 'status err';
        st.textContent = 'تعذّر الإرسال: ' + r.error.message;
        return;
      }
      st.className = 'status ok';
      st.textContent = 'وصل طلبك. سيظهر قراره هنا وفي حسابك.';
      $('reqForm').reset();
      paintFields();
      loadMine();
    });
  }

  function init() {
    paintFields();
    $('reqKinds').addEventListener('click', function (e) {
      var b = e.target.closest('[data-kind]');
      if (!b) return;
      $('reqKinds').querySelectorAll('[data-kind]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      state.kind = b.dataset.kind;
      paintFields();
    });
    $('reqForm').addEventListener('submit', submit);
    if (!window.Auth || !window.Auth.configured()) { $('reqGuest').hidden = false; return; }
    window.Auth.getSession().then(function (s) {
      state.session = s;
      if (!s) { $('reqGuest').hidden = false; return; }
      return window.Auth.client().then(function (c) { state.client = c; loadMine(); });
    }).catch(function () { $('reqGuest').hidden = false; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
