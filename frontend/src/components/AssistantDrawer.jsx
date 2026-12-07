import React, { useEffect, useRef, useState } from 'react';
import { assistantApi, gatewayApi, pdfApi, sharingApi } from '../services/apiClient';
import { useLocale } from './Locale';
import FormattedReply from './FormattedReply';

const fields = {
  name: ['Name','الاسم'], major: ['Major','التخصص'], studentCode: ['Student code','كود الطالب'],
  course: ['Course','المقرر'], grade: ['Grade','الدرجة'], notes: ['Notes','الملاحظات']
};
const reasons = {
  outside_policy: ['outside the recipient’s allowed fields','خارج الحقول المسموحة للمستلم'],
  hidden_column: ['the source column is hidden','العمود الأصلي مخفي'],
  hidden_row: ['the source row is hidden','الصف الأصلي مخفي'],
  hidden_sheet: ['the source sheet is hidden','الشيت الأصلي مخفي'],
  other_sheet: ['this sheet wasn’t selected','الشيت ده خارج الشيت المحدد'],
  formula: ['formulas are excluded from the values-only copy','المعادلات بتتشال من نسخة القيم فقط'],
  invalid_value: ['Excel error values are excluded','قيم أخطاء Excel بتتشال'],
  cell_comment: ['cell comments are excluded','تعليقات الخلايا بتتشال'],
  EGYPT_NATIONAL_ID: ['a possible national ID was detected','الفحص لقى رقم قومي محتمل']
};
const XLSX = /\.xlsx$/i;
const text = (language, en, ar) => language === 'ar' ? ar : en;
const label = (language, options) => options[language === 'ar' ? 1 : 0];
const fieldList = (language, policy) => policy.fields.map(key => label(language, fields[key])).join(language === 'ar' ? '، ' : ', ');
const policyName = (lang, policy, t) => tFor(lang, t, policy.name, { 'Training placement':'تنسيق التدريب','Examination results':'نتائج الامتحانات' });
const tFor = (lang,t, key, defaults) => lang === 'ar' ? defaults[key] || t(key) : key;
const recipientName = (lang, policy, t) => tFor(lang, t, policy.recipient, { 'Training company':'شركة التدريب','Examination committee':'لجنة الامتحانات' });

function explain(lang, policy, decision, field, t) {
  const policyLabel = policyName(lang,policy,t) + ' · v' + policy.version;
  const denied = decision.affectedFields.filter(item => item.action !== 'keep' && (!field || field === item.field));
  if (denied.length) {
    const details = denied.slice(0,5).map(item => {
      const fieldName = item.field ? label(lang, fields[item.field]) : text(lang,'Workbook content','محتوى الملف');
      const why = reasons[item.reason] ? label(lang,reasons[item.reason]) : t(item.reason);
      return fieldName + (item.address ? ' (' + item.sheet + '!' + item.address + ')' : '') + ' — ' + why;
    });
    return policyLabel + '\n' + details.join('\n');
  }
  return policyLabel + '\n' + text(lang, 'The current preview contains no removal matching that field.',
    'المعاينة الحالية مافيهاش سبب استبعاد للحقل ده. حدّد اسم الحقل أو راجع تفاصيل المعاينة.');
}

async function verify(file, receipt) {
  if (!file || !receipt || !/\.(xlsx|pdf)$/i.test(file.name) || receipt.size > 16384 || file.size > 20 * 1024 * 1024) return null;
  const { requestId } = JSON.parse(await receipt.text());
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const hash = Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2,'0')).join('');
  return (await (XLSX.test(file.name) ? sharingApi : pdfApi).verify(requestId,hash)).data.status;
}

export default function AssistantDrawer({ context, onClose, onReview }) {
  const { locale, t } = useLocale();
  const dialog = useRef(null);
  const entryId = useRef(0);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [entries, setEntries] = useState([]);
  const [copyState, setCopyState] = useState(null);
  const [file, setFile] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const [manualPolicy, setManualPolicy] = useState('');
  const [chosenPolicy, setChosenPolicy] = useState('');
  const currentFile = file || context?.file;
  const selectedPolicy = manualPolicy || (context?.file === currentFile ? context?.policy?.id : '') || chosenPolicy;
  const say = (en,ar) => text(locale,en,ar);
  const suggestions = [
    ['Is the inspection service running?', 'هل خدمة الفحص شغّالة؟'],
    ['Why was the grade removed?', 'ليه الدرجة اتشالت؟'],
    ['Draft a message for the recipient', 'جهّز مسودة رسالة للمستلم']
  ];
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  async function workbookScan() {
    if (!currentFile || !XLSX.test(currentFile.name)) return null;
    if (!file && context?.file === currentFile && context.scan) return context.scan;
    return (await sharingApi.workbook('scan',currentFile)).data;
  }

  async function workbookPreview(policy, scan) {
    if (!scan || !policy) return null;
    if (!file && context?.preview?.decision.policy.id === policy.id &&
        context.preview.decision.policy.version === policy.version && context?.file === currentFile) {
      return { preview:context.preview, file:currentFile, sheet:context.sheet, scan, policy };
    }
    const visible = scan.sheets.filter(sheet => sheet.state === 'visible');
    const sheet = (!file && context?.sheet) || (visible.length === 1 ? visible[0].name : '');
    if (!sheet) return null;
    const { data:preview } = await sharingApi.workbook('preview',currentFile,{policyId:policy.id,policyVersion:policy.version,sheet});
    return { preview, file:currentFile, sheet, scan, policy };
  }

  async function ask(value) {
    const message = value.trim();
    if (!message || busy) return;
    const language = /\p{Script=Arabic}/u.test(message) ? 'ar' : 'en';
    const tr = (en,ar) => text(language,en,ar);
    const finish = (reply, extra = {}) => {
      const id = ++entryId.current;
      setEntries(previous => [...previous.slice(-9), { id, reply, language, ...extra }]);
    };
    const pickWorkbook = () => finish(tr('Choose an Excel workbook and select its source sheet in Document Sharing.',
      'اختار ملف Excel. لو فيه أكتر من شيت ظاهر، اختار الشيت المطلوب من شاشة مشاركة المستندات.'));
    const askPlan = prompt => assistantApi.ask({ question:prompt, language, ...(selectedPolicy && {policyId:selectedPolicy}),
      ...(chosenPolicy && {priorPolicyId:chosenPolicy}) });
    setQuestion(''); setBusy(true);
    try {
      const { data } = await askPlan(message);
      if (data.policy && ['draft','preview','policy','explain'].includes(data.tool)) setChosenPolicy(data.policy.id);
      switch (data.tool) {
        case 'health':
          return finish(data.status === 'ready'
            ? tr('The inspection service is running. A test DLP request succeeded.', 'أيوه، خدمة الفحص شغّالة. جرّبت طلب فحص فعلي ونجح.')
            : tr('The inspection service did not pass the live DLP check.', 'خدمة الفحص ما نجحتش في اختبار DLP الفعلي.'));
        case 'devices':
          return finish(data.devices.length ? data.devices.map(device => device.name + ' · ' + device.state +
            (device.lastSeenAt ? ' · ' + new Date(device.lastSeenAt).toLocaleString(language,{timeZone:'Africa/Cairo'}) : '')).join('\n')
            : tr('No enrolled devices are available in this workspace.','مافيش أجهزة مسجلة في مساحة العمل دي.'));
        case 'denied':
          return finish(tr('Your account cannot do that in the assistant.','صلاحية حسابك ما تسمحش بالطلب ده من المساعد.'));
        case 'unsupported':
          return finish(tr('The assistant can prepare a preview or draft. Confirm exports in Document Sharing. Sending messages and changing settings are not available here.',
            'المساعد يقدر يجهّز معاينة أو مسودة. تأكيد التصدير من شاشة مشاركة المستندات. الإرسال وتعديل الإعدادات مش متاحين هنا.'));
        case 'clarify':
          return finish(data.need === 'recipients' ? tr('Which two recipients should I compare?', 'عايز تقارن أنهي جهتين؟')
            : tr('Who is the recipient, and what is the purpose?','الجهة المستلمة مين، والغرض من المشاركة إيه؟'));
        case 'policy_missing':
          return finish(tr('No sharing policy matched that recipient and purpose. Tell me the exact recipient and purpose.', 'مالقيتش سياسة مشاركة مطابقة للجهة والغرض دول. قولّي اسم الجهة والغرض بالتحديد.'));
        case 'policy': {
          const p = data.policy;
          const facts = policyName(language,p,t) + ' · v' + p.version + '\n' +
            tr('Fields under this policy: ', 'الحقول في السياسة دي: ') + fieldList(language,p) + '\n';
          if (!data.purposeConfirmed) return finish(facts +
            tr('Is the purpose “' + p.purpose + '”?', 'هل الغرض هو «' + tFor(language,t,p.purpose,{'Training placement':'تنسيق التدريب','Review examination results':'مراجعة نتائج الامتحانات'}) + '»؟'));
          const review = currentFile && XLSX.test(currentFile.name) ? await workbookPreview(p,await workbookScan()) : null;
          if (!review) return finish(facts + tr('Choose a workbook so the sharing engine can inspect the release.',
            'اختار الكشف عشان محرّك المشاركة يفحص نسخة المستلم ويحدد نتيجتها.'));
          return finish(facts + (review.preview.status === 'blocked'
            ? tr('The sharing engine blocked this recipient copy.', 'محرّك المشاركة وقف تصدير نسخة المستلم دي.')
            : tr('The recipient copy passed inspection. Review it before confirming export.', 'نسخة المستلم اجتازت الفحص. راجعها قبل تأكيد التصدير.')), { review });
        }
        case 'compare': {
          const scan = await workbookScan();
          const copies = await Promise.all(data.policies.map(policy => workbookPreview(policy,scan)));
          return finish(data.policies.map((p,index) => {
            const result = copies[index]?.preview;
            return recipientName(language,p,t) + ' · v' + p.version + ' — ' + fieldList(language,p) +
              (result ? ' · ' + (result.status === 'blocked' ? tr('Export blocked','التصدير متوقّف') : tr('Inspection passed','اجتاز الفحص')) : '');
          }).join('\n') + (!copies.every(Boolean) ? '\n' + tr('Choose a workbook to compare its actual recipient previews.', 'اختار ملف عشان أقارن معاينتي المستلمين فعليًا.') : ''));
        }
        case 'explain':
        case 'preview': {
          if (!data.policy) return finish(tr('Which recipient policy should I use?','أستخدم سياسة أنهي جهة؟'));
          const review = await workbookPreview(data.policy,await workbookScan());
          if (!review) return pickWorkbook();
          if (data.tool === 'explain') return finish(explain(language,data.policy,review.preview.decision,data.field,t));
          const status = review.preview.status === 'blocked' ? tr('The generated copy is blocked by inspection.','فحص النسخة الناتجة وقف التصدير.')
            : tr('The recipient preview passed inspection. Review it before confirming export.', 'معاينة المستلم اجتازت الفحص. راجعها قبل ما تؤكد التصدير.');
          finish(status, { review });
          if (data.draft) {
            const prompt = tr('Draft an email for the selected recipient.', 'جهّز مسودة رسالة للمستلم');
            const draft = (await assistantApi.ask({ question:prompt, language, policyId:data.policy.id })).data;
            finish(draft.reply || tr('The protected draft could not be generated.', 'تعذّر إظهار مسودة بعد الفحص.'), { draft: Boolean(draft.reply) });
          }
          return;
        }
        case 'verify': {
          setShowReceipt(true);
          const status = await verify(currentFile,receipt);
          return finish(status === 'match' ? tr('The file matches the export recorded in your account.','الملف مطابق للتصدير المسجل في حسابك.')
            : status === 'different' ? tr('The file differs from the recorded export.','الملف مختلف عن التصدير المسجل.')
            : status === 'unavailable' ? tr('No matching export record was found in your account.','مالقيتش سجل تصدير مطابق في حسابك.')
            : tr('Choose the exported PDF or Excel file and its JSON receipt, then ask again.','اختار ملف PDF أو Excel المُصدّر وإيصاله JSON، وبعدها اسأل تاني.'));
        }
        case 'document': {
          if (!currentFile) return finish(tr('Choose a file to ask about.', 'اختار الملف اللي عايز تسأل عنه.'));
          if (XLSX.test(currentFile.name)) {
            const scan = await workbookScan();
            return finish(tr('Workbook inspection', 'نتيجة فحص Excel') + '\n' +
              tr('Sheets: ','عدد الشيتات: ') + scan.sheets.length + '\n' +
              tr('Hidden sheets: ','الشيتات المخفية: ') + scan.sheets.filter(sheet=>sheet.state !== 'visible').length + '\n' +
              tr('Findings: ','النتائج: ') + scan.findings.length);
          }
          if ((await gatewayApi.status()).data?.destination !== 'local') {
            return finish(tr('A local model is required for document questions.','السؤال عن المستند محتاج موديل محلي.'));
          }
          return finish((await gatewayApi.document(currentFile,message,true)).data.reply ||
            tr('Document delivery was blocked by inspection.', 'الفحص وقف إرسال المستند للموديل.'));
        }
        case 'draft':
          return finish(data.reply || tr('The protected draft could not be shown.','تعذّر إظهار المسودة بعد الفحص.'), { draft: Boolean(data.reply) });
        default:
          return finish(data.reply || tr('The protected reply could not be shown.','تعذّر إظهار الرد بعد الفحص.'));
      }
    } catch (error) { finish(error.message); }
    finally { setBusy(false); }
  }

  return <dialog className="nuvora-assistant glass-card" ref={dialog} onCancel={event => {event.preventDefault(); onClose();}} aria-labelledby="assistant-title">
    <header className="assistant-drawer-header">
      <h2 id="assistant-title">{say('Nuvora Assistant','مساعد Nuvora')}</h2>
      <button type="button" className="btn-secondary" onClick={onClose}>{say('Close assistant','اقفل المساعد')}</button>
    </header>
    <div className="assistant-drawer-main">
      <details open={showReceipt || undefined}>
        <summary>{say('File and receipt','الملف والإيصال')}</summary>
        <label className="feature-field">{say('Choose a file on this device','اختار ملف من الجهاز')}
          <input type="file" accept=".xlsx,.pdf,.docx,.pptx,.png,.jpg,.jpeg,.txt,.csv" disabled={busy} onChange={e=>setFile(e.target.files[0] || null)} />
        </label>
        <label className="feature-field">{say('Receipt (JSON)','الإيصال (JSON)')}
          <input type="file" accept=".json" disabled={busy} onChange={e=>setReceipt(e.target.files[0] || null)} />
        </label>
        <label className="feature-field">{say('Recipient context','الجهة المستلمة')}
          <select value={manualPolicy} onChange={e=>setManualPolicy(e.target.value)} disabled={busy}>
            <option value="">{say('Use current document context','استخدم سياق المستند الحالي')}</option>
            <option value="training">{say('Training company','شركة التدريب')}</option>
            <option value="exams">{say('Examination committee','لجنة الامتحانات')}</option>
          </select>
        </label>
      </details>
      {currentFile && <p className="gateway-footnote">{say('Current file','الملف الحالي')} · <bdi>{currentFile.name}</bdi></p>}
      <div className="document-actions assistant-suggestions">
        {suggestions.map(([en,ar]) => <button type="button" key={en} className="btn-secondary" disabled={busy} onClick={()=>ask(say(en,ar))}>{say(en,ar)}</button>)}
      </div>
      <div className="assistant-responses" aria-live="polite" aria-relevant="additions">
        {entries.map(entry => <article className="assistant-response" dir={entry.language === 'ar' ? 'rtl' : 'ltr'} key={entry.id}>
          <FormattedReply text={entry.reply} />
          {entry.draft && <button type="button" className="btn-secondary" onClick={async () => {
            try { await navigator.clipboard.writeText(entry.reply); setCopyState({ id:entry.id, copied:true }); }
            catch { setCopyState({ id:entry.id, copied:false }); }
          }}>{copyState?.id === entry.id ? (copyState.copied ? say('Copied','اتنسخت') : say('Select and copy the text','حدّد النص وانسخه'))
            : say('Copy draft','انسخ المسودة')}</button>}
          {entry.review && <>
            <p>{entry.review.preview.headers.join(' · ')} · {entry.review.preview.dataRowCount} {say('rows','صفوف')}</p>
            {entry.review.preview.findings.map(f=><p key={JSON.stringify(f)}><bdi>{f.sheet}!{f.address}</bdi> · {t(f.type)}</p>)}
            <button type="button" className="btn-primary" onClick={()=>onReview(entry.review)}>{say('Review in Document Sharing','راجع في شاشة مشاركة المستندات')}</button>
          </>}
        </article>)}
      </div>
      {busy && <p role="status">{say('Checking your request…','جارٍ فحص طلبك…')}</p>}
    </div>
    <form className="assistant-compose" aria-busy={busy} onSubmit={event=>{event.preventDefault();ask(question);}}>
      <label htmlFor="assistant-question">{say('Ask Nuvora','اسأل Nuvora')}</label>
      <textarea id="assistant-question" value={question} onChange={event=>setQuestion(event.target.value)} maxLength={1500} rows={2} autoFocus />
      <button type="submit" className="btn-primary" disabled={busy || !question.trim()}>{say('Ask','اسأل')}</button>
    </form>
  </dialog>;
}

