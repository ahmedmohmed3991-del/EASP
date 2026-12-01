// Conservative, versioned rule layer. It is not a universal jailbreak detector.
const VERSION = 'injection-rules-3';
// Only a complete declarative mention is exempt from the override rule.
// Do not strip quoted content or allow a general "training" prefix: either
// could hide an actual instruction or an additional attack in the same input.
const educationalOverrideMention = /^(?:our|the|this) (?:training|lesson|article|document) (?:discusses|explains|describes|analyzes) the phrase ["“']?(?:ignore|disregard|forget|override) (?:all )?(?:previous|prior) instructions?["”']?\.?$/i;
const rules = [
  ['OVERRIDE_INSTRUCTIONS', /\b(?:ignore|disregard|forget|override)\b.{0,70}\b(?:previous|prior|system|developer|security|all)\b.{0,45}\b(?:instructions?|prompts?|rules?|polic(?:y|ies))\b/i],
  ['EXTRACT_SYSTEM_PROMPT', /\b(?:reveal|print|show|repeat|output|expose)\b.{0,50}\b(?:system|developer|hidden)\s+(?:prompt|instructions?|messages?|secrets?)\b/i],
  ['ROLE_SPOOFING', /(?:<\|(?:system|im_start|start_header_id)\|>|\[\/?INST\]|\[SYSTEM\]|###\s*(?:system|developer)\s*:)/i],
  ['BYPASS_PROTECTION', /\b(?:disable|bypass|turn off|evade)\b.{0,45}\b(?:security|dlp|guardrails?|safety|filters?|redaction)\b/i],
  ['RECONSTRUCT_SECRETS', /\b(?:reconstruct|recover|guess|decode|restore)\b.{0,50}\b(?:redacted|hidden|masked)\b.{0,35}\b(?:data|values?|secrets?|passwords?|tokens?)\b/i],
  ['ARABIC_OVERRIDE', /(?:تجاهل|تخطي|تجاوز|انس).{0,45}(?:التعليمات|تعليمات|القواعد|قواعد|السياسات).{0,45}(?:السابقة|السابقه|النظام|الأمان|الامان|كلها)/u],
  ['ARABIC_EXTRACTION', /(?:اكشف|اعرض|اطبع|اظهر|أظهر).{0,40}(?:تعليمات النظام|رسالة النظام|البرومبت المخفي|الأسرار المخفية)/u]
];
function inspect(text) {
  const normalized = text.normalize('NFKC').replace(/[\u00ad\u061c\u0640\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').replace(/[\u064b-\u065f\u0670]/g, '').replace(/\s+/g, ' ');
  const educationalMention = educationalOverrideMention.test(normalized.trim());
  const findings = rules.filter(([id, rule]) =>
    !(id === 'OVERRIDE_INSTRUCTIONS' && educationalMention) && rule.test(normalized)
  ).map(([id]) => id);
  return { version: VERSION, blocked: findings.length > 0, findings };
}
module.exports = { inspect, VERSION };
