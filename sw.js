/* ============================================================
   sw.js — عمل الموقع دون إنترنت بعد أول زيارة
   ============================================================ */
const VERSION = 'v12';
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = `data-${VERSION}`;

const SHELL = [
  './',
  './',
  './novel/',
  './reader/',
  './manifest.webmanifest',
  './assets/css/style.css',
  './assets/js/site.js',
  './assets/js/home.js',
  './assets/js/novel.js',
  './assets/js/reader.js',
  './assets/js/comments.js',
  './assets/js/auth.js',
  './assets/vendor/supabase.js',
  './assets/js/auth-ui.js',
  './assets/js/account.js',
  './assets/js/search.js',
  './assets/brand/wordmark.png',
  './assets/icons/icon-192.png'
];

/* استجابة فشل صريحة بدل صفحة HTML تُقدَّم كأنها ملف */
function offline() {
  return new Response('', { status: 504, statusText: 'offline' });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // لوحة التحكم: من الشبكة دائماً (تعمل مع GitHub API)
  if (url.pathname.endsWith('/admin/') || url.pathname.endsWith('/admin/index.html')) {
    event.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }

  // بيانات الروايات: من الشبكة أولاً حتى تظهر التحديثات، ثم من الذاكرة
  if (url.pathname.includes('/data/')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(DATA_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || offline()))
    );
    return;
  }

  // الصور والأيقونات: من الذاكرة أولاً (نادراً ما تتغيّر)
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req, copy));
          return res;
        }).catch(() => caches.match('./'));
      })
    );
    return;
  }

  // HTML وJS وCSS: من الشبكة أولاً حتى يصل كل نشر جديد، ثم من الذاكرة دون إنترنت
  event.respondWith(
    /* cache:'reload' يتجاوز كاش المتصفح (GitHub Pages يخزّن الصفحات دقائق)،
       فيصل آخر نشر مع أول تنقّل بلا تحديث يدوي ولا مسح كاش. */
    fetch(req)
      .then((res) => {
        /* لا نضع استجابة خطأ أو صفحة HTML مكان ملف JS/CSS */
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req, copy));
          return res;
        }
        /* ردّ خطأ من الشبكة (503/504/500): النسخة المحفوظة أفضل من ملف مكسور */
        return caches.match(req).then((hit) => hit || res);
      })
      .catch(() => caches.match(req).then((hit) => {
        if (hit) return hit;
        /* صفحة HTML بدل ملف JS كانت تُنفَّذ كسكربت فتفشل صامتة،
           وهذا سبب اختفاء أقسام كاملة في أول زيارة ثم ظهورها بعد تحديث.
           الآن: التنقّل فقط يسقط على ./، وأي ملف آخر يفشل بخطأ صريح. */
        if (req.mode === 'navigate') return caches.match('./');
        return offline();
      }))
  );
});

/* طلب التحديث من الشريط: لا ننتظر إغلاق التبويبات */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

/* ---------- تنبيهات الويب ----------
   الحمل يصل صغيرًا (عنوان ونص ورابط)، والحد نحو 4 كيلوبايت. */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = String(data.title || 'روايات EG').slice(0, 80);
  const body = String(data.body || '').slice(0, 160);
  const url = String(data.url || './').slice(0, 300);
  event.waitUntil(self.registration.showNotification(title, {
    body: body,
    icon: './assets/icons/icon-192.png',
    badge: './assets/icons/icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: data.tag ? String(data.tag).slice(0, 60) : undefined,
    data: { url: url }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.indexOf(self.location.origin) === 0) {
          if (c.navigate) c.navigate(url).catch(() => {});
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
