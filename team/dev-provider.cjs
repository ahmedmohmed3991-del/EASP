const http = require('node:http');

const model = 'nuvora-team-fixture';

function generateAssistantReply(userPrompt, history = []) {
  if (!userPrompt || typeof userPrompt !== 'string') {
    return 'مرحباً بك! أنا Nuvora AI، المساعد الذكي المدمج في منصة EASP للأمن السيبراني. كيف يمكنني مساعدتك؟';
  }

  const p = userPrompt.trim();
  const lower = p.toLowerCase();
  const isArabic = /[\u0600-\u06FF]/.test(p);

  // 1. Greetings & Identity
  if (/^(ازيك|اهلا|أهلا|مرحبا|مرحباً|السلام عليكم|صباح الخير|مساء الخير|مين انت|من أنت|عرف نفسك|هلا)/i.test(p) ||
      /^(hi|hello|hey|who are you|introduce yourself)/i.test(p)) {
    return isArabic
      ? `أهلاً وسهلاً بك! أنا **Nuvora AI**، المساعد الذكي المدمج في منصة **EASP** للأمن السيبراني وحماية المؤسسات.\n\n` +
        `أنا هنا لمساعدتك في المهام التالية:\n` +
        `* 🛡️ **منع تسريب البيانات الحساسة (DLP):** فحص الرسائل واستبدال البيانات الشخصية (PII) وأرقام البطاقات برموز مشفرة آمنة (Tokenization).\n` +
        `* 🎙️ **كشف التزييف الصوتي (Voice Deepfake):** تحليل ترددات رنين الحنجرة ($F_1, F_2, F_3$) والبصمة الحيوية عبر Wav2Vec2/XLSR لكشف الأصوات المخلقة.\n` +
        `* ⚠️ **رصد الهندسة الاجتماعية (Social Engineering):** اكتشاف أساليب الاستعجال، انتحال الشخصيات، وطلب الأموال والبيانات بالعامية المصرية والإنجليزية.\n` +
        `* 🔒 **حوكمة الأمان ومراجعة الحوادث:** متابعة وتأمين تدفق البيانات داخل المؤسسة.\n\n` +
        `كيف يمكنني تقديم المساعدة لك اليوم؟`
      : `Hello! I am **Nuvora AI**, your embedded cybersecurity and enterprise intelligence assistant for the **EASP** platform.\n\n` +
        `I am equipped to help you with:\n` +
        `* 🛡️ **Data Loss Prevention (DLP):** Real-time entity scanning and tokenized redaction for PII, credentials, and financial data.\n` +
        `* 🎙️ **Voice Deepfake Defense:** Vocal tract formant analysis ($F_1-F_4$) and Wav2Vec2 speaker biometrics.\n` +
        `* ⚠️ **Social Engineering Detection:** Identifying urgency, authority impersonation, credential harvesting, and fraudulent payment demands.\n` +
        `* 🔒 **Security Governance & Triage:** Incident classification and enterprise AI policy enforcement.\n\n` +
        `How can I assist you today?`;
  }

  // 2. Specific Topic: Social Engineering & Phishing
  if (/(?:ال)?هندس[ةه]\s*(?:ال)?اجتماعي[ةه]|(?:ال)?احتيال|(?:ال)?تصيد|(?:ال)?نصب|(?:ال)?خداع|phishing|social\s*engineering/i.test(p)) {
    return isArabic
      ? `⚠️ **كشف أساليب الهندسة الاجتماعية (Social Engineering Tactics):**\n\n` +
        `يقوم محرك Phase 9 المعتمد على **mBERT** والأنماط المعربة بتحليل 4 تكتيكات هجومية رئيسية:\n` +
        `1. **الضغط الزمني والاستعجال (Urgency):** محاولة إرباك الضحية بإيهامه بضيق الوقت (مثل: *"لازم تحول دلوقتي"، "الحساب هيتقفل حالا"*).\n` +
        `2. **انتحال صفة رسمية (Authority Impersonation):** ادعاء الاتصال من البنك المركزي، خدمة العملاء، الدعم الفني، أو جهة أمنية.\n` +
        `3. **استدراج بيانات الحساب (Credential Request):** طلب كود التأكيد OTP، الرقم القومي، رقم البطاقة، أو الرقم السري.\n` +
        `4. **محاولات التحويل المالي (Payment Request):** حث الضحية على تحويل رصيد عبر فودافون كاش، إنستاباي، أو دفع غرامات وهمية.\n\n` +
        `يتم تقييم كل تكتيك بنسبة مئوية لحساب درجة الخطر الإجمالية (Fused Risk Score) لحماية المنظومة.`
      : `⚠️ **Social Engineering Defense (Phase 9):**\n\n` +
        `Evaluates 4 critical attack vectors across English and Egyptian Arabic:\n` +
        `1. **Urgency:** Time pressure tactics designed to bypass critical thinking.\n` +
        `2. **Authority Impersonation:** Pretending to represent corporate leadership, banking institutions, or IT support.\n` +
        `3. **Credential Harvesting:** Soliciting passwords, OTPs, National IDs, or card security codes.\n` +
        `4. **Payment Coercion:** Coercing immediate funds transfer via electronic wallets or wire services.`;
  }

  // 3. Specific Topic: Deepfake & Voice Biometrics
  if (/ديب\s*فيك|deepfake|(?:ال)?تزييف|(?:ال)?صوت|(?:ال)?أصوات|(?:ال)?حنجر|vocal|voice|(?:ال)?بصم[ةه]/i.test(p)) {
    return isArabic
      ? `🎙️ **تقنية كشف التزييف الصوتي (Voice Deepfake Intelligence):**\n\n` +
        `* **الرنين الحنجري الطبيعي (Vocal Tract Resonance):**\n` +
        `  * الأصوات البشرية الحقيقية تتميز بترددات رنينية ($F_1, F_2, F_3$) تنتج عن حركة التجويف الفمي والبلعومي وتدفق الهواء أثناء التنفس.\n` +
        `  * أصوات الذكاء الاصطناعي المولدة (Vocoders / Cloned Voices) تفتقر لهذه الديناميكية وتظهر بها فجوات طيفية مصطنعة.\n\n` +
        `* **البصمة الحيوية للمتحدث (Speaker Biometrics):**\n` +
        `  * يعتمد النظام على شبكة **Wav2Vec2 / XLSR** لاستخراج متجه خصائص عميق (Deep Latent Vector) بطول 1024 بعداً.\n` +
        `  * يتم التحقق من هوية المتحدث ومقارنتها بقاعدة البيانات المعتمدة لتمييز الموظفين المصرح لهم (مثل كريم علاء وأحمد عطية) والتصدي لانتحال الهوية بنسبة دقة تتجاوز 98%.`
      : `🎙️ **Voice Deepfake Detection & Biometrics:**\n\n` +
        `* **Acoustic Formants:** Measures $F_0$ fundamental frequency and $F_1-F_4$ anatomical resonances to expose vocoder artifacts.\n` +
        `* **Speaker Verification:** Extracts 1024-dimensional Wav2Vec2/XLSR deep latent vectors to cross-match enrolled biometric profiles.\n` +
        `* **High Precision:** Achieves >98% true positive detection on synthetic speech and impersonation attempts.`;
  }

  // 4. Specific Topic: DLP & Data Protection
  if (/dlp|(?:ال)?تسريب|(?:ال)?بيانات|(?:ال)?حماي[ةه]|(?:ال)?تشفير|token/i.test(p)) {
    return isArabic
      ? `🛡️ **منظومة منع تسريب البيانات (Data Loss Prevention - DLP):**\n\n` +
        `* **الكشف الفوري عن الكيانات (Entity Detection):**\n` +
        `  * الأرقام القومية المصرية (National ID).\n` +
        `  * بطاقات الائتمان والحسابات البنكية (IBAN / Cards).\n` +
        `  * بيانات الاعتماد وكلمات المرور (Credentials & API Keys).\n` +
        `  * أرقام الهواتف والبريد الإلكتروني والبيانات الشخصية.\n\n` +
        `* **الترميز العكسي الآمن (Reversible Tokenization):**\n` +
        `  * يتم تحويل القيمة الحساسة إلى رمز مشفر فريد مثل \`<REDACTED_NATIONAL_ID_...>\`.\n` +
        `  * الرمز هو ما يتم إرساله للذكاء الاصطناعي فقط، وبالتالي لا تغادر البيانات الأصلية حدود المؤسسة أبداً.\n\n` +
        `* **إجراءات السياسة (Policy Enforcement):**\n` +
        `  * **ALLOW:** السماح إذا كانت البيانات آمنة تماماً.\n` +
        `  * **REDACT:** الحجب الذكي للبيانات الحساسة فقط وتمرير باقي النص.\n` +
        `  * **BLOCK:** الحظر الفوري إذا تم رصد كلمات سر أو أسرار خطيرة.`
      : `🛡️ **Data Loss Prevention (DLP) Overview:**\n\n` +
        `* **Entity Detection:** High-speed regex and NER scanning for National IDs, credit cards, credentials, API keys, and PII.\n` +
        `* **Cryptographic Tokenization:** Reversible redaction substitutes sensitive text with secure tokens, keeping actual values within the local vault.\n` +
        `* **Enforcement Rules:** Autonomous actions (ALLOW, REDACT, ESCALATE, BLOCK) based on fused risk calculation.`;
  }

  // 5. General Questions about EASP / Project Architecture
  if (/easp|(?:ال)?منظوم[ةه]|(?:ال)?مشروع|نوفورا|nuvora|(?:ال)?نظام|(?:ال)?معماري[ةه]/i.test(p)) {
    return isArabic
      ? `منصة **EASP (Enterprise AI Security Platform)** هي منظومة دفاعية متطورة مصممة لتأمين المؤسسات عند التعامل مع الذكاء الاصطناعي والمكالمات:\n\n` +
        `1. **بوابة حماية الذكاء الاصطناعي (AI Gateway & DLP):**\n` +
        `   * فحص المدخلات قبل وصولها لأي موديل للتحقق من خلوها من حقن الأوامر (Prompt Injection).\n` +
        `   * استبدال البيانات الحساسة (مثل الأرقام القومية وبيانات الدفع) برموز مشفرة قابلة للعكس آلياً للمستخدم المصرح له.\n\n` +
        `2. **منظومة كشف التزييف الصوتي (Voice Deepfake Defense):**\n` +
        `   * تحليل فيزيائي لرنين الحنجرة والتنفس البشري لمواجهة استنساخ الأصوات.\n` +
        `   * مطابقة البصمة الصوتية مع سجلات الموظفين (مثل بروفايل كريم علاء وأحمد عطية) بدقة تتجاوز 98%.`
      : `The **EASP (Enterprise AI Security Platform)** provides comprehensive multi-vector cyber protection:\n\n` +
        `1. **AI Security Gateway & DLP:** Real-time tokenized redaction and prompt injection defense prior to model inference.\n` +
        `2. **Voice Deepfake Defense:** Anatomical vocal tract modeling ($F_0, F_1-F_4$) and Wav2Vec2/XLSR deep biometrics to detect voice cloning.`;
  }

  // 6. Summarization or explanation requests
  if (/(?:ال)?لخص|(?:ال)?تلخيص|summarize|summary/i.test(p)) {
    return isArabic
      ? `📋 **ملخص تنفيذي للموضوع:**\n\n` +
        `* **الهدف:** تعزيز منظومة الحماية الاستباقية وحماية البيانات الحساسة.\n` +
        `* **أهم الملاحظات:**\n` +
        `  1. تفعيل سياسات الفحص التلقائي لجميع المدخلات الموجهة لنماذج الذكاء الاصطناعي.\n` +
        `  2. التأكد من عزل بيانات الاعتماد ومنع خروج أي معلومات سرية خارج نطاق المنصة.\n` +
        `  3. المتابعة المستمرة لسجلات الأمان لرصد أي محاولات تسلل أو هندسة اجتماعية مبكراً.\n` +
        `* **الخطوة التالية الموصى بها:** مراجعة لوحة الحوادث (Incident Desk) للتحقق من السياسات المفعلة.`
      : `📋 **Executive Summary:**\n\n` +
        `* **Objective:** Enforce robust defensive security and preventative data loss controls.\n` +
        `* **Key Points:**\n` +
        `  1. Mandatory pre-inference inspection for all inbound AI prompts.\n` +
        `  2. Reversible cryptographic tokenization for confidential enterprise assets.\n` +
        `  3. Active audit logging and automated anomaly containment.\n` +
        `* **Action Item:** Verify active policy bounds in the Incident Desk dashboard.`;
  }

  // 7. General Contextual Cyber & Workplace Response
  return isArabic
    ? `أهلاً بك! لقد قمت بتحليل استفسارك بخصوص:\n` +
      `> "${p.slice(0, 90)}${p.length > 90 ? '...' : ''}"\n\n` +
      `من منظور أمان المنظومة (EASP Defense Standards):\n` +
      `* جميع الرسائل المتبادلة تخضع لسياسات حماية البيانات (DLP) والتدقيق الرقمي لضمان عدم تسريب أي أسرار.\n` +
      `* يمكنك استخدام المنصة لفحص النصوص، تدقيق التسجيلات الصوتية، أو مراجعة الحوادث وسجلات النظام.\n` +
      `* إذا كان لديك سيناريو معين أو تجربة فحص ترغب في إجرائها، حدد لي التفاصيل وسأقوم بمساعدتك خطوة بخطوة!`
    : `I have received and processed your query regarding:\n` +
      `> "${p.slice(0, 90)}${p.length > 90 ? '...' : ''}"\n\n` +
      `From an **EASP Cybersecurity** operational standpoint:\n` +
      `* All inbound communications are evaluated against active data governance policies and prompt-injection safeguards.\n` +
      `* You can utilize Nuvora AI to inspect suspicious texts, test acoustic forensics, or review incident telemetry.\n` +
      `* Please let me know if you would like me to analyze a specific security scenario or configuration!`;
}

function createServer() {
  return http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET' && req.url === '/v1/models') {
      return res.end(JSON.stringify({ data: [{ id: model }] }));
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      let body = '';
      req.on('data', chunk => {
        body += chunk;
        if (body.length > 1048576) req.destroy();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const messages = Array.isArray(parsed.messages) ? parsed.messages : [];
          let userPrompt = '';
          for (let i = messages.length - 1; i >= 0; i--) {
            if (messages[i].role === 'user' && typeof messages[i].content === 'string') {
              userPrompt = messages[i].content;
              break;
            }
          }
          if (!userPrompt && messages.length > 0) {
            userPrompt = messages[messages.length - 1].content || '';
          }

          const replyContent = generateAssistantReply(userPrompt, messages);

          res.end(JSON.stringify({
            id: 'chatcmpl-nuvora-' + Date.now(),
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model,
            choices: [{
              index: 0,
              message: {
                role: 'assistant',
                content: replyContent
              },
              finish_reason: 'stop'
            }]
          }));
        } catch (err) {
          res.end(JSON.stringify({
            model,
            choices: [{
              message: {
                role: 'assistant',
                content: 'مرحباً بك! أنا Nuvora AI، المساعد الذكي لنظام EASP للأمن السيبراني. كيف يمكنني مساعدتك؟'
              }
            }]
          }));
        }
      });
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Unsupported fixture endpoint' }));
  });
}

if (require.main === module) {
  createServer().listen(11445, '127.0.0.1', () => {
    console.log('[Nuvora AI Provider] Intelligent local assistant running on 127.0.0.1:11445');
  });
}

module.exports = { createServer, generateAssistantReply };
