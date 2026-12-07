const { createHmac, randomBytes } = require('node:crypto');
function hashId(appId, value) {
  const key = process.env.PROTECTED_RECORDS_KEY;
  if (!/^[a-f0-9]{64}$/i.test(key || '')) throw Error('Configure PROTECTED_RECORDS_KEY with 32 random bytes encoded as hex');
  return createHmac('sha256', Buffer.from(key,'hex')).update(appId + ':' + value).digest('hex');
}
function importCsv(appId, csv) {
  if (typeof csv !== 'string' || csv.length > 50000) throw Error('Invalid CSV');
  const [header,...rows] = csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if (header !== 'customer_id' || !rows.length || rows.length > 2000 || rows.some(v => !/^\d{6}$/.test(v))) throw Error('Expected customer_id and six-digit IDs');
  return [...new Set(rows.map(value => hashId(appId,value)))];
}
function inspect(text, appId, records) {
  const hashes = new Set(records.hashes);
  const matches = [];
  let orders = 0;
  for (const match of text.matchAll(/(?<![\p{L}\p{N}_])[0-9٠-٩۰-۹]{6}(?![\p{L}\p{N}_])/gu)) {
    const digits = match[0].replace(/[٠-٩۰-۹]/g,c => c.charCodeAt(0) % 16);
    if (!hashes.has(hashId(appId,digits))) continue;
    const prefix = text.slice(0,match.index);
    if (records.exemptOrders && /(?:الطلب|طلب|\border)(?:\s+(?:رقم|number|id))?\s*[:#-]?\s*$/iu.test(prefix)) { orders++; continue; }
    const start = Array.from(prefix).length;
    matches.push({start,end:start+6,entity_type:'CUSTOMER_ID',category:'PII'});
  }
  return {matches,orders};
}
function apply(input, text, matches) {
  const chars = Array.from(text);
  const additions = matches.filter(m => !input.entities.some(e => e.start < m.end && e.end > m.start));
  if (matches.some(m => input.entities.some(e => e.start < m.end && e.end > m.start && !(e.start <= m.start && e.end >= m.end)))) throw Error('Overlapping protected field');
  const pairs = input.entities.map((entity,i) => ({entity,mapping:input.mappings[i]}));
  for (const entity of additions) pairs.push({entity,mapping:{entity_type:'CUSTOMER_ID',original_value:chars.slice(entity.start,entity.end).join(''),token_id:'<REDACTED_CUSTOMER_ID_' + randomBytes(16).toString('hex') + '>'}});
  if (!additions.length) return input;
  pairs.sort((a,b) => a.entity.start-b.entity.start);
  let cursor=0, redacted='';
  for (const {entity,mapping} of pairs) { redacted += chars.slice(cursor,entity.start).join('') + mapping.token_id; cursor=entity.end; }
  return {...input,entities:pairs.map(p=>p.entity),mappings:pairs.map(p=>p.mapping),has_sensitive_data:true,redacted_text:redacted+chars.slice(cursor).join('')};
}
module.exports={hashId,importCsv,inspect,apply};
