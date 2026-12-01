// Review metadata only: never export account/request IDs, policy names or source text.
export function feedbackWorklist(rows) {
  return {
    schema: 'nuvora-feedback-worklist-v1',
    createdAt: new Date().toISOString(),
    scope: 'Reviewed metadata only. Write new fictional cases and review their labels before evaluation. Not training data.',
    cases: rows.filter(row => row.status === 'REVIEWED' && ['FALSE_ALARM', 'MISSED_DATA'].includes(row.reason)).map((row, index) => ({
      id: `review-${index + 1}`, reason: row.reason,
      entityTypes: [...new Set((row.entityTypes || []).filter(type => typeof type === 'string' && /^[A-Z_0-9]{1,60}$/.test(type)))],
      nextStep: 'Author a fictional example and a benign counterexample; validate labels before use.'
    }))
  };
}
