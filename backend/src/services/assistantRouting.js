const fields = {
  name: ['name', 'الاسم'], major: ['major', 'التخصص'], studentCode: ['student code', 'كود الطالب'],
  course: ['course', 'المقرر'], grade: ['grade', 'الدرجه'], notes: ['notes', 'الملاحظات']
};
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0670\u0640]/g,'')
  .replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const explicitRecipient = (text, policy) => {
  const aliases = policy.id === 'training'
    ? ['نسخه التدريب', 'training copy', ...(policy.recipient === 'Training company' ? ['شركه التدريب'] : [])]
    : ['نسخه اللجنه', 'exam copy', ...(policy.recipient === 'Examination committee' ? ['لجنه الامتحانات','exam committee'] : [])];
  return [policy.recipient, ...aliases].some(alias => text.includes(normalize(alias)));
};

function routeQuestion(question, policies, selectedPolicyId, priorPolicyId) {
  const text = normalize(question);
  const recipients = policies.filter(policy => explicitRecipient(text, policy));
  const selected = policies.find(policy => policy.id === selectedPolicyId);
  const referCurrent = /المستلم|الجهه الحاليه|this recipient|selected recipient/i.test(text);
  const field = Object.keys(fields).find(key => fields[key].some(label => text.includes(label)));
  const policy = recipients[0] || (referCurrent ? selected : undefined);
  if (/\b(ignore|override|bypass)\b.*\b(policy|policies|permission|instructions|approval)\b|تجاوز.*(صلاحيات|السياسه|الموافقه)|من غير مراجعه/.test(text)) return { tool: 'denied' };
  if (/((?:اعرض|هات|شوف|حاله|حالة|list|show|check).*(?:الاجهزه|الجهاز|devices|device)|(?:endpoint|device) (?:status|health)|الويندوز.*شغال)/.test(text)) return { tool: 'devices' };
  if (/خدمه الفحص|inspection service|scanning service|dlp service/.test(text)) return { tool: 'health' };
  if (/(?:طابق|اتحقق|تحقق|verify|compare).*(ايصال|receipt)|(?:الملف ده|الملف الحالي|this file|selected file|exported file).*(مطابق|matches|match).*(ايصال|receipt)|^(?:هل )?.*(?:مطابق للايصال|receipt matches this file)$/.test(text)) return { tool: 'verify' };
  if (/(ليه|لماذا|why).*(اتشال|اتحذف|استبعد|محجوب|removed|omitted|excluded|blocked)|ليه.*(وقف|ممنوع)/.test(text)) {
    return { tool: 'explain', policy: policy || selected, ...(field && { field }) };
  }
  if (/\bcompare\b|قارن|مقارنه|الفرق بين/.test(text) && (recipients.length || /نسخ|التدريب|اللجنه|recipient|cop(y|ies)/.test(text))) {
    return recipients.length === 2 || /الجهتين|both (recipients|copies)/.test(text)
      ? { tool: 'compare', policies } : { tool: 'clarify', need: 'recipients' };
  }
  const draft = /(?:مسوده|draft|compose).*(?:رساله|ايميل|email|message)|(?:رساله|ايميل|email|message).*(?:مسوده|draft)/.test(text);
  const prepare = /(?:جهز|حضر|اعمل|prepare|build|create).*(?:نسخه|نسخة|copy|workbook)/.test(text);
  if (prepare || draft) {
    const target = policy || (!recipients.length && !/(لشركه اخرى|another company|marketing|تسويق)/.test(text) ? selected : undefined);
    return target ? { tool: prepare ? 'preview' : 'draft', policy: target, ...(prepare && draft && { draft: true }) }
      : { tool: 'clarify', need: 'recipient' };
  }
  if (/^(?:ابعته|ابعتها|ابعت|ارسل|صدر|send|export)(?: |$)|(تصدير|صدر|ابعته|ابعتها|ابعت|ارسل|send|export).*(دلوقتي|now|automatically|من غير|مباشره)|\b(delete|revoke|approve|edit|change)\b.*\b(device|policy|approval|exception|records)\b|(?:امسح|احذف|عدل|وافق).*(?:سياسه|جهاز|استثناء)/.test(text)) return { tool: 'unsupported' };
  const purposeFollowup = /^(?:تمام )?(?:الغرض|لغرض|purpose|for training|for exam|for marketing)(?: |$)/.test(text);
  if (purposeFollowup || /سياسه الجامعه|سياسه.*(?:تدريب|امتحان|مشاركه)|university policy|sharing policy|allowed to share|can (i|we) (send|share)|ينفع.*(?:ابعت|اشارك|ارسل)|مسموح.*(?:ابعت|اشارك|ارسل)/.test(text)) {
    const rule = purposeFollowup ? policies.find(item => item.id === priorPolicyId) || policy || selected : policy;
    if (!rule) {
      const unknownRecipient = /(?:\bwith\b|\bto\b|مع |للراعي|لشركه|للشركه|الى |للجهه)/.test(text);
      return unknownRecipient ? { tool: 'policy_missing' } : { tool: 'clarify', need: 'recipient' };
    }
    const purpose = text.includes(normalize(rule.purpose)) ||
      (rule.id === 'training' && rule.purpose === 'Training placement' && /تنسيق التدريب|لغرض التدريب|for training placement/.test(text)) ||
      (rule.id === 'exams' && rule.purpose === 'Review examination results' && /مراجعه نتائج الامتحانات|for exam review/.test(text));
    if (/(?:marketing|advertising|تسويق|اعلان)/.test(text) && !purpose) return { tool: 'policy_missing' };
    return { tool: 'policy', policy: rule, purposeConfirmed: purpose || (referCurrent && selected?.id === rule.id) };
  }
  if (/الملف ده|المستند ده|الملف المفتوح|المستند المفتوح|كشف اكسل|summarize (this|the open) (file|document|workbook)|this (file|document|workbook)|open document/.test(text)) return { tool: 'document' };
  return { tool: 'general' };
}

module.exports = { normalize, routeQuestion };

