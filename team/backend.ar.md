# تسليم Back End

المسار النشط `backend` هو Express/Node مع MongoDB. `backend-dotnet` بديل تاريخي وغير مطلوب في حزمة الفريق الخفيفة.

ابدأ من `src/server.js` لمعرفة route mounts، ثم `src/routes/`، ثم `src/services/`، ثم `src/models/`. خريطة الطلبات في `api-routes.md` مولدة من المصدر وتذكر ملفات العقود؛ ليست OpenAPI كاملة أو ضمانًا لكل شروط التحقق.

| المسؤولية | الملفات |
|---|---|
| دخول المستخدم وصلاحياته | `routes/auth.js`, `controllers/authController.js`, `middleware/auth.js`, `middleware/rbac.js` |
| فحص وإرسال المحادثة | `routes/gateway.js`, `services/gatewayService.js`, `services/llmProvider.js` |
| استدعاء خدمة Python | `services/aiServiceClient.js`, `services/dlpTransport.js`, `services/aiContract.js` |
| سياسة القرار والتشفير | `services/policyEngine.js`, `services/tokenService.js`, `services/sealedValue.js` |
| الحوادث والمتابعة | `routes/incidents.js`, `services/incidentOperations.js` |
| حفظ المحادثة | `routes/conversations.js`, `services/conversationService.js` |
| الإعدادات | `src/config/env.js`؛ مشغّل الفريق يحددها للبيئة المعزولة |

شغّل البيئة باستخدام `node team/dev.cjs start backend`. فحوص العقد الحالية تتحقق من نوع البيانات وحدود الدرجات. تعطل AI يجب أن يبقى خطأ واضحًا؛ لا ترجع نجاحًا فارغًا. جرّب المستخدم المالك وغير المالك، انتهاء الجلسة، بيانات غير صالحة، الخدمة غير المتاحة، والتكرار. لا تستخدم قاعدة بيانات صاحب المشروع.

اختباراتك من backend: `npm test`. فحوص `test:integration` والفحوص live لها احتياجات بيئة خاصة؛ لا تشغّلها عشوائيًا على قاعدة الفريق أو قاعدة صاحب المشروع. اختبار الفريق المحدود `node team/smoke.cjs` يستخدم القاعدة المنفصلة ويضيف أحداثًا تجريبية.

أي تعديل في العقد: وضح endpoint، المثال القديم والجديد، الأخطاء، الأدوار، وحدث اختبار العقد والواجهة وخدمة Python معًا. تعديل شكل الصفحة وحده لا يحتاج تغيير API.
