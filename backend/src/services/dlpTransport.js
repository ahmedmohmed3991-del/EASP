// Only fixed classifications cross the transport boundary; never Axios payloads.
const failures = Object.freeze({
  INVALID_INPUT: 'Inspection rejected the input. No unchecked content was released.',
  BUSY: 'Inspection is busy. Retry shortly. No unchecked content was released.',
  TIMEOUT: 'Inspection timed out. No unchecked content was released.',
  UNAVAILABLE: 'Inspection service is unavailable. No unchecked content was released.',
  INVALID_RESPONSE: 'Inspection returned an invalid result. No unchecked content was released.'
});
function classify(error) {
  if (['ECONNABORTED', 'ETIMEDOUT'].includes(error?.code)) return 'TIMEOUT';
  if ([400, 413, 415, 422].includes(error?.response?.status)) return 'INVALID_INPUT';
  if (error?.response?.status === 429) return 'BUSY';
  return 'UNAVAILABLE';
}
async function scan(client, valid, text, userId, { timeout = 45000 } = {}) {
  try {
    const response = await client.post('/dlp/scan', { text, user_id: userId }, { timeout });
    if (response.data?.status !== 'success' || !valid(response.data.data))
      return { success: false, failure: 'INVALID_RESPONSE' };
    return { success: true, data: response.data.data };
  } catch (error) { return { success: false, failure: classify(error) }; }
}
module.exports = { scan, failures };
