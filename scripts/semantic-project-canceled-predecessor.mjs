import assert from 'node:assert/strict'

// A canceled reservation is terminal and only reachable before begin_send in
// the frozen ledger. Never generalize this to sent/unknown/settled attempts.
export function validateCanceledProjectPredecessor(report, marker) {
  assert.equal(report.exit_code, 1)
  assert.match(report.run_id, /^campus-semantic-project-[a-f0-9]{12}$/)
  assert.equal(report.source_unchanged, true)
  assert.equal(report.private_configuration_unchanged, true)
  assert.deepEqual(report.budget_after, report.budget_before)
  assert.equal(report.budget_before.currency, 'CNY')
  assert.equal(report.budget_before.limit_units, 20000000)
  assert.equal(report.budget_before.breached, false)
  assert.equal(report.actual_model_requests.length, 1)
  const r = report.actual_model_requests[0]
  assert.equal(r.operation, 'embeddings'); assert.equal(r.purpose, 'document')
  assert.equal(r.status, 503); assert.equal(r.reason, 'model_unavailable')
  assert.equal(r.attempt_state, 'canceled')
  assert.equal(r.prompt_tokens, null); assert.equal(r.budget_units, null)
  assert.deepEqual(report.cleanup.map(c => c.resource).sort(),
    ['-client','-gateway','-mysql','-data','-model','-egress',':mysql'].map(s => report.run_id+s).sort())
  for (const item of report.cleanup) assert.equal(item.exit_code, 0)
  assert.equal(marker.version, 2); assert.equal(marker.run_id, report.run_id)
  assert.equal(marker.plan_sha256, report.plan_sha256)
  assert.equal(marker.maximum_provider_attempts, 3)
  assert.deepEqual(marker.budget_before, report.budget_before)
  return report.budget_after
}
