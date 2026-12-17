/* ============================================================
   supabase-config.js — إعدادات ربط Supabase (مشروع RewayatEG)
   ------------------------------------------------------------
   القيمتان مأخوذتان من config.json الذي يوفّره المشروع:
     VITE_SUPABASE_URL      = supabase_url
     VITE_SUPABASE_ANON_KEY = supabase_anon_key (مفتاح publishable عام،
                              مصمّم للاستخدام في المتصفح)
   الحماية الحقيقية في سياسات RLS على الجداول، لا في إخفاء المفتاح.
   ============================================================ */
window.SUPABASE_CONFIG = {
  project: "RewayatEG",
  url: "https://qckefrvwbsspldsjceod.supabase.co",
  anonKey: "sb_publishable_OQkPsDxSW6m5C41y2YyFLg_rXNNiJ8r"
};
