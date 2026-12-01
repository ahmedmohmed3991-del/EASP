// Metadata only. This describes checks, never detector accuracy or caller identity.
function create(result, options) {
  return {
    schema: 'nuvora-protection-evidence-v1',
    pipelineRevision: 'dlp-expert-upgrades-2026-10-20',
    checkedAt: new Date().toISOString(),
    source: ['CHAT', 'DOCUMENT', 'BROWSER_EXTENSION', 'ENDPOINT_AGENT'].includes(options.source) ? options.source : 'CHAT',
    preview: options.preview === true,
    inputDlpInspected: result.injection?.blocked !== true,
    outputDlpInspected: result.outputProtection?.inspected === true,
    // The generation model is not the DLP detector or a voice classifier.
    generationModel: typeof result.model === 'string' ? result.model : null,
    accuracyClaim: 'not-established-by-this-inspection'
  };
}
module.exports = { create };
