import { verifySignedExport } from './verify-export-core.mjs';

const english = {
  checking: 'Checking the signature and file…',
  match: 'The university signature is valid and the file matches the signed export.',
  different: 'The university signature is valid. This file differs from the signed export.',
  invalid: 'The receipt signature is invalid for the supplied public key.',
  failed: 'Verification could not be completed. Check the files and use a current browser over HTTPS or localhost.'
};
const arabic = {
  title: 'التحقّق من إيصال تصدير موقّع',
  description: 'استخدم المفتاح العام الذي استلمته من قناة موثوقة للجامعة. يجري التحقّق داخل المتصفح.',
  file: 'ملف Excel أو PDF المُصدَّر', receipt: 'الإيصال الموقّع (JSON)', key: 'مفتاح الجامعة العام الموثوق (PEM)',
  verify: 'تحقّق من التوقيع والملف', reference: 'مرجع التصدير', fingerprint: 'بصمة الملف الموقّعة (SHA-256)',
  keyFingerprint: 'بصمة المفتاح العام (SHA-256)', checking: 'جارٍ التحقّق من التوقيع والملف…',
  match: 'توقيع الجامعة صالح والملف مطابق للنسخة الموقّعة.',
  different: 'توقيع الجامعة صالح. هذا الملف يختلف عن النسخة الموقّعة.',
  invalid: 'توقيع الإيصال غير صالح للمفتاح العام المُقدَّم.',
  failed: 'تعذّر التحقّق. راجع الملفات واستخدم متصفحًا حديثًا عبر HTTPS أو localhost.'
};
const localized = new URLSearchParams(location.search).get('lang') === 'ar';
const words = localized ? arabic : english;
if (localized) {
  document.documentElement.lang = 'ar';
  document.documentElement.dir = 'rtl';
  document.title = 'Nuvora · ' + arabic.title;
  for (const element of document.querySelectorAll('[data-label]')) element.textContent = arabic[element.dataset.label];
}
const form = document.querySelector('form');
const status = document.querySelector('#status');
const details = document.querySelector('#details');
form.addEventListener('submit', async event => {
  event.preventDefault();
  const { document: file, receipt, key } = form.elements;
  const inputs = [file.files[0], receipt.files[0], key.files[0]];
  const button = form.querySelector('button');
  button.disabled = true;
  for (const element of form.querySelectorAll('input')) element.disabled = true;
  details.hidden = true;
  status.textContent = words.checking;
  try {
    const result = await verifySignedExport(...inputs);
    status.textContent = words[result.status];
    if (result.status === 'match' || result.status === 'different') {
      for (const id of ['reference', 'fingerprint', 'keyFingerprint']) document.getElementById(id).textContent = result[id];
      details.hidden = false;
    }
  } catch { status.textContent = words.failed; }
  finally {
    button.disabled = false;
    for (const element of form.querySelectorAll('input')) element.disabled = false;
  }
});
form.addEventListener('change', () => { status.textContent = ''; details.hidden = true; });

