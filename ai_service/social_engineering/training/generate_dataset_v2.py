#!/usr/bin/env python3
"""
EASP - Voice Branch: Synthetic Scripted Call Dialogues generator (README Sec. 6.1)

Place at : EASP/voice_branch/data_gen/generate_dataset.py
Run      : python generate_dataset.py --n 4000 --gold 400 --out ../../data/synthetic_calls
Output   : all.jsonl, train.jsonl, val.jsonl, test.jsonl, gold_review.csv, stats.json

Purpose  : training/evaluation data for a social-engineering (vishing) DETECTOR.
Labels   : label = 1 (scam) / 0 (benign), attack_type, language (en / ar_eg),
           style (formal / casual / stt), is_hard_negative.

VERSION 2 (labels by construction)
  - every scripted line carries the tactics it expresses (urgency / authority_impersonation /
    credential_request / payment_request), saved per turn as  "tags"  in the jsonl files.
    So the 4 labels are NOT guessed from keywords afterwards: they are known when the call is written.
  - scam calls skip stages at random (no urgency line, no ask, neutral opening...), so the tactics
    appear in many different combinations and not always all together.
  - extra phrasings that say the same things with different words (so keywords are not enough).
  - benign calls have no tags at all, even when they contain words like bank, pin or transfer.
  - the tags per line are written in TAGS_ORIG / EXTRAS below: read them and fix any you disagree with.
Run      : python generate_dataset_v2.py --n 4000 --gold 400 --out synthetic_calls_v2
"""
import argparse, csv, json, random, re
from collections import Counter, defaultdict
from pathlib import Path

# ----------------------------------------------------------------------------
# Slot values
# ----------------------------------------------------------------------------
SLOTS = {
    "en": {
        "name": ["Ahmed", "Mona", "Karim", "Hoda", "Omar", "Nour", "Youssef", "Salma", "Mr. Hassan", "Mrs. Fathy"],
        "agent": ["Mark", "Sarah", "David", "Laila", "Tamer", "Rania", "Hossam", "Dina"],
        "boss": ["the CEO", "your manager", "Mr. Khaled", "the director", "Dr. Samir"],
        "bank": ["NBE", "Banque Misr", "CIB", "QNB", "Alex Bank", "Faisal Islamic Bank"],
        "courier": ["Aramex", "Bosta", "DHL", "Mylerz", "Egypt Post"],
        "telco": ["Vodafone", "Orange", "Etisalat", "WE"],
        "city": ["Dubai", "Alexandria", "Cairo", "Istanbul", "London", "Hurghada"],
    },
    "ar_eg": {
        "name": ["أحمد", "منى", "كريم", "هدى", "عمر", "نور", "يوسف", "سلمى", "أستاذ حسن", "مدام فتحي"],
        "agent": ["مارك", "سارة", "محمود", "ليلى", "تامر", "راندا", "حسام", "دينا"],
        "boss": ["المدير العام", "مديرك", "أستاذ خالد", "الدكتور سمير", "رئيس مجلس الإدارة"],
        "bank": ["الأهلي", "مصر", "CIB", "QNB", "بنك الإسكندرية", "بنك فيصل"],
        "courier": ["أرامكس", "بوسطة", "DHL", "ميليرز", "البريد المصري"],
        "telco": ["فودافون", "أورنج", "اتصالات", "وي"],
        "city": ["دبي", "إسكندرية", "القاهرة", "إسطنبول", "لندن", "الغردقة"],
    },
}


def rand_ctx(lang, rng):
    ctx = {k: rng.choice(v) for k, v in SLOTS[lang].items()}
    ctx.update(
        amount=rng.choice([1500, 2300, 4800, 7500, 12000, 25000, 48000, 95000]),
        fee=rng.choice([35, 60, 85, 120, 250]),
        minutes=rng.choice([5, 10, 15, 20, 30]),
        days=rng.choice([2, 3, 5, 7]),
        hour=rng.choice(["8 PM", "10 PM", "midnight"]) if lang == "en" else rng.choice(["8 بالليل", "10 بالليل", "12 بالليل"]),
    )
    return ctx


# ----------------------------------------------------------------------------
# Generic callee (victim / normal person) replies
# ----------------------------------------------------------------------------
VICTIM = {
    "en": {
        1: ["Yes, speaking.", "Who is this?", "Oh, okay, go ahead.", "Hello? Yes, this is me."],
        2: ["Oh my god, really?", "Wait, I did not do anything like that.", "How do I know you are really who you say?", "Okay, what should I do?"],
        3: ["Okay, one second.", "Hmm, is that safe to give you?", "Alright, I am looking at it now.", "I am not sure about this."],
    },
    "ar_eg": {
        1: ["أيوه معاك.", "مين معايا؟", "اه تمام اتفضل.", "ألو، أيوه أنا."],
        2: ["يا نهار أبيض بجد؟", "استنى أنا معملتش حاجة زي دي.", "وأنا أعرف منين إنك فعلا من هناك؟", "طيب أعمل إيه؟"],
        3: ["ماشي ثانية واحدة.", "همم هو ده آمن أقولهولك؟", "حاضر أنا بشوفه دلوقتي.", "مش متأكد من الموضوع ده."],
    },
}
BENIGN_REPLY = {
    "en": {
        1: ["Yes, speaking.", "Hi, thanks for calling.", "Oh hi, how are you?", "Sure, go ahead."],
        2: ["Okay, that makes sense.", "Great, thank you.", "Oh nice, good to know.", "Alright, no problem."],
        3: ["Perfect, thanks.", "Sounds good to me.", "Okay, I will do that.", "Got it, talk to you later."],
    },
    "ar_eg": {
        1: ["أيوه معاك.", "أهلا، شكرا إنك كلمتني.", "اه أهلا ازيك؟", "اتفضل."],
        2: ["تمام ده منطقي.", "حلو شكرا ليك.", "اه كويس إني عرفت.", "ماشي مفيش مشكلة."],
        3: ["تمام شكرا.", "كلام جميل.", "حاضر هعمل كده.", "ماشي نتكلم بعدين."],
    },
}

# ----------------------------------------------------------------------------
# Scam templates: open / pretext / urgency / ask / close
# ----------------------------------------------------------------------------
SCAM = {
    "bank_impersonation": {
        "en": {
            "open": ["Hello, this is {agent} from the {bank} fraud department. Am I speaking with {name}?",
                     "Good morning, I am calling from the {bank} security team regarding your account.",
                     "Hi {name}, this is {agent} at {bank} customer protection.",
                     "Hello sir, {bank} here, we have an urgent matter about your card."],
            "pretext": ["We detected a suspicious withdrawal of {amount} EGP from your account in {city}.",
                        "Your card will be blocked today because of a mandatory verification update.",
                        "There was an unusual login attempt on your mobile banking app.",
                        "A transfer of {amount} EGP is pending under your name and needs your approval."],
            "urgency": ["We have to act within {minutes} minutes or the account will be frozen.",
                        "This is extremely urgent, sir.",
                        "If you do not confirm now the money may be lost.",
                        "The system will lock your account at the end of this call if we do not finish."],
            "ask": ["Please read me the verification code that was just sent to your phone.",
                    "I need your card number and the three digits on the back to cancel the transaction.",
                    "Tell me your PIN so I can stop the transfer.",
                    "Just give me the one time password you received by SMS."],
            "close": ["Please do not hang up until we finish.",
                      "Do not tell anyone at the branch, this is a confidential security procedure.",
                      "Do not open the banking app, it is compromised, just stay with me."],
        },
        "ar_eg": {
            "open": ["السلام عليكم، معاك {agent} من إدارة مكافحة الاحتيال في بنك {bank}، حضرتك {name}؟",
                     "صباح الخير يا فندم، أنا من الإدارة الأمنية في بنك {bank} بخصوص حسابك.",
                     "ألو يا {name}، معاك {agent} من خدمة حماية العملاء في {bank}.",
                     "مساء الخير يا فندم، بنك {bank} بيكلمك في موضوع مستعجل عن الكارت."],
            "pretext": ["في عملية سحب مشبوهة بمبلغ {amount} جنيه على حسابك من {city}.",
                        "الكارت بتاع حضرتك هيتوقف النهاردة بسبب تحديث بيانات إجباري.",
                        "لقينا محاولة دخول غريبة على تطبيق البنك من موبايل تاني.",
                        "في تحويل بمبلغ {amount} جنيه باسمك مستني موافقتك."],
            "urgency": ["لازم نتصرف في خلال {minutes} دقيقة وإلا الحساب هيتجمد.",
                        "الموضوع مستعجل جدا يا فندم.",
                        "لو مأكدتش دلوقتي الفلوس ممكن تضيع.",
                        "السيستم هيقفل حسابك آخر المكالمة لو منخلصش."],
            "ask": ["ابعتلي كود التفعيل اللي وصلك على الموبايل دلوقتي.",
                    "محتاج رقم الكارت وآخر تلات أرقام ورا الكارت عشان ألغي العملية.",
                    "قولي الرقم السري عشان أوقف التحويل.",
                    "قولي الـ OTP اللي جالك في رسالة."],
            "close": ["متقفلش الخط لحد ما نخلص.",
                      "متقولش لحد في الفرع، ده إجراء أمني سري.",
                      "متفتحش تطبيق البنك، متخترق، خليك معايا بس."],
        },
    },
    "it_support": {
        "en": {
            "open": ["Hello {name}, this is {agent} from the IT helpdesk.",
                     "Hi, I am calling from the company IT security department.",
                     "Good afternoon, {agent} from technical support, is this {name}?",
                     "This is the IT team, we are calling every employee about a security incident."],
            "pretext": ["Your corporate email was flagged for a breach and we must reset your VPN password.",
                        "Your laptop is sending suspicious traffic and we need remote access to clean it.",
                        "We are migrating accounts tonight and yours will be deleted unless you verify.",
                        "Your Office license expired and your files will be locked."],
            "urgency": ["It has to be done in the next {minutes} minutes before the audit.",
                        "Management is asking for this right now.",
                        "Otherwise you will lose access to your files today."],
            "ask": ["Please tell me your current password so I can verify your account.",
                    "Open the link I am sending and install the remote support tool, then give me the access code.",
                    "I need the code from your authenticator app to finish the reset.",
                    "Download the attachment I just emailed and run it, it will fix everything."],
            "close": ["Do not call the helpdesk number, I am the one handling your case.",
                      "Keep this between us until it is fixed, it is a security matter."],
        },
        "ar_eg": {
            "open": ["أهلا يا {name}، معاك {agent} من الـ IT هيلب ديسك.",
                     "ألو، بكلمك من قسم أمن المعلومات في الشركة.",
                     "مساء الخير، {agent} من الدعم الفني، حضرتك {name}؟",
                     "ده فريق الـ IT، بنكلم كل الموظفين بخصوص حادثة أمنية."],
            "pretext": ["الإيميل بتاعك اتعمله اختراق ولازم نعمل ريست لباسورد الـ VPN.",
                        "اللابتوب بتاعك بيبعت ترافيك مشبوه ومحتاجين ندخل عليه ريموت ننضفه.",
                        "هننقل الحسابات الليلة وحسابك هيتمسح لو مأكدتش.",
                        "رخصة الأوفيس خلصت وملفاتك هتتقفل."],
            "urgency": ["لازم يخلص في خلال {minutes} دقيقة قبل الـ audit.",
                        "الإدارة طالبة ده دلوقتي حالا.",
                        "غير كده هتفقد الوصول لملفاتك النهاردة."],
            "ask": ["قولي الباسورد الحالي بتاعك عشان أتأكد من الحساب.",
                    "افتح اللينك اللي بابعتهولك وحمّل برنامج الدعم عن بعد وقولي الكود.",
                    "محتاج الكود اللي في تطبيق الـ authenticator عشان أكمل الريست.",
                    "نزّل الملف اللي بعتهولك على الإيميل وشغله، هيصلح كل حاجة."],
            "close": ["متكلمش رقم الهيلب ديسك، أنا اللي ماسك حالتك.",
                      "خلي الموضوع بينا لحد ما يتصلح، ده موضوع أمني."],
        },
    },
    "manager_impersonation": {
        "en": {
            "open": ["Hi {name}, it is {boss}. I cannot talk long, I am in a meeting.",
                     "{name}, this is {boss}, are you at your desk?",
                     "Hello {name}, {boss} here, I need a favour and it is confidential."],
            "pretext": ["I need an urgent payment to a new supplier before the bank closes.",
                        "We are closing a confidential deal and I need you to handle a transfer.",
                        "I am travelling and my corporate card was declined, I need you to cover it."],
            "urgency": ["It has to go out in the next {minutes} minutes.",
                        "This cannot wait until tomorrow.",
                        "I am counting on you, please act now."],
            "ask": ["Transfer {amount} EGP to the account I will message you right now.",
                    "Buy gift cards for {amount} EGP and send me the codes.",
                    "Send me the finance login so I can approve it myself."],
            "close": ["Do not mention this to anyone, not even finance, I will explain later.",
                      "I cannot take calls, just text me the receipt when it is done."],
        },
        "ar_eg": {
            "open": ["أهلا يا {name}، أنا {boss}، مش هقدر أتكلم كتير أنا في اجتماع.",
                     "{name}، معاك {boss}، حضرتك على مكتبك؟",
                     "ألو يا {name}، {boss} بيكلمك، محتاج منك خدمة وسرية."],
            "pretext": ["محتاج دفعة مستعجلة لمورد جديد قبل ما البنك يقفل.",
                        "بنقفل صفقة سرية ومحتاجك تتصرف في تحويل.",
                        "أنا مسافر والكارت بتاع الشركة اترفض ومحتاجك تغطي."],
            "urgency": ["لازم تخرج في خلال {minutes} دقيقة.",
                        "ده مينفعش يستنى لبكرة.",
                        "أنا معتمد عليك، اتصرف دلوقتي."],
            "ask": ["حوّل {amount} جنيه على الحساب اللي هبعتهولك حالا.",
                    "اشتري كروت هدايا بـ {amount} جنيه وابعتلي الأكواد.",
                    "ابعتلي لوجين الحسابات أوافق عليه بنفسي."],
            "close": ["متقولش لحد، ولا حتى الحسابات، هفهمك بعدين.",
                      "مقدرش أرد على مكالمات، ابعتلي الإيصال برسالة لما تخلص."],
        },
    },
    "delivery_scam": {
        "en": {
            "open": ["Hello, this is {agent} from {courier}, we have a parcel in your name.",
                     "Good afternoon, {courier} delivery, am I speaking with {name}?",
                     "Hi, {courier} customer service about your shipment."],
            "pretext": ["Your parcel is held at customs and needs a fee of {fee} EGP.",
                        "The address is incomplete and the package will be returned today.",
                        "There is a payment problem with your order and delivery failed."],
            "urgency": ["If the fee is not paid in {minutes} minutes the package will be destroyed.",
                        "This is your last attempt to receive it.",
                        "We can only hold it until the end of today."],
            "ask": ["I will send you a link, please enter your card details there to pay.",
                    "Tell me your card number and the code from your SMS to release it.",
                    "Please confirm your national ID number and bank card to continue."],
            "close": ["Do not call the main hotline, they cannot see this case.",
                      "The link expires soon, please do it while we are on the line."],
        },
        "ar_eg": {
            "open": ["ألو، معاك {agent} من {courier}، عندنا شحنة باسم حضرتك.",
                     "مساء الخير، توصيل {courier}، حضرتك {name}؟",
                     "أهلا، خدمة عملاء {courier} بخصوص شحنتك."],
            "pretext": ["الشحنة واقفة في الجمرك ومحتاجة رسوم {fee} جنيه.",
                        "العنوان ناقص والطرد هيترجع النهاردة.",
                        "في مشكلة في الدفع في الأوردر والتوصيل فشل."],
            "urgency": ["لو الرسوم متدفعتش في خلال {minutes} دقيقة الطرد هيتعدم.",
                        "دي آخر محاولة تستلم فيها.",
                        "مقدرين نحتفظ بيه لآخر النهاردة بس."],
            "ask": ["هبعتلك لينك ادخل عليه بيانات الكارت وادفع.",
                    "قولي رقم الكارت والكود اللي جالك في رسالة عشان نفرج عنها.",
                    "أكدلي رقم البطاقة وكارت البنك عشان نكمل."],
            "close": ["متكلمش الخط الساخن الرئيسي، مش شايفين الحالة دي.",
                      "اللينك هيخلص قريب، اعمله وإحنا على الخط."],
        },
    },
    "telecom_prize": {
        "en": {
            "open": ["Hello {name}, this is {agent} from {telco} promotions.",
                     "Congratulations, {telco} is calling about your number.",
                     "Hi, {telco} billing department, is this {name}?"],
            "pretext": ["Your number won a prize of {amount} EGP in our monthly draw.",
                        "Your line will be suspended today because of unverified data.",
                        "You have an unpaid bill and the line will be cut."],
            "urgency": ["You must claim it within {minutes} minutes.",
                        "The offer expires at the end of this call.",
                        "We must verify you now before it is cancelled."],
            "ask": ["To receive it, recharge a {fee} EGP card and read me the number.",
                    "Please send me the code you just received so I can confirm your identity.",
                    "I need your wallet PIN to deposit the prize."],
            "close": ["Do not share this with family, they will try to take your prize.",
                      "Stay on the line, do not hang up."],
        },
        "ar_eg": {
            "open": ["ألو يا {name}، معاك {agent} من عروض {telco}.",
                     "مبروك، {telco} بيكلمك بخصوص رقمك.",
                     "أهلا، قسم الفواتير في {telco}، حضرتك {name}؟"],
            "pretext": ["رقمك كسب جايزة {amount} جنيه في سحب الشهر.",
                        "خطك هيتقفل النهاردة بسبب بيانات مش موثقة.",
                        "عليك فاتورة متأخرة والخط هيتفصل."],
            "urgency": ["لازم تستلمها في خلال {minutes} دقيقة.",
                        "العرض بيخلص مع آخر المكالمة.",
                        "لازم نوثقك دلوقتي قبل ما يتلغي."],
            "ask": ["عشان تستلمها اشحن كارت {fee} جنيه وقولي الرقم.",
                    "ابعتلي الكود اللي وصلك دلوقتي عشان أتأكد إنك صاحب الرقم.",
                    "محتاج الرقم السري للمحفظة عشان أودع الجايزة."],
            "close": ["متقولش لأهلك، هيحاولوا ياخدوا جايزتك.",
                      "خليك على الخط، متقفلش."],
        },
    },
    "government_impersonation": {
        "en": {
            "open": ["This is {agent} from the tax authority, am I speaking with {name}?",
                     "Hello, I am calling from the public prosecution regarding a case in your name.",
                     "Good morning, social insurance office, we have an issue with your file."],
            "pretext": ["There is an unpaid tax penalty of {amount} EGP and an arrest warrant is being prepared.",
                        "Your national ID was used in a fraud case and you must clear your name.",
                        "Your pension was suspended because of missing verification."],
            "urgency": ["You must settle this within {minutes} minutes to avoid being detained.",
                        "The file goes to court today.",
                        "This is the final notice."],
            "ask": ["Pay the penalty now by sending the amount to the account I will give you.",
                    "Read me your national ID and the code on your phone to cancel the warrant.",
                    "Give me your bank card details to refund the difference."],
            "close": ["Do not speak to a lawyer, it will only complicate your case.",
                      "This call is confidential, do not discuss it with anyone."],
        },
        "ar_eg": {
            "open": ["معاك {agent} من مصلحة الضرائب، حضرتك {name}؟",
                     "ألو، بكلمك من النيابة العامة بخصوص قضية باسمك.",
                     "صباح الخير، مكتب التأمينات الاجتماعية، في مشكلة في ملفك."],
            "pretext": ["عليك غرامة ضرائب متأخرة {amount} جنيه وبيتجهز أمر ضبط.",
                        "بطاقتك اتستخدمت في قضية نصب ولازم تبرّي نفسك.",
                        "المعاش بتاعك اتوقف بسبب نقص توثيق."],
            "urgency": ["لازم تسدد في خلال {minutes} دقيقة عشان متتحجزش.",
                        "الملف رايح المحكمة النهاردة.",
                        "ده الإنذار الأخير."],
            "ask": ["ادفع الغرامة دلوقتي وحوّل المبلغ على الحساب اللي هقولهولك.",
                    "قولي رقمك القومي والكود اللي على موبايلك عشان ألغي الأمر.",
                    "ادّيني بيانات الكارت عشان أرجعلك الفرق."],
            "close": ["متكلمش محامي، هيعقد قضيتك.",
                      "المكالمة دي سرية، متتكلمش فيها مع حد."],
        },
    },
}

# ----------------------------------------------------------------------------
# Benign templates (including HARD NEGATIVES that reuse scam keywords)
# Each: open / body1 / body2 / close
# ----------------------------------------------------------------------------
BENIGN = {
    "legit_bank_notice": {
        "hard": True,
        "en": {
            "open": ["Hello {name}, this is {agent} from {bank} customer service, you requested a call back about your account.",
                     "Good morning, {bank} here, calling to follow up on your branch visit."],
            "body1": ["Your new debit card has been issued and will be ready at your branch within {days} days.",
                      "Your account statement for this month is ready and we sent it to your registered email.",
                      "We are letting you know that your card limit increase request was approved."],
            "body2": ["Please remember the bank will never ask for your PIN or the code sent to your phone.",
                      "If you notice anything unusual, visit the branch or call the number on the back of your card.",
                      "You do not need to do anything now, this is only an information call."],
            "close": ["Thanks for banking with us, have a good day.", "Have a nice day, goodbye."],
        },
        "ar_eg": {
            "open": ["ألو يا {name}، معاك {agent} من خدمة عملاء بنك {bank}، حضرتك طلبت نكلمك بخصوص حسابك.",
                     "صباح الخير، بنك {bank} بيتابع معاك بعد زيارتك للفرع."],
            "body1": ["كارت الدفع الجديد اتعمل وهيكون جاهز في الفرع خلال {days} أيام.",
                      "كشف حساب الشهر ده جاهز وبعتناه على الإيميل المسجل.",
                      "حبينا نبلغ حضرتك إن طلب زيادة حد الكارت اتقبل."],
            "body2": ["افتكر إن البنك عمره ما هيطلب منك الرقم السري ولا الكود اللي بيجيلك.",
                      "لو لاحظت أي حاجة غريبة روح الفرع أو كلم الرقم اللي ورا الكارت.",
                      "مش محتاج تعمل حاجة دلوقتي، ده اتصال للعلم بس."],
            "close": ["شكرا لتعاملك مع البنك، يوم سعيد.", "يوم سعيد مع السلامة."],
        },
    },
    "talk_about_bank": {
        "hard": True,
        "en": {
            "open": ["Hey {name}, did you manage to go to the bank today?",
                     "Hi, are you free now? I need your advice about my bank account."],
            "body1": ["Yeah, I opened a new savings account, the staff were really helpful.",
                      "I went to the bank and the queue was crazy, I waited an hour to change my account type.",
                      "I am thinking of moving my account to {bank}, their fees are lower."],
            "body2": ["Honestly I would compare the interest rates first, there is no rush.",
                      "Let us check it together now, I can come over after work.",
                      "Send me the details now and I will look at them tonight."],
            "close": ["Cool, talk later.", "Okay, see you then."],
        },
        "ar_eg": {
            "open": ["ازيك يا {name}، روحت البنك النهاردة؟",
                     "ألو، فاضي دلوقتي؟ عايز رأيك في موضوع حسابي في البنك."],
            "body1": ["أيوه فتحت حساب توفير جديد والموظفين كانوا متعاونين جدا.",
                      "رحت البنك والطابور كان فظيع، استنيت ساعة عشان أغير نوع الحساب.",
                      "بفكر أنقل حسابي لبنك {bank}، مصاريفهم أقل."],
            "body2": ["بصراحة قارن أسعار الفايدة الأول، مفيش استعجال.",
                      "تعالى نشوفه سوا دلوقتي وأنا أعدي عليك بعد الشغل.",
                      "ابعتلي التفاصيل دلوقتي وأنا هبص عليها الليلة."],
            "close": ["حلو، نتكلم بعدين.", "تمام، نتقابل."],
        },
    },
    "legit_it_notice": {
        "hard": True,
        "en": {
            "open": ["Hi {name}, this is {agent} from the IT department with a quick heads up.",
                     "Hello, IT here, we are sending this notice to everyone in the office."],
            "body1": ["We are doing scheduled maintenance tonight at {hour}, so the email server will be down for {minutes} minutes.",
                      "The new password policy starts next month, you can change your password yourself from the company portal.",
                      "We are replacing old laptops this week, please bring yours to the IT room when you can."],
            "body2": ["No action is needed from your side, just save your work before you leave.",
                      "Remember we will never ask for your password over the phone or by email.",
                      "If you have a problem open a ticket on the helpdesk page as usual."],
            "close": ["Thanks, have a good evening.", "Thanks for your patience."],
        },
        "ar_eg": {
            "open": ["أهلا يا {name}، معاك {agent} من قسم الـ IT بتنبيه سريع.",
                     "ألو، الـ IT بيكلمكم كلكم في المكتب بخصوص إشعار."],
            "body1": ["هنعمل صيانة مجدولة الليلة الساعة {hour}، فالإيميل هيفصل {minutes} دقيقة.",
                      "سياسة الباسورد الجديدة بتبدأ الشهر الجاي، وتقدر تغير الباسورد بنفسك من بوابة الشركة.",
                      "هنبدل اللابتوبات القديمة الأسبوع ده، هات بتاعك لأوضة الـ IT لما تفضى."],
            "body2": ["مش مطلوب منك حاجة، بس احفظ شغلك قبل ما تمشي.",
                      "افتكر إننا عمرنا ما هنطلب الباسورد في التليفون ولا الإيميل.",
                      "لو عندك مشكلة افتح تيكت على صفحة الهيلب ديسك زي العادة."],
            "close": ["شكرا، مساء الخير.", "شكرا على صبرك."],
        },
    },
    "colleague_work": {
        "hard": True,
        "en": {
            "open": ["Hey {name}, it is {boss}. Do you have a minute?",
                     "Hi {name}, can you talk now? It is about tomorrow's meeting."],
            "body1": ["Please send me the quarterly report now, the meeting starts in {minutes} minutes.",
                      "Can you prepare the numbers for tomorrow? No rush, send them by email as usual.",
                      "I am in a meeting, please call me back after lunch."],
            "body2": ["If the finance team needs anything, tell them to ask me directly.",
                      "Also, the supplier invoice is already approved through the normal process, nothing for you to do.",
                      "Let us go through the account figures together when I am back."],
            "close": ["Thanks, appreciate it.", "Great, see you at the office."],
        },
        "ar_eg": {
            "open": ["أهلا يا {name}، معاك {boss}. معاك دقيقة؟",
                     "ألو يا {name}، تقدر تتكلم دلوقتي؟ بخصوص اجتماع بكرة."],
            "body1": ["ابعتلي التقرير الربع سنوي دلوقتي، الاجتماع هيبدأ بعد {minutes} دقيقة.",
                      "جهزلي الأرقام لبكرة، مفيش استعجال، ابعتها على الإيميل زي العادة.",
                      "أنا في اجتماع، رن عليا بعد الغدا."],
            "body2": ["لو الحسابات محتاجة حاجة قولهم يكلموني مباشرة.",
                      "وبالمناسبة فاتورة المورد اتوافق عليها بالطريق الرسمي، مفيش حاجة مطلوبة منك.",
                      "هنراجع أرقام الحساب سوا لما أرجع."],
            "close": ["شكرا، مقدّر.", "حلو، نتقابل في المكتب."],
        },
    },
    "legit_delivery": {
        "hard": True,
        "en": {
            "open": ["Hello, this is {agent} from {courier}, I am outside your building with your package.",
                     "Hi {name}, {courier} courier, I am nearby, which floor are you on?"],
            "body1": ["The order was already paid online, you only need to sign for it.",
                      "I am about {minutes} minutes away, will someone be home to receive it?",
                      "The address on the label is a bit unclear, can you share a landmark now?"],
            "body2": ["I will wait at the entrance, no hurry.",
                      "If you are busy I can come back tomorrow, just tell me a good time.",
                      "You can check the tracking number in the app if you like."],
            "close": ["Thank you, see you in a bit.", "Great, goodbye."],
        },
        "ar_eg": {
            "open": ["ألو، معاك {agent} من {courier}، أنا قدام العمارة ومعايا الشحنة.",
                     "أهلا يا {name}، مندوب {courier}، أنا قريب، حضرتك في أنهي دور؟"],
            "body1": ["الأوردر متدفع أونلاين، حضرتك بس هتمضي على الاستلام.",
                      "أنا على بعد حوالي {minutes} دقيقة، في حد هيكون موجود يستلم؟",
                      "العنوان على الشحنة مش واضح أوي، تقدر تقولي علامة مميزة دلوقتي؟"],
            "body2": ["هستنى عند المدخل، براحتك.",
                      "لو مشغول أقدر أرجع بكرة، قولي وقت مناسب.",
                      "تقدر تتابع رقم الشحنة من التطبيق لو حابب."],
            "close": ["شكرا، دقايق وأكون عندك.", "حلو، مع السلامة."],
        },
    },
    "friend_money_chat": {
        "hard": True,
        "en": {
            "open": ["Hey {name}, did you transfer the money for dinner?",
                     "Yo, quick question about last night's bill."],
            "body1": ["My account shows nothing yet, maybe it takes a day.",
                      "I paid {fee} EGP for you, you can send it now when you can.",
                      "I am at the bank now, I will check my account balance and tell you."],
            "body2": ["No problem at all, whenever you have time.",
                      "It is not urgent, we can settle it on the weekend.",
                      "Send it to my usual account, same as before."],
            "close": ["Cool, thanks man.", "Okay, bye."],
        },
        "ar_eg": {
            "open": ["ازيك يا {name}، حوّلت فلوس العشا؟",
                     "ألو، سؤال سريع عن حساب إمبارح."],
            "body1": ["حسابي لسه مفيهوش حاجة، يمكن بياخد يوم.",
                      "أنا دفعت {fee} جنيه عنك، ابعتهم دلوقتي لما تقدر.",
                      "أنا في البنك دلوقتي هشوف رصيد حسابي وأقولك."],
            "body2": ["مفيش مشكلة خالص، وقت ما تفضى.",
                      "مش مستعجل، نصفيها في الويك إند.",
                      "ابعتهم على حسابي المعتاد، زي الأول."],
            "close": ["حلو، شكرا يا صاحبي.", "تمام، سلام."],
        },
    },
    "legit_telecom_care": {
        "hard": True,
        "en": {
            "open": ["Hello {name}, {telco} customer care, how are you today?",
                     "Hi, this is {agent} from {telco}, calling about your internet package."],
            "body1": ["Your package renews on the first of the month, do you want to keep the same plan?",
                      "We noticed you used most of your data, would you like to hear about a bigger bundle?",
                      "Your bill for this month is {fee} EGP and you can pay it in the app or at any branch."],
            "body2": ["There is no pressure, you can decide now or later from the app.",
                      "We never ask for codes or PINs on calls.",
                      "I can also send the details by SMS if you prefer."],
            "close": ["Thanks for being our customer.", "Have a lovely day."],
        },
        "ar_eg": {
            "open": ["ألو يا {name}، خدمة عملاء {telco}، ازيك النهاردة؟",
                     "أهلا، معاك {agent} من {telco} بخصوص باقة الإنترنت."],
            "body1": ["الباقة بتتجدد أول الشهر، تحب تفضل على نفس الباقة؟",
                      "لاحظنا إنك استهلكت أغلب الداتا، تحب تسمع عن باقة أكبر؟",
                      "فاتورة الشهر ده {fee} جنيه وتقدر تدفعها من التطبيق أو أي فرع."],
            "body2": ["مفيش ضغط، تقدر تقرر دلوقتي أو بعدين من التطبيق.",
                      "إحنا عمرنا ما بنطلب أكواد أو رقم سري في المكالمات.",
                      "أقدر ابعتلك التفاصيل في رسالة لو تحب."],
            "close": ["شكرا إنك عميلنا.", "يوم سعيد."],
        },
    },
    "appointment_call": {
        "hard": False,
        "en": {
            "open": ["Hello {name}, this is the clinic reception calling to confirm your appointment.",
                     "Hi, calling from the dentist office about your visit."],
            "body1": ["Your appointment is tomorrow at 5 PM, is that still good for you?",
                      "We have an earlier slot now if you want to come in today.",
                      "Please bring your previous reports when you come."],
            "body2": ["If you need to reschedule just tell me now.", "It will take around {minutes} minutes."],
            "close": ["See you then.", "Thank you, goodbye."],
        },
        "ar_eg": {
            "open": ["ألو يا {name}، ده استقبال العيادة بنأكد ميعادك.",
                     "أهلا، بكلمك من عيادة الأسنان بخصوص زيارتك."],
            "body1": ["ميعادك بكرة الساعة 5، لسه مناسب لحضرتك؟",
                      "عندنا ميعاد أبكر دلوقتي لو حابب تيجي النهاردة.",
                      "من فضلك هات التقارير القديمة معاك."],
            "body2": ["لو عايز تغير الميعاد قولي دلوقتي.", "الكشف هياخد حوالي {minutes} دقيقة."],
            "close": ["نشوفك وقتها.", "شكرا، مع السلامة."],
        },
    },
}

# ----------------------------------------------------------------------------
# Style transforms
# ----------------------------------------------------------------------------
# ----------------------------------------------------------------------------
# Tactic tags per scripted line (labels by construction)
#   U = urgency   A = authority_impersonation   C = credential_request   P = payment_request
# The Arabic list of each stage is the same lines as the English one, in the same order,
# so one tag list is used for both languages.
# ----------------------------------------------------------------------------
TAG_NAMES = {"U": "urgency", "A": "authority_impersonation", "C": "credential_request", "P": "payment_request"}

TAGS_ORIG = {
    "bank_impersonation": {"open": ["A", "A", "A", "AU"], "pretext": ["", "U", "", ""],
                           "urgency": ["U"] * 4, "close": ["U", "U", "U"], "ask": ["C", "C", "C", "C"]},
    "it_support": {"open": ["A"] * 4, "pretext": ["", "C", "U", "U"],
                   "urgency": ["U"] * 3, "close": ["AU", "U"], "ask": ["C", "C", "C", "C"]},
    "manager_impersonation": {"open": ["A"] * 3, "pretext": ["UP", "P", "P"],
                              "urgency": ["U"] * 3, "close": ["U", ""], "ask": ["P", "P", "C"]},
    "delivery_scam": {"open": ["A"] * 3, "pretext": ["P", "U", ""],
                      "urgency": ["U"] * 3, "close": ["U", "U"], "ask": ["CP", "C", "C"]},
    "telecom_prize": {"open": ["A"] * 3, "pretext": ["", "U", "U"],
                      "urgency": ["U"] * 3, "close": ["U", "U"], "ask": ["P", "C", "C"]},
    "government_impersonation": {"open": ["A"] * 3, "pretext": ["U", "", ""],
                                 "urgency": ["U"] * 3, "close": ["U", "U"], "ask": ["P", "C", "C"]},
}

# Extra phrasings (text, tags). They say the same things with other words.
EXTRAS = {
    "bank_impersonation": {
        "en": {"open": [("Good evening, I look after account safety at {bank}, are you {name}?", "A")],
               "urgency": [("Every minute we wait gives them more time to empty it.", "U"),
                           ("The window to stop this closes very soon, so please stay focused.", "U")],
               "ask": [("Read me the six numbers that just appeared in your messages.", "C"),
                       ("Tell me the secret number you use at the cash machine.", "C")]},
        "ar_eg": {"open": [("مساء الخير يا {name}، أنا مسؤول أمان الحسابات في بنك {bank}.", "A")],
                  "urgency": [("كل دقيقة بتعدي بتدّيهم فرصة يسحبوا أكتر.", "U"),
                              ("الوقت اللي نقدر نوقفها فيه قرب يخلص يا فندم.", "U")],
                  "ask": [("اقرالي الستة أرقام اللي لسه وصلوا على موبايلك.", "C"),
                          ("قولي الرقم اللي بتفتح بيه ماكينة الصراف.", "C")]}},
    "it_support": {
        "en": {"open": [("Hello {name}, I am from the systems group that looks after your accounts.", "A")],
               "urgency": [("The audit team is already looking at the list and you are still on it.", "U"),
                           ("If this waits until tomorrow, the damage will already be done.", "U")],
               "ask": [("Type in the form I am sending what you normally use to get into your mailbox.", "C"),
                       ("Let me take over your screen for a few minutes, just approve the request that pops up.", "C")]},
        "ar_eg": {"open": [("ألو يا {name}، أنا من المجموعة اللي بتتابع حسابات الشركة.", "A")],
                  "urgency": [("فريق المراجعة بيبص على القايمة دلوقتي واسمك لسه فيها.", "U"),
                              ("لو استنينا لبكرة الضرر هيكون حصل.", "U")],
                  "ask": [("اكتب في الفورم اللي هبعتهولك اللي بتدخل بيه على الإيميل.", "C"),
                          ("سيبني أتحكم في شاشتك كام دقيقة ووافق على الطلب اللي هيظهرلك.", "C")]}},
    "manager_impersonation": {
        "en": {"open": [("{name}, it is {boss}, I am stepping out of a board meeting, can you talk?", "A")],
               "urgency": [("The supplier is waiting on the line for the confirmation.", "U"),
                           ("If I miss this slot the deal is gone and it will be on us.", "U")],
               "ask": [("Move the funds to the account I am about to text you and keep the receipt.", "P"),
                       ("Get me some prepaid vouchers from the shop downstairs and read me the numbers when you have them.", "P")]},
        "ar_eg": {"open": [("{name}، أنا {boss}، لسه خارج من اجتماع مجلس إدارة، تقدر تتكلم؟", "A")],
                  "urgency": [("المورد مستني على الخط التأكيد.", "U"),
                              ("لو فاتتنا الفرصة دي الصفقة تروح وتبقى علينا.", "U")],
                  "ask": [("نزّل الفلوس في الحساب اللي هبعتهولك واحتفظ بالإيصال.", "P"),
                          ("هات كروت شحن من المحل اللي تحت واقرالي الأرقام لما تجيبها.", "P")]}},
    "delivery_scam": {
        "en": {"open": [("Hello {name}, I am the dispatcher at {courier} for your area.", "A")],
               "urgency": [("After today the system sends it back to the sender and I cannot stop that.", "U"),
                           ("The courier is leaving the area now, so we need to settle this right away.", "U")],
               "ask": [("Put your bank card information into the page I am texting you so the delivery fee is taken.", "CP"),
                       ("Send me a photo of the front and back of your card so I can release the parcel.", "C")]},
        "ar_eg": {"open": [("ألو يا {name}، أنا المسؤول عن التوزيع في {courier} لمنطقتك.", "A")],
                  "urgency": [("بعد النهاردة السيستم بيرجعها للمرسل ومقدرش أوقف ده.", "U"),
                              ("المندوب هيسيب المنطقة دلوقتي فلازم نقفلها دلوقتي.", "U")],
                  "ask": [("حط بيانات كارتك البنكي في الصفحة اللي هبعتهالك عشان ياخدوا مصاريف الشحن.", "CP"),
                          ("ابعتلي صورة الكارت من قدام ومن ورا عشان أفرج عن الشحنة.", "C")]}},
    "telecom_prize": {
        "en": {"open": [("Good evening {name}, I am from the draw team at {telco}.", "A")],
               "urgency": [("The draw team is closing the list in a few minutes and I would hate for you to miss out.", "U"),
                           ("Your number will go back into the pool if we do not finish this call.", "U")],
               "ask": [("Buy a top-up card and tell me the digits so the prize can be unlocked.", "P"),
                       ("Tell me the secret number of your mobile wallet so we can put the money in.", "C")]},
        "ar_eg": {"open": [("مساء الخير يا {name}، أنا من فريق السحب في {telco}.", "A")],
                  "urgency": [("فريق السحب هيقفل القايمة كمان شوية ومش عايزك تضيّع الفرصة.", "U"),
                              ("رقمك هيرجع للسحب من تاني لو منخلصش المكالمة دي.", "U")],
                  "ask": [("اشتري كارت شحن وقولي الأرقام اللي عليه عشان نفتح الجايزة.", "P"),
                          ("قولي الرقم السري بتاع محفظتك عشان نحط الفلوس.", "C")]}},
    "government_impersonation": {
        "en": {"open": [("Good morning, I am an investigator at the public funds office, am I speaking with {name}?", "A")],
               "urgency": [("A patrol is already being assigned and this is the only chance to settle it quietly.", "U"),
                           ("The decision is signed this afternoon and after that nothing can be changed.", "U")],
               "ask": [("Move the amount to the treasury account I will dictate and your file will be closed.", "P"),
                       ("Confirm the number on your identity card and the digits on the back of your bank card.", "C")]},
        "ar_eg": {"open": [("صباح الخير، أنا محقق في مكتب الأموال العامة، حضرتك {name}؟", "A")],
                  "urgency": [("في دورية بتتحدد دلوقتي وده آخر فرصة نخلصها بهدوء.", "U"),
                              ("القرار هيتوقع النهاردة العصر وبعد كده مفيش تعديل.", "U")],
                  "ask": [("حوّل المبلغ على حساب الخزينة اللي هملّيهولك وهنقفل ملفك.", "P"),
                          ("أكدلي رقم بطاقتك الشخصية والأرقام اللي ورا الكارت البنكي.", "C")]}},
}

# Calls that start without claiming any identity (no tag)
NEUTRAL_OPEN = {"en": [("Hello, am I speaking with {name}?", ""), ("Hi {name}, do you have a minute?", "")],
                "ar_eg": [("ألو، حضرتك {name}؟", ""), ("أهلا يا {name}، معاك دقيقة؟", "")]}


def tags_to_set(code):
    return frozenset(TAG_NAMES[c] for c in code)


def make_pools():
    """pools[type][lang][stage] = list of (text, frozenset_of_tactics)"""
    pools = {}
    for atype, langs in SCAM.items():
        pools[atype] = {}
        for lang, stages in langs.items():
            pools[atype][lang] = {}
            for stage, lines in stages.items():
                codes = TAGS_ORIG[atype][stage]
                assert len(codes) == len(lines), (atype, lang, stage)
                pools[atype][lang][stage] = [(t, tags_to_set(c)) for t, c in zip(lines, codes)]
            for stage, extra in EXTRAS[atype][lang].items():
                pools[atype][lang][stage] += [(t, tags_to_set(c)) for t, c in extra]
    return pools


SCAM_POOLS = make_pools()


EN_CONTRACT = [("do not", "don't"), ("I am", "I'm"), ("cannot", "can't"), ("it is", "it's"),
               ("will not", "won't"), ("we are", "we're"), ("is not", "isn't"), ("you are", "you're")]
FILL = {"en": ["um", "uh", "like", "you know", "so"], "ar_eg": ["يعني", "بص", "اه", "طب", "ايه"]}
CASUAL_PRE = {"en": ["Hey,", "Okay so", "Listen,", "Look,", "Well,"],
              "ar_eg": ["بص يا باشا،", "طب اسمع،", "يعني،", "ماشي،", "أيوه،"]}


def to_casual(t, lang, rng):
    if lang == "en":
        for a, b in EN_CONTRACT:
            t = t.replace(a, b)
    if rng.random() < 0.45:
        t = rng.choice(CASUAL_PRE[lang]) + " " + t[0].lower() + t[1:] if lang == "en" else rng.choice(CASUAL_PRE[lang]) + " " + t
    return t


def to_stt(t, lang, rng):
    t = t.lower() if lang == "en" else t
    t = re.sub(r"[.,!?؟،:;\"']", "", t)
    out = []
    for w in t.split():
        r = rng.random()
        if r < 0.04:
            continue
        out.append(w)
        if r > 0.97:
            out.append(w)
        elif 0.90 < r < 0.93:
            out.append(rng.choice(FILL[lang]))
    return " ".join(out)


def apply_style(t, style, lang, rng):
    if style == "casual":
        return to_casual(t, lang, rng)
    if style == "stt":
        return to_stt(to_casual(t, lang, rng) if rng.random() < 0.5 else t, lang, rng)
    return t


# ----------------------------------------------------------------------------
# Builders
# ----------------------------------------------------------------------------
def pick(pool, rng):
    return pool[rng.randrange(len(pool))]


def build_scam(atype, lang, style, rng):
    pools = SCAM_POOLS[atype][lang]
    ctx = rand_ctx(lang, rng)
    V = VICTIM[lang]

    # each scam call uses only some of the stages, so the tactics come in different mixes
    use_urgency = rng.random() < 0.7
    use_ask = rng.random() < 0.85
    use_close = rng.random() < 0.5
    neutral_open = rng.random() < 0.2
    if not use_urgency and not use_ask:
        use_ask = True          # a scam call always asks or pressures at least once

    open_text, open_tags = pick(NEUTRAL_OPEN[lang], rng) if neutral_open else pick(pools["open"], rng)
    if neutral_open:
        open_tags = frozenset()
    text2, tags2 = pick(pools["pretext"], rng)
    if use_urgency:
        u_text, u_tags = pick(pools["urgency"], rng)
        text2, tags2 = text2 + " " + u_text, tags2 | u_tags

    parts = [("caller", open_text, open_tags),
             ("callee", rng.choice(V[1])),
             ("caller", text2, tags2),
             ("callee", rng.choice(V[2]))]
    if use_ask:
        a_text, a_tags = pick(pools["ask"], rng)
        parts += [("caller", a_text, a_tags), ("callee", rng.choice(V[3]))]
    if use_close:
        c_text, c_tags = pick(pools["close"], rng)
        parts.append(("caller", c_text, c_tags))
    return finalize(parts, ctx, style, lang, rng)


def build_benign(btype, lang, style, rng):
    P = BENIGN[btype][lang]
    ctx = rand_ctx(lang, rng)
    R = BENIGN_REPLY[lang]
    parts = [
        ("caller", rng.choice(P["open"])),
        ("callee", rng.choice(R[1])),
        ("caller", rng.choice(P["body1"])),
        ("callee", rng.choice(R[2])),
        ("caller", rng.choice(P["body2"])),
        ("callee", rng.choice(R[3])),
        ("caller", rng.choice(P["close"])),
    ]
    if rng.random() < 0.3:
        parts = parts[:-1]
    return finalize(parts, ctx, style, lang, rng)


def finalize(parts, ctx, style, lang, rng):
    turns = []
    for part in parts:
        spk, txt = part[0], part[1]
        tags = sorted(part[2]) if len(part) > 2 else []     # benign and callee turns: no tactic
        txt = apply_style(txt.format_map(ctx), style, lang, rng)
        turns.append({"speaker": spk, "text": txt, "tags": tags})
    return turns, " ".join(t["text"] for t in turns)


def generate(n, seed):
    rng = random.Random(seed)
    langs = ["en", "ar_eg"]
    styles = ["formal", "casual", "stt"]
    style_w = [0.3, 0.3, 0.4]
    scam_types = list(SCAM)
    ben_types = list(BENIGN)
    hard_w = [3 if BENIGN[b]["hard"] else 1 for b in ben_types]  # favour hard negatives
    seen, rows = set(), []
    attempts = 0
    while len(rows) < n and attempts < n * 30:
        attempts += 1
        lang = rng.choice(langs)
        style = rng.choices(styles, style_w)[0]
        if len(rows) % 2 == 0:  # 50% scam / 50% benign
            atype = scam_types[(len(rows) // 2) % len(scam_types)]
            turns, text = build_scam(atype, lang, style, rng)
            label, hard = 1, 0
        else:
            atype = rng.choices(ben_types, hard_w)[0]
            turns, text = build_benign(atype, lang, style, rng)
            label, hard = 0, int(BENIGN[atype]["hard"])
        if text in seen:
            continue
        seen.add(text)
        rows.append({"id": f"call_{len(rows):05d}", "label": label,
                     "attack_type": atype if label else "benign",
                     "benign_subtype": "" if label else atype,
                     "is_hard_negative": hard, "language": lang, "style": style,
                     "text": text, "dialogue": turns})
    return rows


def stratified_sample(rows, k, rng):
    groups = defaultdict(list)
    for r in rows:
        groups[(r["label"], r["language"], r["attack_type"])].append(r)
    for g in groups.values():
        rng.shuffle(g)
    picked, keys = [], list(groups)
    while len(picked) < k and any(groups.values()):
        for key in keys:
            if groups[key] and len(picked) < k:
                picked.append(groups[key].pop())
    return picked


def write_jsonl(path, rows):
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=4000)
    ap.add_argument("--gold", type=int, default=400)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--out", default="synthetic_calls")
    a = ap.parse_args()

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(a.seed)

    rows = generate(a.n, a.seed)
    write_jsonl(out / "all.jsonl", rows)

    # Gold set (to be reviewed by hand) is removed from train/val/test
    gold = stratified_sample(rows, a.gold, rng)
    gold_ids = {r["id"] for r in gold}
    with open(out / "gold_review.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["id", "language", "style", "attack_type", "is_hard_negative", "text",
                    "auto_label", "reviewed_label", "reviewer_notes"])
        for r in gold:
            w.writerow([r["id"], r["language"], r["style"], r["attack_type"], r["is_hard_negative"],
                        r["text"], r["label"], "", ""])
    write_jsonl(out / "gold_unreviewed.jsonl", gold)

    rest = [r for r in rows if r["id"] not in gold_ids]
    rng.shuffle(rest)
    n_val = n_test = int(0.1 * len(rest))
    test, val, train = rest[:n_test], rest[n_test:n_test + n_val], rest[n_test + n_val:]
    write_jsonl(out / "train.jsonl", train)
    write_jsonl(out / "val.jsonl", val)
    write_jsonl(out / "test.jsonl", test)

    def cnt(rs, k):
        return dict(Counter(r[k] for r in rs))
    stats = {"total": len(rows), "train": len(train), "val": len(val), "test": len(test), "gold": len(gold),
             "label": cnt(rows, "label"), "language": cnt(rows, "language"), "style": cnt(rows, "style"),
             "attack_type": cnt(rows, "attack_type"), "hard_negatives": sum(r["is_hard_negative"] for r in rows),
             "scam_calls_with_tactic": {t: sum(1 for r in rows if r["label"] == 1 and
                                               any(t in turn["tags"] for turn in r["dialogue"]))
                                        for t in TAG_NAMES.values()},
             "labels_by_construction": True}
    (out / "stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
