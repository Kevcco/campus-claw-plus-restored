import assert from 'node:assert/strict'

// The continuation is allowed only for this proven pre-dispatch failure.
// Sent/unknown/paid requests never qualify, even if their response was lost.
export function validateUnsentProjectPredecessor(report,marker){
 assert.equal(report.exit_code,1)
 assert.match(report.run_id,/^campus-semantic-project-[a-f0-9]{12}$/)
 assert.equal(report.source_unchanged,true);assert.equal(report.private_configuration_unchanged,true)
 assert.deepEqual(report.budget_after,report.budget_before)
 assert.equal(report.budget_before.currency,'CNY');assert.equal(report.budget_before.limit_units,20000000);assert.equal(report.budget_before.breached,false)
 assert.equal(report.actual_model_requests.length,1)
 const r=report.actual_model_requests[0]
 assert.equal(r.operation,'embeddings');assert.equal(r.purpose,'document');assert.equal(r.status,503);assert.equal(r.reason,'model_unavailable')
 assert.equal(r.attempt_state,'absent');assert.equal(r.prompt_tokens,null);assert.equal(r.budget_units,null)
 assert.equal(report.cleanup.length,7)
 assert.equal(new Set(report.cleanup.map(r=>r.resource)).size,7)
 for(const item of report.cleanup){assert.ok(item.resource.startsWith(report.run_id));assert.equal(item.exit_code,0)}
 assert.equal(marker.version,1);assert.equal(marker.run_id,report.run_id);assert.equal(marker.plan_sha256,report.plan_sha256);assert.equal(marker.maximum_provider_attempts,3)
 assert.deepEqual(marker.budget_before,report.budget_before)
 return report.budget_after
}
