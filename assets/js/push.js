/* ============================================================
   push.js — تنبيهات المتصفح (Web Push)
   ------------------------------------------------------------
   الاشتراك يُحفظ في push_subscriptions، صف واحد لكل جهاز.
   على الآيفون لا تعمل التنبيهات إلا إذا كان الموقع مثبّتًا على
   الشاشة الرئيسية، فنقول ذلك صريحًا بدل زر لا يفعل شيئًا.
   لا نطلب الإذن إلا بنقرة من المستخدم، ولا نعرض زرًا حين لا يعمل.
   ============================================================ */
(function () {
  'use strict';
  var VAPID = 'BPY1KuiwwXlBy_f-W-WY5tVU7QU3GVm2JPI8nnNxiSTuMe21gMvtFBqkj4oAYH86LCfsPKIe5KJ9orajHe3oYEg';

  function $(id) { return document.getElementById(id); }
  function setStatus(text, kind) {
    var el = $('pushStatus');
    if (!el) return;
    el.hidden = !text;
    el.className = 'status' + (kind ? ' ' + kind : '');
    el.textContent = text || '';
  }
  function isIOS() {
    var ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  }
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      navigator.standalone === true;
  }
  function supported() {
    return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
  }
  /* مفتاح VAPID يصل base64url، والمتصفح يحتاج بايتات */
  function keyBytes(base64) {
    var pad = '='.repeat((4 - (base64.length % 4)) % 4);
    var b64 = (base64 + pad).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(b64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function paint(mode, text) {
    var btn = $('pushBtn');
    var off = $('pushOffBtn');
    if (btn) { btn.hidden = mode !== 'on'; }
    if (off) { off.hidden = mode !== 'subscribed'; }
    setStatus(text || '');
  }

  function explain() {
    var note = $('pushNote');
    if (!note) return;
    if (isIOS() && !isStandalone()) {
      note.hidden = false;
      note.textContent = 'على الآيفون لا تعمل التنبيهات إلا بعد تثبيت الموقع على الشاشة الرئيسية: ' +
        'من سفاري اضغط زر المشاركة، ثم «إضافة إلى الشاشة الرئيسية»، وافتح الموقع من الأيقونة. ' +
        'لن يعمل الزر من داخل المتصفح نفسه، ولهذا لا نعرضه هنا.';
      paint('none', '');
      return;
    }
    note.hidden = true;
  }

  function currentSub() {
    if (!supported()) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) return null;
      return reg.pushManager.getSubscription();
    }).catch(function () { return null; });
  }

  function saveRow(sub) {
    return window.Auth.freshSession().then(function (session) {
      if (!session) throw new Error('سجّل الدخول أولًا.');
      return window.Auth.client().then(function (c) {
        var j = sub.toJSON ? sub.toJSON() : sub;
        var row = {
          user_id: session.user.id,
          endpoint: j.endpoint,
          p256dh: j.keys && j.keys.p256dh,
          auth: j.keys && j.keys.auth,
          user_agent: String(navigator.userAgent || '').slice(0, 250)
        };
        return c.from('push_subscriptions').select('id').eq('user_id', session.user.id).eq('endpoint', row.endpoint)
          .then(function (r) {
            if (r.error) throw new Error(r.error.message);
            if ((r.data || []).length) {
              return c.from('push_subscriptions').update(row).eq('id', r.data[0].id);
            }
            return c.from('push_subscriptions').insert(row);
          })
          .then(function (w) {
            if (w && w.error) throw new Error(w.error.message);
            return true;
          });
      });
    });
  }

  function enable() {
    if (!supported()) { setStatus('هذا المتصفح لا يدعم تنبيهات الويب.', 'err'); return; }
    var btn = $('pushBtn');
    if (btn) btn.disabled = true;
    setStatus('جارٍ التشغيل…');
    Notification.requestPermission().then(function (perm) {
      if (perm !== 'granted') {
        setStatus('لم يُسمح بالتنبيهات. اسمح بها من إعدادات الموقع في المتصفح ثم أعد المحاولة.', 'err');
        return null;
      }
      return navigator.serviceWorker.register('sw.js').then(function () {
        return navigator.serviceWorker.ready;
      }).then(function (reg) {
        return reg.pushManager.getSubscription().then(function (old) {
          if (old) return old;
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) });
        });
      }).then(function (sub) {
        return saveRow(sub).then(function () {
          paint('subscribed', 'التنبيهات مفعّلة على هذا الجهاز.');
        });
      });
    }).catch(function (err) {
      setStatus('تعذّر تشغيل التنبيهات: ' + (err && err.message ? err.message : 'خطأ غير معروف'), 'err');
    }).then(function () {
      if (btn) btn.disabled = false;
    });
  }

  function disable() {
    var off = $('pushOffBtn');
    if (off) off.disabled = true;
    setStatus('جارٍ الإيقاف…');
    currentSub().then(function (sub) {
      if (!sub) return null;
      var endpoint = sub.endpoint;
      return sub.unsubscribe().then(function () {
        return window.Auth.client().then(function (c) {
          return c.from('push_subscriptions').delete().eq('endpoint', endpoint);
        });
      });
    }).then(function () {
      paint('on', 'أُوقفت التنبيهات على هذا الجهاز.');
    }).catch(function (err) {
      setStatus('تعذّر الإيقاف: ' + (err && err.message ? err.message : 'خطأ غير معروف'), 'err');
    }).then(function () {
      if (off) off.disabled = false;
    });
  }

  /* الأجهزة المشتركة: صفوف هذا المستخدم وحده. القاعدة تمنع رؤية صفوف غيره،
     فهذه القائمة دليل عملي على أن العزل يعمل لا مجرد وعد. */
  function renderDevices(currentEndpoint) {
    var wrap = $('pushDevices');
    var list = $('pushDeviceList');
    if (!wrap || !list || !window.Auth || !window.Auth.client) return;
    window.Auth.client().then(function (c) {
      return c.from('push_subscriptions')
        .select('id,endpoint,user_agent,created_at,last_seen_at')
        .order('created_at', { ascending: false });
    }).then(function (r) {
      if (r.error) {
        wrap.hidden = false;
        list.innerHTML = '<p class="hint">تعذّر تحميل الأجهزة: ' + String(r.error.message).replace(/</g, '&lt;') + '</p>';
        return;
      }
      var rows = r.data || [];
      if (!rows.length) { wrap.hidden = true; return; }
      wrap.hidden = false;
      list.innerHTML = '<ul class="hist-list">' + rows.map(function (x) {
        var ua = String(x.user_agent || '');
        var label = 'جهاز';
        if (/iPhone|iPad|iPod/.test(ua)) label = 'آيفون أو آيباد';
        else if (/Android/.test(ua)) label = 'أندرويد';
        else if (/Macintosh/.test(ua)) label = 'ماك';
        else if (/Windows/.test(ua)) label = 'ويندوز';
        else if (/Linux/.test(ua)) label = 'لينكس';
        var mine = currentEndpoint && x.endpoint === currentEndpoint;
        var day = String(x.created_at || '').slice(0, 10);
        return '<li><span class="hist-main">' + label +
            (mine ? ' <span class="you-tag">هذا الجهاز</span>' : '') + '</span>' +
          '<span class="hist-meta">' + (day ? 'أُضيف ' + day : '') + '</span></li>';
      }).join('') + '</ul>';
    }).catch(function () { wrap.hidden = true; });
  }

  function start() {
    var box = $('pushBlock');
    if (!box) return;
    if (!window.Auth || !window.Auth.configured()) return;
    window.Auth.getSession().then(function (session) {
      if (!session) { box.hidden = true; return; }
      box.hidden = false;
      explain();
      /* الأجهزة تظهر حتى لو كان المتصفح يمنع التنبيهات: الصفوف محفوظة في القاعدة */
      renderDevices(null);
      if (isIOS() && !isStandalone()) return;
      if (!supported()) {
        paint('none', 'هذا المتصفح لا يدعم تنبيهات الويب.');
        return;
      }
      if (Notification.permission === 'denied') {
        paint('none', 'التنبيهات مرفوضة من إعدادات المتصفح. اسمح بها من إعدادات الموقع ثم أعد تحميل الصفحة.');
        return;
      }
      currentSub().then(function (sub) {
        paint(sub ? 'subscribed' : 'on', '');
        renderDevices(sub ? sub.endpoint : null);
      });
      var b = $('pushBtn');
      if (b) b.addEventListener('click', enable);
      var o = $('pushOffBtn');
      if (o) o.addEventListener('click', disable);
    }).catch(function () { box.hidden = true; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
