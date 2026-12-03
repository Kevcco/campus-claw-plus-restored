import assert from 'node:assert/strict'

const roles = ['admin','backend','document-ocr','document-parser','frontend','mcp','model-gateway','mysql']
const scenarioIds = ['FS-SC-01','FS-SC-02','FS-SC-03','FS-SC-04','FS-SC-05','FS-SC-06','FS-SC-07','FS-SC-08']

export function requireClassroomScenarios(rows, candidate) {
  assert.equal(rows.length, scenarioIds.length, 'Incomplete security scenarios')
  assert.deepEqual(rows.map(row=>row.id).sort(), scenarioIds, 'Missing or duplicate security scenario')
  for (const row of rows) {
    assert.equal(row.exit_code,0,'Security scenario failed: '+row.id)
    assert.equal(row.candidate,candidate,'Security candidate mismatch: '+row.id)
  }
}

export function classroomSecurityReceipt(result, runId) {
  assert.equal(result.exit_code,0)
  const {source,target,audited_classroom: classroom}=result
  for (const id of [source,target]) assert.match(id,/^campus-wiring-[a-f0-9]{12}$/)
  assert.notEqual(source,target)
  assert.match(runId,/^[a-f0-9]{12}$/)
  const restored=classroom.security_restore
  const images={...classroom.running_images,admin:classroom.offline_admin_image}
  assert.deepEqual(Object.keys(images).sort(),roles)
  assert.deepEqual(restored.candidate_image_ids,images)
  for (const hash of Object.values(images)) assert.match(hash,/^sha256:[a-f0-9]{64}$/)
  const audit=restored.audit
  assert.equal(restored.class_switch_old_tokens_refused,2)
  assert.equal(restored.inactive_sessions_still_denied,2)
  assert.equal(restored.same_class_private_denials,5)
  assert.equal(restored.anonymous_material_denied,true)
  assert.equal(restored.source_material_and_provenance_preserved,true)
  assert.equal(classroom.trusted_firefox_student_login_correction_and_tool,true)
  assert.deepEqual(classroom.generation.provider_fixture_sends,['error-explanation','grading','guided-solving','materials_question'])
  assert.equal(restored.provider_calls_on_denial,0)
  assert.equal(restored.tool_denials_correlated,2)
  assert.equal(classroom.generation.public_repeat_status,429)
  assert.equal(classroom.publication_blocked_recovered_and_retried,true)
  assert.equal(classroom.sensitive_text_in_logs,false)
  assert.equal(audit.primary_rows_after_redelivery,1)
  assert.equal(audit.pending_event_preserved,true)
  assert.equal(restored.source_business_unchanged,true)
  assert.equal(restored.https_roles_preserved,4)
  assert.equal(restored.old_access_tokens_accepted,true)
  assert.match(restored.backup_digest,/^[a-f0-9]{64}$/)
  assert.ok(restored.rto_seconds>0 && restored.rto_seconds<3600)
  assert.equal(classroom.generation.ledger.settled_chat,4)
  assert.equal(classroom.generation.ledger.real_provider_calls,0)
  const scenarios=scenarioIds.map(id=>({id,exit_code:0,candidate:runId}))
  requireClassroomScenarios(scenarios,runId)
  return {candidate:runId,source,target,images,scenarios,generation:'isolated-provider-fixture'}
}
