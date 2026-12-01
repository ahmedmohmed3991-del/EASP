# تسليم AI / Data Science — Voice Deepfake

الكود موجود في الحزمة، والأوزان والتسجيلات غير موجودة. لا تثبّت requirements.txt الكامل على أجهزة Front End/Back End؛ هذا مسار أثقل ومنفصل عن team/requirements-lite.txt.

| الجزء | مكانه |
|---|---|
| استقبال الصوت وتجميع النتائج | `ai_service/app.py` |
| اختيار الموديل والتحليل | `voice_deepfake/detector.py` |
| RawNet2 | `voice_deepfake/rawnet2.py` |
| XLS-R | `voice_deepfake/xlsr.py` |
| بيانات وتدريب الرأس | `voice_training_data.py`, `train_voice_head.py` |
| تقييم | `evaluate_voice_holdout.py`, `evaluate_voice_robustness.py`, `evaluate_voice_acoustics.py` |
| بيانات مصدر الأوزان | ملفات `ai_service/models/*provenance.json` |
| عقد التكامل | `backend/src/services/aiContract.js` ثم `frontend/src/services/securityContract.js` |
| عرض النتائج | `VoiceDeepfakePage.jsx`, `AudioAnalysisResults.jsx` |

فريق AI يملك preprocessing، sample rate، تقسيم المقاطع، اختيار الموديل، class mapping، معنى spoof_score، والعتبة. Data Science يملك مصدر البيانات، فصل التدريب والاختبار، منع تداخل المتحدثين/المصادر، المقاييس وتحليل الإنذارات الكاذبة والفشل. تُراجع العتبة والعقد مع الخلفية والسايبر قبل تغيير قرار الحماية.

مهم: auto يختار XLS-R إذا وجد مجلده. وجود config بلا weights في حزمة المصدر لا يعني أن الموديل جاهز. لا تشغّل المسار الصوتي من الحزمة بدون تجهيز أوزانه والتحقق منها. المشغّل الخفيف يعطل الصوت صراحة.

## طريقة العمل بدون تنزيل ضخم للجميع

1. جميع الأعضاء يراجعون ويعدلون المصدر الصغير محليًا.
2. عضو AI الذي لديه البيئة الأصلية يستقبل الفرع ويشغّل الاختبارات والموديل على جهازه.
3. نتيجة التجربة ترجع كملف JSON/CSV صغير: commit، اسم الموديل وhash الأوزان، مجموعة الاختبار، الإعدادات، المقاييس، والأخطاء. لا ترسل داتا التدريب مع كل تعديل.
4. سجّل حالات حقيقية موثقة للواجهة: bona fide، spoof، صوت غير صالح، خدمة غير متاحة. يراجع Front End وBack End العقد معها؛ لا تُستخدم fixtures كدليل دقة.
5. اختبار التكامل النهائي يتم بالموديل الحقيقي على الجهاز المجهز.

إذا احتاج عضو آخر inference أو training محليًا فلا مفر من تنزيل المكتبات والأوزان المختارة له أو إتاحة جهاز مشترك. لم يُنشأ اتصال بعيد أو سيرفر تدريب ضمن هذه الحزمة. حافظ على البيئة الأصلية المجربة؛ ملفات المتطلبات الحالية ليست ضمانًا أن كل جهاز/GPU يدعمها.

اختبارات الصوت تشمل test_voice_class_mapping.py وtest_xlsr_voice.py وtest_voice_holdout.py، وقد تحتاج torch/numpy وموديلات أو fixtures إضافية بحسب الاختبار. نتائج البيئة الخفيفة لا تغطيها. CNN محفوظ وغير نشط؛ لا تنسب له نتائج RawNet2 أو XLS-R.
