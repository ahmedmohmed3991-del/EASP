// A receipt intentionally excludes document content, replies, filenames and original values.
export function scanReceipt(result) {
  return {
    schema: 'document-inspection-receipt-v1', requestId: result.requestId,
    action: result.action, forwarded: result.forwarded === true,
    documentFormat: result.documentFormat, extractionMethod: result.extractionMethod,
    textCharacters: result.textCharacters,
    ...(result.documentFindings?.length || result.partialInspection ? {
      partialInspection: result.partialInspection === true,
      documentFindings: (result.documentFindings || []).map(({ type, location, count }) => ({ type, location, count }))
    } : {}),
    sensitiveFieldCount: result.inputEntityCount ?? result.inputEntities?.length ?? 0,
    entityTypes: [...new Set(result.entityTypes || (result.inputEntities || []).map(row => row.type))],
    outputProtection: result.outputProtection ? {
      inspected: result.outputProtection.inspected === true,
      action: result.outputProtection.action, entityCount: result.outputProtection.entityCount
    } : null
  };
}
