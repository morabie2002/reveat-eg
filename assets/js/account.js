/* ============================================================
   account.js — صفحة الحساب: دخول، إنشاء حساب، الخروج
   ============================================================ */
(function () {
  'use strict';

  // نقرأ الرابط قبل أن يحمّل عميل Supabase ويستهلك العنوان بنفسه
  var initialLink = readLink();

  var $ = function (id) { return document.getElementById(id); };
  var state = { session: null, profile: null };

  function setStatus(el, msg, kind) {
    var n = typeof el === 'string' ? $(el) : el;
    if (!n) return;
    n.textContent = msg || '';
    n.className = 'status' + (kind ? ' ' + kind : '');
  }

  function setMode(mode) {
    var signin = mode !== 'signup';
    $('signinForm').hidden = !signin;
    $('signupForm').hidden = signin;
    $('accountTitle').textContent = signin ? 'الدخول إلى حسابك' : 'إنشاء حساب قارئ';
    document.querySelectorAll('#authTabs [data-mode]').forEach(function (b) {
      var on = b.dataset.mode === mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (window.TurnstileGate) {
      window.TurnstileGate.mount(signin ? 'signinTurnstile' : 'signupTurnstile');
    }

  }

  function paint(session, profile) {
    state.session = session;
    state.profile = profile;
    var signedIn = !!session;
    $('authTabs').hidden = signedIn;
    $('signinForm').hidden = signedIn || $('signupForm').hidden === false && false;
    if (signedIn) {
      $('signinForm').hidden = true;
      $('signupForm').hidden = true;
      $('accountPanel').hidden = false;
      mountProfileGate();
      $('accountTitle').textContent = 'حسابك';
      $('accountState').textContent = 'مسجّل';
      var staff = profile && (profile.role === 'owner' || profile.role === 'admin' ||
        (profile.permissions || []).indexOf('comments.moderate') > -1 ||
        (profile.permissions || []).indexOf('novels.manage') > -1);
      var slot = $('adminLinkSlot');
      if (slot) {
        slot.innerHTML = '';
        if (staff) {
          var a = document.createElement('a');
          a.className = 'btn btn-ghost';
          a.href = 'admin/';
          a.textContent = 'لوحة الإدارة';
          slot.appendChild(a);
        }
      }
      var hint = $('authHint');
      if (hint) hint.hidden = true;
      if (window.ProfilePage) window.ProfilePage.load(session, profile);
    } else {
      $('accountPanel').hidden = true;
      var hint2 = $('authHint');
      if (hint2) hint2.hidden = false;
      $('accountState').textContent = 'زائر';
      setMode(location.search.indexOf('mode=signup') > -1 ? 'signup' : 'signin');
    }
  }

  // ودجة واحدة ظاهرة في كل لحظة: الخاصة بالإجراء المفتوح
  function showPanelGate(id) {
    ['tsEmail', 'tsPassword', 'tsReset'].forEach(function (x) {
      var el = document.getElementById(x);
      if (!el) return;
      el.hidden = x !== id;
    });
    if (id && window.TurnstileGate) window.TurnstileGate.mount(id);
  }

  function mountProfileGate() {
    if (!window.TurnstileGate) return;
    showPanelGate(null);
  }

  function showRecovery() {
    var rp = $('recoveryPanel');
    if (!rp) return;
    rp.hidden = false;
    $('authTabs').hidden = true;
    $('signinForm').hidden = true;
    $('signupForm').hidden = true;
    $('accountPanel').hidden = true;
    $('accountTitle').textContent = 'استعادة كلمة المرور';
    $('accountState').textContent = 'رابط استعادة';
  }


  /* ---------- صفحات الوصول من روابط البريد ----------
     كل رابط بريد (تأكيد التسجيل، تأكيد تغيير البريد، الاستعادة) ينتهي
     إلى صفحة عربية واضحة. لا نترك خطأ خامًا ولا نعيد الزائر للرئيسية
     بلا تفسير. */
  function readLink() {
    var raw = location.hash && location.hash.length > 1
      ? location.hash.slice(1)
      : (location.search || '').replace(/^\?/, '');
    var p = new URLSearchParams(raw);
    return {
      type: p.get('type') || '',
      error: p.get('error_code') || p.get('error') || '',
      desc: p.get('error_description') || '',
      code: p.get('code') || '',
      tokenHash: p.get('token_hash') || '',
      accessToken: p.get('access_token') || ''
    };
  }

  function showResult(kind, extra) {
    var rp = $('resultPanel');
    if (!rp) return;
    $('authTabs').hidden = true;
    $('signinForm').hidden = true;
    $('signupForm').hidden = true;
    if ($('recoveryPanel')) $('recoveryPanel').hidden = true;
    $('accountPanel').hidden = true;
    if ($('authHint')) $('authHint').hidden = true;
    rp.hidden = false;

    var title = $('resultTitle');
    var msg = $('resultMsg');
    var hint = $('resultHint');
    var act = $('resultAction');
    var second = $('resultSecond');
    hint.hidden = true;
    second.hidden = true;

    if (kind === 'signup') {
      title.textContent = 'تم تأكيد بريدك';
      msg.textContent = 'حسابك في روايات EG صار جاهزًا. يمكنك تسجيل الدخول وكتابة التعليقات وحفظ تقدّم القراءة.';
      act.textContent = 'تسجيل الدخول';
      act.href = 'account/';
      $('accountState').textContent = 'تم التأكيد';
    } else if (kind === 'email_change') {
      title.textContent = 'تم تأكيد البريد';
      msg.textContent = 'وصلك تأكيد على هذا العنوان. تغيير البريد يصبح فعّالًا بعد تأكيد العنوانين (القديم والجديد) إذا كان الخيار الآمن مفعّلًا في المشروع.';
      hint.hidden = false;
      hint.textContent = 'إن لم يصل تأكيد العنوان الآخر، اطلب تغييرًا جديدًا من صفحة حسابك بعد التأكد من الوصول إلى البريدين.';
      act.textContent = 'صفحة حسابي';
      act.href = 'account/';
      $('accountState').textContent = 'تأكيد بريد';
    } else if (kind === 'recovery_done') {
      title.textContent = 'تم تعيين كلمة المرور';
      msg.textContent = 'كلمة المرور الجديدة جاهزة. سجّل الدخول بها الآن.';
      act.textContent = 'تسجيل الدخول';
      act.href = 'account/';
    } else {
      title.textContent = 'الرابط منتهي أو مستخدم';
      msg.textContent = 'رابط البريد لم يعد صالحًا: انتهت مدته أو استُخدم من قبل. اطلب رسالة جديدة وسيصلك رابط حديث.';
      hint.hidden = false;
      hint.textContent = extra || 'الروابط تنتهي بعد فترة قصيرة، ويمكن استخدام كل رابط مرة واحدة فقط.';
      act.textContent = 'الدخول إلى حسابي';
      act.href = 'account/';
      second.hidden = false;
      second.textContent = 'إعادة تعيين كلمة المرور';
      second.href = 'account/';
      $('accountState').textContent = 'رابط غير صالح';
    }
  }

  function consumeLink(link) {
    if (!window.Auth || !window.Auth.configured()) return;
    if (link.type === 'recovery') {
      showRecovery();
      if (link.tokenHash) {
        window.Auth.client().then(function (c) {
          return c.auth.verifyOtp({ token_hash: link.tokenHash, type: 'recovery' });
        }).then(function (res) {
          if (res.error) showResult('expired', res.error.message);
        }).catch(function (err) { showResult('expired', err.message); });
      } else if (link.code) {
        window.Auth.client().then(function (c) { return c.auth.exchangeCodeForSession(link.code); })
          .catch(function () { showResult('expired'); });
      }
      return;
    }

    if (link.tokenHash || link.code) {
      window.Auth.client().then(function (c) {
        if (link.code) return c.auth.exchangeCodeForSession(link.code);
        return c.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
      }).then(function (res) {
        if (res && res.error) { showResult('expired', res.error.message); return; }
        showResult(link.type === 'email_change' ? 'email_change' : 'signup');
        if (window.AuthUI) window.AuthUI.refresh();
      }).catch(function (err) { showResult('expired', err.message); });
      return;
    }

    // الرابط القديم (implicit): الجلسة تأتي في العنوان ويتولاها العميل
    window.Auth.getSession().then(function (session) {
      if (!session) { showResult('expired'); return; }
      showResult(link.type === 'email_change' ? 'email_change' : 'signup');
      if (window.AuthUI) window.AuthUI.refresh();
    }).catch(function () { showResult('expired'); });
  }


  /* ---------- إعادة إرسال رسالة التأكيد ---------- */
  var RESEND_WAIT_MS = 60000;

  function resendWaitLeft() {
    var last = 0;
    try { last = parseInt(localStorage.getItem('resend.at') || '0', 10) || 0; } catch (e) { last = 0; }
    return Math.max(0, RESEND_WAIT_MS - (Date.now() - last));
  }

  function resendNote(msg, kind) {
    var el = $('resendStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'hint' + (kind ? ' ' + kind : '');
  }

  function resendConfirmation() {
    var emailInput = $('signupForm') && !$('signupForm').hidden ? $('signupEmail') : $('signinEmail');
    var email = (emailInput && emailInput.value || '').trim();
    if (!email) { resendNote('اكتب بريدك أولًا في الحقل أعلاه.', 'err'); return; }

    var left = resendWaitLeft();
    if (left > 0) {
      resendNote('أُرسلت رسالة قبل قليل. انتظر ' + Math.ceil(left / 1000) + ' ثانية قبل طلب أخرى.', 'err');
      return;
    }
    var gateR = window.TurnstileGate;
    var boxR = document.getElementById('tsResend');
    if (boxR && boxR.hidden) boxR.hidden = false;
    resendNote('جارٍ التحقق…');
    // ودجة إعادة الإرسال تُركّب عند الطلب ثم ننتظر رمزها
    var tokenR = gateR ? gateR.ensureToken('tsResend', 30000) : Promise.resolve('');
    // الحدّ الحقيقي في القاعدة: عدّاد واحد لكل مستخدم عبر كل الإجراءات
    Promise.all([tokenR.then(function (tok) { return window.Auth.checkAuthEmail('resend', email, tok).then(function (r) { return [r, tok]; }); })]).then(function (outer) {
      var pair = outer[0];
      var r = pair[0];
      var tok = pair[1];
      if (r && r.ok === false) {
        var mins = Math.ceil((r.wait_seconds || 60) / 60);
        var why = r.reason === 'hourly'
          ? 'بلغت الحد الأقصى (4 رسائل في الساعة) لهذا الحساب. تقدر تجرّب بعد حوالي ' + mins + ' دقيقة.'
          : 'أُرسلت رسالة قبل قليل. جرّب بعد حوالي ' + mins + ' دقيقة.';
        var e = new Error(why);
        e.limited = true;
        throw e;
      }
      if (gateR && !tok) {
        var e2 = new Error('أكمل التحقق من الإنسان ثم اضغط الزر مرة أخرى.');
        e2.limited = true;
        throw e2;
      }
      return window.Auth.resendConfirmation(email, tok || '');
    })
      .then(function () {
        try { localStorage.setItem('resend.at', String(Date.now())); } catch (e) {}
        resendNote('أرسلنا رسالة تأكيد جديدة إلى ' + email + '. افتح الرابط فيها. يمكنك طلب رسالة أخرى بعد 10 دقائق، وبحد أقصى 4 رسائل في الساعة لهذا الحساب.', 'ok');
      })
      .catch(function (err) {
        var m = err.message || '';
        if (err.limited) {
          resendNote(m, 'err');
        } else if (/already confirmed|already registered/i.test(m)) {
          resendNote('هذا البريد مؤكَّد بالفعل. سجّل الدخول مباشرة.', 'err');
        } else if (/captcha/i.test(m)) {
          resendNote('تعذّر التحقق من الإنسان. أكمل التحقق ثم أعد المحاولة.', 'err');
        } else {
          var cls = window.Auth.emailError ? window.Auth.emailError(err) : { kind: 'other', message: m };
          resendNote(cls.message, 'err');
          if (cls.kind === 'send') console.error('AUTH_EMAIL_SEND_FAILURE', m);
        }
      });
  }

  function refresh() {
    if (!window.Auth || !window.Auth.configured()) {
      $('accountState').textContent = 'غير مُهيّأ';
      setStatus('authHint', 'لم يُضبط اتصال Supabase في هذا البناء بعد.', 'err');
      return;
    }
    window.Auth.getSession().then(function (session) {
      if (!session) { paint(null, null); return null; }
      return window.Auth.getProfile().then(function (profile) {
        paint(session, profile);
        return null;
      }).catch(function () { paint(session, null); });
    }).catch(function (err) {
      setStatus('authHint', 'تعذّر قراءة الجلسة: ' + err.message, 'err');
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var link = initialLink;
    if (link.error) {
      showResult('expired', link.desc || '');
    } else if (link.type) {
      consumeLink(link);
    } else if (/type=recovery/.test(location.hash) && window.Auth && window.Auth.configured()) {
      window.Auth.client().then(function (c) {
        c.auth.onAuthStateChange(function (event) {
          if (event === 'PASSWORD_RECOVERY') showRecovery();
        });
        showRecovery();
      }).catch(function () {});
    }

    /* رسالة وصلت من صفحة أخرى (مثل الإبلاغ بلا حساب) */
    try {
      var notice = sessionStorage.getItem('auth.notice');
      if (notice) {
        sessionStorage.removeItem('auth.notice');
        if ($('signinStatus')) setStatus('signinStatus', notice, 'err');
      }
    } catch (e) { /* تجاهل */ }

    if ($('resendBtn')) $('resendBtn').addEventListener('click', resendConfirmation);

    if ($('newEmail')) $('newEmail').addEventListener('focus', function () { showPanelGate('tsEmail'); });
    if ($('changeEmailBtn')) $('changeEmailBtn').addEventListener('click', function () { showPanelGate('tsEmail'); });
    if ($('newPassword')) $('newPassword').addEventListener('focus', function () { showPanelGate('tsPassword'); });
    if ($('changePasswordBtn')) $('changePasswordBtn').addEventListener('click', function () { showPanelGate('tsPassword'); });
    if ($('sendResetBtn')) $('sendResetBtn').addEventListener('click', function () { showPanelGate('tsReset'); });

    var rf = $('recoveryForm');
    if (rf) {
      rf.addEventListener('submit', function (e) {
        e.preventDefault();
        var pw = $('recoveryPassword').value;
        if (pw.length < 6) { setStatus('recoveryStatus', 'كلمة المرور ٦ أحرف على الأقل.', 'err'); return; }
        if (pw !== $('recoveryConfirm').value) { setStatus('recoveryStatus', 'الكلمتان غير متطابقتين.', 'err'); return; }
        setStatus('recoveryStatus', 'جارٍ الحفظ…');
        window.Auth.client().then(function (c) {
          return c.auth.updateUser({ password: pw });
        }).then(function (res) {
          if (res.error) throw new Error(res.error.message);
          setStatus('recoveryStatus', 'تم تعيين كلمة المرور. يمكنك استخدامها الآن.', 'ok');
          showResult('recovery_done');
          history.replaceState(null, '', location.pathname);
          setTimeout(refresh, 1200);
        }).catch(function (err) {
          setStatus('recoveryStatus', 'تعذّر الحفظ: ' + err.message, 'err');
        });
      });
    }

    document.querySelectorAll('#authTabs [data-mode]').forEach(function (b) {
      b.addEventListener('click', function () { setMode(b.dataset.mode); });
    });

    $('signinForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var tsMsg = window.TurnstileGate ? window.TurnstileGate.requireToken('signinTurnstile') : '';
      if (tsMsg) { setStatus('signinStatus', tsMsg, 'err'); return; }
      setStatus('signinStatus', 'جارٍ الدخول…');
      window.Auth.signIn($('signinEmail').value.trim(), $('signinPassword').value,
        window.TurnstileGate ? window.TurnstileGate.token('signinTurnstile') : '')
        .then(function () { return refresh(); })
        .then(function () { if (window.AuthUI) window.AuthUI.refresh(); setStatus('signinStatus', 'تم الدخول.', 'ok'); })
        .catch(function (err) {
          setStatus('signinStatus', 'تعذّر الدخول: ' + err.message, 'err');
          /* الرمز يُستهلك بعد كل محاولة: نصفّره لتصبح المحاولة التالية ممكنة بلا تحديث الصفحة */
          if (window.TurnstileGate) window.TurnstileGate.reset('signinTurnstile');
        });
    });

    /* نسيت كلمة السر: نطلب الرابط من Supabase. الرسالة واحدة سواء وُجد الحساب أم لا. */
    if ($('forgotBtn')) $('forgotBtn').addEventListener('click', function () {
      $('signinForm').hidden = true;
      $('forgotForm').hidden = false;
      if (window.TurnstileGate) window.TurnstileGate.mount('forgotTurnstile');
      if ($('forgotEmail')) $('forgotEmail').focus();
    });
    if ($('forgotCancel')) $('forgotCancel').addEventListener('click', function () {
      $('forgotForm').hidden = true;
      $('signinForm').hidden = false;
    });
    if ($('forgotForm')) $('forgotForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var email = ($('forgotEmail').value || '').trim();
      var tsMsg = window.TurnstileGate ? window.TurnstileGate.requireToken('forgotTurnstile') : '';
      if (tsMsg) { setStatus('forgotStatus', tsMsg, 'err'); return; }
      setStatus('forgotStatus', 'جارٍ الإرسال…');
      var redirectTo = location.origin + location.pathname.replace(/[^/]*$/, '');
      window.Auth.resetPassword(email, window.TurnstileGate ? window.TurnstileGate.token('forgotTurnstile') : '', redirectTo)
        .then(function () {
          setStatus('forgotStatus', 'إن كان هذا البريد مسجّلًا فستصلك رسالة فيها رابط تعيين كلمة المرور. تحقّق من صندوق الوارد.', 'ok');
        })
        .catch(function (err) {
          setStatus('forgotStatus', 'تعذّر الإرسال: ' + err.message, 'err');
          if (window.TurnstileGate) window.TurnstileGate.reset('forgotTurnstile');
        });
    });

    $('signupForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var tsMsg2 = window.TurnstileGate ? window.TurnstileGate.requireToken('signupTurnstile') : '';
      if (tsMsg2) { setStatus('signupStatus', tsMsg2, 'err'); return; }
      setStatus('signupStatus', 'جارٍ إنشاء الحساب…');
      window.Auth.signUp($('signupEmail').value.trim(), $('signupPassword').value, $('signupName').value.trim(),
        window.TurnstileGate ? window.TurnstileGate.token('signupTurnstile') : '')
        .then(function (data) {
          if (data && data.session) {
            return refresh().then(function () {
              if (window.AuthUI) window.AuthUI.refresh();
              setStatus('signupStatus', 'تم إنشاء الحساب وتسجيل الدخول.', 'ok');
            });
          }
          setStatus('signupStatus', 'أنشأنا الحساب. افتح رسالة التأكيد في بريدك ثم سجّل الدخول.', 'ok');
        if ($('resendZone')) $('resendZone').hidden = false;
          return null;
        })
        .catch(function (err) {
          if (window.TurnstileGate) window.TurnstileGate.reset('signupTurnstile');
          var cls = window.Auth.emailError ? window.Auth.emailError(err) : { kind: 'other', message: err.message };
          if (cls.kind === 'send') console.error('AUTH_EMAIL_SEND_FAILURE', err.message);
          setStatus('signupStatus', (cls.kind === 'other' ? 'تعذّر إنشاء الحساب: ' + cls.message : cls.message), 'err');
        });
    });

    /* حذف الحساب: خطوتان، ولا يُفعّل الزر النهائي قبل الإقرار */
    var delBtn = $('deleteAccountBtn');
    var delBox = $('deleteAccountConfirm');
    var delAck = $('deleteAccountAck');
    var delFinal = $('deleteAccountFinal');
    if (delBtn && delBox && delAck && delFinal) {
      delBtn.addEventListener('click', function () {
        delBox.hidden = false;
        delAck.checked = false;
        delFinal.disabled = true;
        delBtn.disabled = true;
        setStatus('deleteAccountStatus', 'اقرأ التحذير وأكّد الحذف.');
      });
      delAck.addEventListener('change', function () {
        delFinal.disabled = !delAck.checked;
      });
      $('deleteAccountCancel').addEventListener('click', function () {
        delBox.hidden = true;
        delBtn.disabled = false;
        setStatus('deleteAccountStatus', '');
      });
      delFinal.addEventListener('click', function () {
        if (!delAck.checked) return;
        delFinal.disabled = true;
        setStatus('deleteAccountStatus', 'جارٍ حذف الحساب…');
        window.Auth.deleteAccount().then(function (r) {
          /* الحساب محذوف في الحالتين؛ تفاصيل التنظيف للمطوّر لا للقارئ */
          if (r && r.clear_failed && r.clear_failed.length && window.console) {
            console.warn('[delete-account] بقيت مراجع لم تُفرَّغ', r.clear_failed);
          }
          setStatus('deleteAccountStatus', 'حُذف الحساب نهائيًا. شكرًا لقراءتك.', 'ok');
          window.Auth.signOut().then(function () {
            if (window.AuthUI) window.AuthUI.refresh();
            setTimeout(function () { location.href = './'; }, 2500);
          });
        }).catch(function (err) {
          delFinal.disabled = false;
          setStatus('deleteAccountStatus', 'لم يُحذف الحساب: ' + err.message, 'err');
        });
      });
    }

    $('signOutBtn').addEventListener('click', function () {
      setStatus('accountStatus', 'جارٍ الخروج…');
      window.Auth.signOut().then(function () {
        setStatus('accountStatus', 'تم الخروج.', 'ok');
        if (window.AuthUI) window.AuthUI.refresh();
        return refresh();
      }).catch(function (err) { setStatus('accountStatus', 'تعذّر الخروج: ' + err.message, 'err'); });
    });

    refresh();
  });
})();
