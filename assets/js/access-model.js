/* ============================================================
   access-model.js — الأدوار والصلاحيات كما هي في المشروع
   ------------------------------------------------------------
   منقولة حرفياً من permissions.json (المفاتيح والتسميات العربية).
   هذا عرضٌ فقط لرسم الاختيارات؛ القاعدة (Supabase + RLS) تفرض الصلاحية.
   ============================================================ */
window.ACCESS_MODEL = {
  "roles": [
    {
      "key": "owner",
      "label": "المالك",
      "note": "Everything, always. Only one account should hold it."
    },
    {
      "key": "admin",
      "label": "مدير",
      "note": "Everything except changing roles and permissions."
    },
    {
      "key": "moderator",
      "label": "مشرف",
      "note": "Only the permissions listed in the profile."
    },
    {
      "key": "reader",
      "label": "قارئ",
      "note": "No admin access. Default for every new sign-up."
    }
  ],
  "permissions": [
    {
      "key": "novels.manage",
      "label": "إدارة الروايات",
      "description": "إضافة وتعديل وحذف الروايات"
    },
    {
      "key": "chapters.manage",
      "label": "إدارة الفصول",
      "description": "إضافة وتعديل وحذف الفصول"
    },
    {
      "key": "users.view",
      "label": "عرض المستخدمين",
      "description": "الاطلاع على قائمة المستخدمين وبياناتهم"
    },
    {
      "key": "users.manage",
      "label": "إدارة المستخدمين",
      "description": "إيقاف أو تعديل حسابات القراء"
    },
    {
      "key": "submissions.review",
      "label": "مراجعة طلبات الكتّاب",
      "description": "قبول أو رفض الروايات المقدَّمة"
    },
    {
      "key": "comments.moderate",
      "label": "الإشراف على التعليقات",
      "description": "حذف أو إخفاء التعليقات"
    },
    {
      "key": "donations.view",
      "label": "عرض التبرعات",
      "description": "الاطلاع على سجل التبرعات"
    },
    {
      "key": "stats.view",
      "label": "عرض الإحصائيات",
      "description": "الاطلاع على إحصائيات الموقع"
    },
    {
      "key": "settings.manage",
      "label": "إعدادات الموقع",
      "description": "تعديل إعدادات الموقع العامة"
    },
    {
      "key": "moderators.manage",
      "label": "إدارة المشرفين",
      "description": "إنشاء مشرفين وتعديل صلاحياتهم"
    }
  ]
};
