#!/usr/bin/env bash
# نشر الموقع على GitHub Pages بأمر واحد.
# الاستخدام:  GH_TOKEN=github_pat_xxx ./publish.sh [اسم-المستودع]
# التوكن: Fine-grained token بصلاحيات Contents: Read and write و Pages: Read and write
# (أو كلاسيكي بصلاحية repo). لا يُخزَّن في أي ملف.
set -euo pipefail

REPO_NAME="${1:-reveayat-eg}"
: "${GH_TOKEN:?ضع التوكن في المتغير GH_TOKEN أولاً}"

api() { curl -sS -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" "$@"; }

OWNER=$(api https://api.github.com/user | sed -n 's/.*"login": *"\([^"]*\)".*/\1/p' | head -1)
[ -n "$OWNER" ] || { echo "تعذّر قراءة اسم الحساب من التوكن"; exit 1; }
echo "الحساب: $OWNER · المستودع: $REPO_NAME"

# 1) إنشاء المستودع إن لم يكن موجوداً
if ! api "https://api.github.com/repos/$OWNER/$REPO_NAME" | grep -q '"full_name"'; then
  api -X POST https://api.github.com/user/repos \
    -d "{\"name\":\"$REPO_NAME\",\"description\":\"روايات EG — موقع قراءة روايات عربية\",\"private\":false,\"has_issues\":true}" >/dev/null
  echo "أُنشئ المستودع."
else
  echo "المستودع موجود مسبقاً."
fi

# 2) رفع الملفات
git init -q 2>/dev/null || true
git config user.name "$OWNER"; git config user.email "$OWNER@users.noreply.github.com"
git add -A
git commit -q -m "روايات EG — النسخة الأولى" 2>/dev/null || echo "لا تغييرات جديدة للالتزام بها."
git branch -M main
git remote remove origin 2>/dev/null || true
git remote add origin "https://github.com/$OWNER/$REPO_NAME.git"
# دفع بلا كتابة التوكن في سطر الأوامر
ASKPASS=$(mktemp); printf '#!/bin/sh\necho "%s"\n' "$GH_TOKEN" > "$ASKPASS"; chmod +x "$ASKPASS"
GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0 git push -q -u origin main
rm -f "$ASKPASS"
echo "تم الرفع."

# 3) تشغيل GitHub Pages من GitHub Actions
api -X POST "https://api.github.com/repos/$OWNER/$REPO_NAME/pages" \
  -d '{"build_type":"workflow"}' >/dev/null 2>&1 || \
api -X PUT "https://api.github.com/repos/$OWNER/$REPO_NAME/pages" \
  -d '{"build_type":"workflow"}' >/dev/null 2>&1 || true
echo "Pages مضبوط على GitHub Actions."

URL="https://$OWNER.github.io/$REPO_NAME/"
echo "الرابط بعد انتهاء النشر (دقيقة إلى دقيقتين): $URL"
for i in $(seq 1 40); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$URL")
  if [ "$code" = "200" ]; then echo "الموقع يعمل الآن: $URL"; exit 0; fi
  sleep 10
done
echo "لم يستجب الرابط بعد ٦ دقائق. افتح: https://github.com/$OWNER/$REPO_NAME/actions لمراقبة النشر."
