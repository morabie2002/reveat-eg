/* ============================================================
   turnstile.js — بوابة التحقق من الإنسان (Cloudflare Turnstile)
   ------------------------------------------------------------
   - المفتاح العام فقط هنا؛ المفتاح السرّي يبقى في Cloudflare/Supabase.
   - هذا الملف يجمع الرمز ويرسله مع طلبات المصادقة. التحقق الحقيقي
     يحدث على الخادم (Supabase Auth أو الدالة)؛ لا يوجد أي تجاوز محلي.
   - إن فشل تحميل الودجة، النماذج تُظهر ذلك وتمنع الإرسال بدلًا من
     أن ترسل بلا رمز.
   ============================================================ */
(function () {
  'use strict';

  var SITE_KEY = '0x4AAAAAAG02PrOf_f933vA4';
  var SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__tsOnLoad';
  var state = { loaded: false, failed: false, widgets: {} };
  var waiters = [];

  function settle(fn) {
    if (state.loaded || state.failed) { fn(); return; }
    waiters.push(fn);
  }

  window.__tsOnLoad = function () {
    state.loaded = true;
    waiters.splice(0).forEach(function (fn) { fn(); });
  };

  function injectScript() {
    if (document.getElementById('cfTurnstileScript')) return;
    var s = document.createElement('script');
    s.id = 'cfTurnstileScript';
    s.src = SCRIPT_SRC;
    s.async = true;
    s.defer = true;
    s.onerror = function () { failAll('تعذّر تحميل التحقق من الإنسان.'); };
    document.head.appendChild(s);
    // شبكة بطيئة أو حجب: لا ننتظر إلى الأبد
    /* حلّ التحقق على جهاز بطيء قد يأخذ أكثر من 20 ثانية؛ لا نستسلم قبل 30 */
    setTimeout(function () {
      if (!state.loaded && !state.failed) failAll('تعذّر تحميل التحقق من الإنسان.');
    }, 30000);
  }

  function failAll(msg) {
    if (state.failed) return;
    state.failed = true;
    state.error = msg;
    waiters.splice(0).forEach(function (fn) { fn(); });
    document.querySelectorAll('[data-turnstile]').forEach(function (box) {
      if (!box.dataset.tsError) {
        box.dataset.tsError = '1';
        box.innerHTML = '<p class="status err">' + msg + ' حدّث الصفحة أو أوقف مانع الإعلانات ثم أعد المحاولة.</p>';
      }
    });
  }

  /* سطر واضح مكان الصندوق الفارغ: التحقق قد يتأخر ثواني على شبكة بطيئة،
     فلا يترك القارئ أمام فراغ ثم يُقال له «أكمل التحقق» بلا شيء يكملّه. */
  function showPending(el, elId) {
    if (!el || !el.isConnected) return;
    if (state.widgets && state.widgets[elId]) return;   /* محلولة بالفعل */
    if (el.querySelector('.ts-pending')) return;
    var n = document.createElement('span');
    n.className = 'ts-pending';
    n.textContent = 'جارٍ التحقق من المتصفح…';
    el.appendChild(n);
  }

  function clearPending(el) {
    if (!el) return;
    var n = el.querySelector('.ts-pending');
    if (n) n.remove();
  }

  /* تركيب ودجة داخل عنصر. يعيد معرّف الودجة أو null. */
  function mount(elId) {
    var el = document.getElementById(elId);
    if (!el) return null;
    el.setAttribute('data-turnstile', '1');
    if (state.failed) {
      el.innerHTML = '<p class="status err">' + (state.error || 'تعذّر تحميل التحقق من الإنسان.') + '</p>';
      return null;
    }
    settle(function () {
      if (state.failed || !window.turnstile || !el.isConnected) return;
      if (state.ids && state.ids[elId]) return; // مركّبة بالفعل
      try {
        var id = window.turnstile.render(el, {
          sitekey: SITE_KEY,
          language: 'ar',
          theme: 'auto',
          callback: function (token) {
            state.widgets[elId] = token;
            if (state.retries) delete state.retries[elId];
            clearPending(el);
          },
          'expired-callback': function () { state.widgets[elId] = ''; showPending(el, elId); },
          'error-callback': function () {
            state.widgets[elId] = '';
            /* خطأ عابر: نعيد تركيب الودجة مرة واحدة تلقائيًا قبل إظهار رسالة فشل */
            state.retries = state.retries || {};
            if ((state.retries[elId] || 0) < 1) {
              state.retries[elId] = (state.retries[elId] || 0) + 1;
              try {
                if (state.ids && state.ids[elId] && window.turnstile) window.turnstile.remove(state.ids[elId]);
              } catch (e) { /* تجاهل */ }
              if (state.ids) delete state.ids[elId];
              el.innerHTML = '';
              setTimeout(function () { mount(elId); }, 300);
              return;
            }
            var note = el.querySelector('.ts-note') || el;
            note.innerHTML = '<p class="status err">فشل التحقق من الإنسان. أعد المحاولة.</p>';
          }
        });
        state.widgets[elId] = state.widgets[elId] || '';
        state.ids = state.ids || {};
        state.ids[elId] = id;
        showPending(el, elId);
      } catch (e) {
        failAll('تعذّر تشغيل التحقق من الإنسان.');
      }
    });
    return elId;
  }

  function token(elId) {
    return (state.widgets && state.widgets[elId]) || '';
  }

  function reset(elId) {
    if (state.widgets) state.widgets[elId] = '';
    showPending(document.getElementById(elId), elId);
    if (state.ids && state.ids[elId] && window.turnstile) {
      try { window.turnstile.reset(state.ids[elId]); } catch (e) { /* تجاهل */ }
    }
  }

  /* رسالة موحّدة تظهر للمستخدم بدل الإرسال بلا رمز */
  function requireToken(elId) {
    if (state.failed) return state.error || 'تعذّر تحميل التحقق من الإنسان.';
    if (!token(elId)) return 'أكمل التحقق من الإنسان أولًا.';
    return '';
  }

  /* يعيد رمزًا صالحًا: يستخدم الموجود، وإلا يعيد تشغيل الودجة وينتظر
     حتى تصدر رمزًا جديدًا — فلا يُطلب من المستخدم حلّ التحقق مرتين. */
  function ensureToken(elId, timeoutMs) {
    if (state.failed) return Promise.resolve('');
    if (token(elId)) return Promise.resolve(token(elId));
    reset(elId);
    var waited = 0;
    var step = 400;
    return new Promise(function (resolve) {
      (function poll() {
        if (token(elId)) return resolve(token(elId));
        if (state.failed || waited >= (timeoutMs || 30000)) return resolve('');
        waited += step;
        setTimeout(poll, step);
      })();
    });
  }

  window.TurnstileGate = {
    ensureToken: ensureToken,
    mount: mount,
    token: token,
    reset: reset,
    requireToken: requireToken,
    failed: function () { return state.failed; },
    loaded: function () { return state.loaded; }
  };

  injectScript();
})();
