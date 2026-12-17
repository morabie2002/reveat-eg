/* تهيئة المظهر قبل الرسم: تفادي وميض الثيم */
(function () {
  try {
    document.documentElement.dataset.theme = localStorage.getItem('site.theme') || 'dark';
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
  }
})();
