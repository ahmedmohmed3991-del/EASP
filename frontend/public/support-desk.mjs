export function draftPrompt(ticket) {
  return 'اكتب مسودة رد خدمة عملاء على الرسالة التالية:\n' + ticket;
}

export async function draftReply(ticket, token, origin, deskPassword) {
  const response = await fetch(new URL('/draft', origin), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Desk-Login': deskPassword },
    body: JSON.stringify({ message: draftPrompt(ticket), answerStyle: 'brief' })
  });
  const body = await response.json();
  if (!response.ok) {
    if (response.status === 401) throw new Error('سجّل الدخول إلى Nuvora ثم أعد المحاولة.');
    throw new Error('تعذّر إكمال الطلب عبر البوابة.');
  }
  return body.data;
}

if (typeof document !== 'undefined') {
  document.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const button = event.target.querySelector('button');
    const output = document.querySelector('#result');
    button.disabled = true;
    output.textContent = 'جارٍ تجهيز المسودة…';
    try {
      const data = await draftReply(document.querySelector('#ticket').value, document.querySelector('#session').value, location.origin, document.querySelector('#password').value);
      output.textContent = data.action === 'BLOCK' ? 'منعت سياسة الحماية الطلب أو الرد.' : data.reply;
    } catch (error) {
      output.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}
