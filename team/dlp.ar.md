# تسليم Cyber / DLP

المسار الفعلي: الواجهة ← Node gateway ← `ai_service/gateway_app.py` ← `dlp/engine.py` و`dlp/recognizers.py`. النقل إلى Node يراجعه `backend/src/services/aiContract.js` و`dlpTransport.js`.

ابدأ بتعديل قواعد التعرف في recognizers، واختبارات `test_gateway_dlp.py`, `test_credential_context.py`, `test_egypt_credentials.py`. المحرك يدمج المناطق المتداخلة ويحتفظ بأولوية بيانات الدخول؛ لا تفقد آخر جزء من السر عند تداخل NER مع regex. الإزاحات تخص النص الأصلي؛ اختبر العربية والإيموجي والمحارف المخفية.

النسخة الخفيفة تشغّل القواعد الحقيقية بدون NER. اختبار NER الحقيقي يحتاج الموديل والجهاز المجهز. لا تعمم نتائج القواعد على OCR أو دقة اكتشاف الكيانات العربية. إضافة تعبير جديد تحتاج حالات حساسة وحالات سليمة لتقييم الإنذارات الكاذبة.

شغّل `node team/dev.cjs start dlp` للخدمة فقط. `POST /dlp/scan` يستقبل `{ "text": "..." }`، ويحتاج `X-Service-Token` من الإعدادات المحلية. الرد `status=success` و`data` تشمل `redacted_text`, `entities`, `mappings`, `sensitivity_score`, `has_sensitive_data`. mappings تحمل القيم الأصلية داخل الحد الداخلي؛ لا تعرضها في سجلات أو واجهة عامة.

من ai_service شغّل Python الخاص بـ`.team-runtime/venv` مع `-m unittest tests.test_gateway_dlp tests.test_credential_context tests.test_egypt_credentials`. أو استخدم `node team/check.cjs` من الجذر. النموذج `social_engineering/detector.py` قواعد مؤشرات، وليس mBERT مدربًا في المسار النشط.

قبل الدمج: اختبار القاعدة، عقد Python/Node، الرفض عند تعطل الفحص، وتجربة الواجهة. سجّل مجموعة التقييم وعدد الحالات ومصدرها، ولا تستخدم ملفات أشخاص حقيقية في Git.
