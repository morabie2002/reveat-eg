/* ============================================================
   profile.js — الملف الشخصي: صورة، اسم، قراءات، ألقاب وشارات،
   تغيير البريد وكلمة المرور.
   ------------------------------------------------------------
   كل شيء مبني على بيانات حقيقية: الشارات تُحسب من جدول chapter_reads،
   والألقاب من profile_grants الممنوحة من الإدارة فقط. لا شيء يُختلق.
   ============================================================ */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var MAX_AVATAR = 512 * 1024;
  var READ_BADGES = [
    { key: 'first', need: 1, label: 'البداية', note: 'أول فصل تُكمله' },
    { key: 'regular', need: 5, label: 'قارئ منتظم', note: '٥ فصول' },
    { key: 'devoted', need: 25, label: 'قارئ نهم', note: '٢٥ فصلًا' },
    { key: 'library', need: 100, label: 'مكتبة متنقّلة', note: '١٠٠ فصل' }
  ];
  var state = { session: null, profile: null, client: null };

  function setStatus(id, msg, kind) {
    var n = $(id);
    if (!n) return;
    n.textContent = msg || '';
    n.className = 'status' + (kind ? ' ' + kind : '');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function roleLabel(role) {
    var roles = (window.ACCESS_MODEL && window.ACCESS_MODEL.roles) || [];
    for (var i = 0; i < roles.length; i++) if (roles[i].key === role) return roles[i].label;
    return role || 'قارئ';
  }

  function paintIdentity() {
    var p = state.profile || {};
    var email = (state.session && state.session.user && state.session.user.email) || '';
    $('profileName').textContent = p.display_name || email.split('@')[0] || 'قارئ';
    $('profileEmail').textContent = email;
    $('displayNameInput').value = p.display_name || '';

    var avatar = p.avatar_url;
    if (avatar) {
      $('avatarImg').src = avatar;
      $('avatarImg').hidden = false;
      $('avatarFallback').hidden = true;
    } else {
      $('avatarImg').hidden = true;
      $('avatarFallback').hidden = false;
      $('avatarFallback').textContent = (p.display_name || email || '؟').trim().charAt(0).toUpperCase();
    }

    var chips = [];
    chips.push('<span class="role-chip">' + esc(roleLabel(p.role)) + '</span>');
    if (p.is_active === false) chips.push('<span class="role-chip role-chip-off">موقوف</span>');
    $('profileChips').innerHTML = chips.join('');
  }

  function loadReads() {
    var c = state.client, uid = state.session.user.id;
    return c.from('chapter_reads')
      .select('novel_slug, chapter_id, completed, first_read_at', { count: 'exact' })
      .eq('user_id', uid)
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        var rows = res.data || [];
        var done = rows.filter(function (r) { return r.completed; });
        var novels = {};
        done.forEach(function (r) { novels[r.novel_slug] = true; });
        var count = done.length;
        $('readStats').innerHTML =
          '<div class="stat"><strong>' + count + '</strong><span>فصلًا أكملته</span></div>' +
          '<div class="stat"><strong>' + Object.keys(novels).length + '</strong><span>رواية</span></div>' +
          '<div class="stat"><strong>' + rows.length + '</strong><span>فصلًا فتحته</span></div>';

        var earned = READ_BADGES.filter(function (b) { return count >= b.need; });
        var next = READ_BADGES.filter(function (b) { return count < b.need; })[0];
        $('readBadges').innerHTML = (earned.length
          ? earned.map(function (b) {
              return '<span class="badge-earned" title="' + esc(b.note) + '">' + esc(b.label) + '</span>';
            }).join('')
          : '<p class="hint">لم تُكمل أي فصل بعد. أول فصل تُكمله يمنحك شارة «البداية».</p>') +
          (next ? '<p class="hint">التالي: ' + esc(next.label) + ' بعد ' + next.need + ' فصلًا (باقي ' + (next.need - count) + ').</p>' : '');
      });
  }

  function loadGrants() {
    var c = state.client, uid = state.session.user.id;
    return c.from('profile_grants')
      .select('kind, key, label, source, granted_at')
      .eq('user_id', uid)
      .order('granted_at', { ascending: true })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        var rows = res.data || [];
        if (!rows.length) {
          $('grantedBadges').innerHTML = '<p class="hint">لا ألقاب ولا شارات ممنوحة بعد.</p>';
          return;
        }
        var titles = rows.filter(function (r) { return r.kind === 'title'; });
        var badges = rows.filter(function (r) { return r.kind === 'badge'; });
        $('grantedBadges').innerHTML =
          (titles.length ? '<div class="grant-row"><span class="grant-label">ألقاب</span>' +
            titles.map(function (t) { return '<span class="title-chip">' + esc(t.label) + '</span>'; }).join('') + '</div>' : '') +
          (badges.length ? '<div class="grant-row"><span class="grant-label">شارات</span>' +
            badges.map(function (b) { return '<span class="badge-earned">' + esc(b.label) + '</span>'; }).join('') + '</div>' : '');
      });
  }

  function uploadAvatar(file) {
    if (!file) return;
    if (['image/png', 'image/jpeg', 'image/webp'].indexOf(file.type) === -1) {
      setStatus('avatarStatus', 'الأنواع المسموحة: PNG أو JPEG أو WebP.', 'err');
      return;
    }
    if (file.size > MAX_AVATAR) {
      setStatus('avatarStatus', 'الحجم أكبر من 512 كيلوبايت. اختر صورة أصغر.', 'err');
      return;
    }
    setStatus('avatarStatus', 'جارٍ الرفع…');
    /* نلتقط الرابط القديم قبل الرفع: تحديث الجلسة بعد الحفظ يجعل
       state.profile يشير إلى الصورة الجديدة، فلا تُحذف القديمة أبدًا. */
    var previousUrl = (state.profile && state.profile.avatar_url) || '';
    var uid = state.session.user.id;
    var ext = file.type === 'image/png' ? 'png' : (file.type === 'image/webp' ? 'webp' : 'jpg');
    var path = uid + '/avatar-' + Date.now() + '.' + ext;
    var c = state.client;
    c.storage.from('avatars').upload(path, file, { upsert: true, contentType: file.type })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        var pub = c.storage.from('avatars').getPublicUrl(path).data.publicUrl;
        return c.rpc('update_my_profile', { new_display_name: null, new_avatar_url: pub }).then(function (r) {
          return { r: r, pub: pub };
        });
      })
      .then(function (out) {
        if (out.r && out.r.error) throw new Error(out.r.error.message);
        /* الصورة القديمة تُحذف بعد نجاح الجديدة: المخزن يسمح للمستخدم
           بحذف كائناته في مجلده، فلا تتراكم صورة لكل تغيير. */
        var oldUrl = previousUrl;
        var mark = '/storage/v1/object/public/avatars/';
        if (oldUrl && oldUrl.indexOf(mark) > -1) {
          var oldPath = decodeURIComponent(oldUrl.split(mark)[1] || '');
          if (oldPath && oldPath !== path) {
            c.storage.from('avatars').remove([oldPath]).then(function (rm) {
              if (rm && rm.error && window.console) console.warn('[avatars] لم تُحذف الصورة القديمة', rm.error.message);
            });
          }
        }
        setStatus('avatarStatus', 'تم تحديث صورتك.', 'ok');
        return window.Auth.getProfile();
      })
      .then(function (p) { state.profile = p; paintIdentity(); if (window.AuthUI) window.AuthUI.refresh(); })
      .catch(function (err) { setStatus('avatarStatus', 'تعذّر الرفع: ' + err.message, 'err'); });
  }

  function saveName() {
    var name = $('displayNameInput').value.trim();
    if (!name) { setStatus('nameStatus', 'اكتب اسمًا أولًا.', 'err'); return; }
    setStatus('nameStatus', 'جارٍ الحفظ…');
    state.client.rpc('update_my_profile', { new_display_name: name, new_avatar_url: null })
      .then(function (res) {
        if (res.error) throw new Error(res.error.message);
        setStatus('nameStatus', 'تم الحفظ.', 'ok');
        return window.Auth.getProfile();
      })
      .then(function (p) { state.profile = p; paintIdentity(); if (window.AuthUI) window.AuthUI.refresh(); })
      .catch(function (err) { setStatus('nameStatus', 'تعذّر الحفظ: ' + err.message, 'err'); });
  }


  /* رمز التحقق من الإنسان: كل نداء مصادقة يحتاجه بعد تشغيل CAPTCHA */
  function captcha(el, statusEl) {
    var gate = window.TurnstileGate;
    if (!gate) return '';
    var msg = gate.requireToken(el);
    if (msg) {
      setStatus(statusEl, msg, 'err');
      return null;
    }
    /* نأخذ رمز نفس الودجة التي تحققنا منها، لا ودجة أخرى */
    return gate.token(el);
  }

  function resetCaptcha(el) {
    if (window.TurnstileGate) window.TurnstileGate.reset(el);
  }

  function changeEmail() {
    var email = $('newEmail').value.trim();
    if (!email) { setStatus('emailStatus', 'اكتب البريد الجديد.', 'err'); return; }
    captcha('tsEmail', 'emailStatus').then(function (tok) {
    if (tok === null) return;
    var curAddr = (state.session && state.session.user && state.session.user.email) || email;
    var limit = window.Auth.checkAuthEmail('email_change', curAddr, tok).then(function (r) {
      if (r && r.ok === false) {
        var mins = Math.ceil((r.wait_seconds || 60) / 60);
        throw new Error(r.reason === 'hourly'
          ? 'بلغت الحد الأقصى (4 رسائل في الساعة) لهذا الحساب. تقدر تجرّب بعد حوالي ' + mins + ' دقيقة.'
          : 'أُرسلت رسالة قبل قليل. جرّب بعد حوالي ' + mins + ' دقيقة.');
      }
      return null;
    });
    setStatus('emailStatus', 'جارٍ الإرسال…');
    limit.then(function () {
      var optsEmail = { emailRedirectTo: (window.Auth && window.Auth.accountUrl ? window.Auth.accountUrl() : undefined) };
      if (tok) optsEmail.captchaToken = tok;
      return state.client.auth.updateUser({ email: email }, optsEmail);
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      setStatus('emailStatus',
        'أرسلنا رابط تأكيد إلى ' + email + '. البريد الجديد يصبح فعّالًا بعد تأكيدك من الرسالة، وستصلك بعدها رسالة تنبيه على بريدك الحالي.', 'ok');
      resetCaptcha('tsEmail');
    }).catch(function (err) {
      var cls = window.Auth.emailError ? window.Auth.emailError(err) : { kind: 'other', message: err.message };
      if (cls.kind === 'send') console.error('AUTH_EMAIL_SEND_FAILURE', err.message);
      setStatus('emailStatus', cls.message, 'err');
    });
    });
  }

  function changePassword() {
    var pw = $('newPassword').value;
    if (!pw || pw.length < 6) { setStatus('passwordStatus', 'كلمة المرور ٦ أحرف على الأقل.', 'err'); return; }
    captcha('tsPassword', 'passwordStatus').then(function (tok) {
    if (tok === null) return;
    setStatus('passwordStatus', 'جارٍ التغيير…');
    /* نداء مباشر إلى GoTrue بدل عميل supabase-js: هذا الأخير قد يعلق
       بعد التنقّل داخل الموقع، فيبقى الزر على «جارٍ التغيير…» بلا نهاية. */
    var cfg = window.SUPABASE_CONFIG || {};
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 15000);
    fetch(String(cfg.url).replace(/\/$/, '') + '/auth/v1/user', {
      method: 'PUT',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.anonKey || '',
        Authorization: 'Bearer ' + (state.session && state.session.access_token ? state.session.access_token : '')
      },
      body: JSON.stringify({ password: pw, gotrue_meta_security: tok ? { captcha_token: tok } : undefined })
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = {};
        try { j = t ? JSON.parse(t) : {}; } catch (e) { j = {}; }
        if (!r.ok) throw new Error(j.msg || j.message || ('HTTP ' + r.status));
        return j;
      });
    }).then(function () {
      clearTimeout(timer);
      $('newPassword').value = '';
      setStatus('passwordStatus', 'تم تغيير كلمة المرور، وأُرسلت رسالة تنبيه إلى بريدك.', 'ok');
      resetCaptcha('tsPassword');
    }).catch(function (err) {
      clearTimeout(timer);
      setStatus('passwordStatus', 'تعذّر: ' + (err && err.name === 'AbortError' ? 'انتهت المهلة، أعد المحاولة.' : err.message), 'err');
    });
    });
  }

  function sendReset() {
    var email = (state.session.user && state.session.user.email) || '';
    if (!email) return;
    captcha('tsReset', 'passwordStatus').then(function (tokReset) {
    if (tokReset === null) return;
    var limit = window.Auth.checkAuthEmail('reset', email, tokReset).then(function (r) {
      if (r && r.ok === false) {
        var mins = Math.ceil((r.wait_seconds || 60) / 60);
        throw new Error(r.reason === 'hourly'
          ? 'بلغت الحد الأقصى (4 رسائل في الساعة) لهذا الحساب. تقدر تجرّب بعد حوالي ' + mins + ' دقيقة.'
          : 'أُرسلت رسالة قبل قليل. جرّب بعد حوالي ' + mins + ' دقيقة.');
      }
      return null;
    });
    setStatus('passwordStatus', 'جارٍ الإرسال…');
    var back = new URL('account.html?mode=recovery', document.baseURI).href;
    limit.then(function () {
      return state.client.auth.resetPasswordForEmail(email, { redirectTo: back, captchaToken: tokReset });
    }).then(function (res) {
      if (res.error) throw new Error(res.error.message);
      setStatus('passwordStatus', 'أرسلنا رابط تغيير كلمة المرور إلى بريدك.', 'ok');
    }).catch(function (err) {
      var cls = window.Auth.emailError ? window.Auth.emailError(err) : { kind: 'other', message: err.message };
      if (cls.kind === 'send') console.error('AUTH_EMAIL_SEND_FAILURE', err.message);
      setStatus('passwordStatus', cls.message, 'err');
    });
    });
  }

  function bind() {
    $('avatarInput').addEventListener('change', function (e) { uploadAvatar(e.target.files[0]); });
    $('saveNameBtn').addEventListener('click', saveName);
    $('changeEmailBtn').addEventListener('click', changeEmail);
    $('changePasswordBtn').addEventListener('click', changePassword);
    $('sendResetBtn').addEventListener('click', sendReset);
  }

  window.ProfilePage = {
    load: function (session, profile) {
      state.session = session;
      state.profile = profile;
      if (!session) return;
      window.Auth.client().then(function (c) {
        state.client = c;
        /* نقرأ الملف من القاعدة قبل الرسم: ما يمرّره المتصل قد يكون نسخة قديمة،
           فتظهر الحروف الأولى بدل الصورة رغم أن الصورة موجودة. */
        return window.Auth.getProfile().then(function (fresh) {
          if (fresh) state.profile = fresh;
        }).catch(function () {});
      }).then(function () {
        paintIdentity();
        bind();
        if ($('readStats')) loadReads().catch(function (e) {
          $('readStats').innerHTML = '<p class="hint">تعذّر تحميل القراءات: ' + esc(e.message) + '</p>';
        });
        if ($('grantedBadges')) loadGrants().catch(function () {
          $('grantedBadges').innerHTML = '<p class="hint">تعذّر تحميل الألقاب.</p>';
        });
      });
      if ($('mailHint')) $('mailHint').textContent = 'تغيير البريد يحتاج تأكيدًا من البريد الجديد. روابط التأكيد تعتمد على إعدادات الروابط في Supabase.';
    }
  };
})();
