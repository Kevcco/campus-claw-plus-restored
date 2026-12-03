import assert from 'node:assert/strict'
import test from 'node:test'
import { documentMigrationTests as names, documentRecoverySteps as labels, validateDocumentMigrationEvidence as validate,ocrRecoverySteps,validateOCRMigrationEvidence } from './document-migration-evidence.mjs'

// Validator fixtures only; real MySQL/process/dump evidence is emitted by the
// unchanged original runtime entry point plus the new DI phases.
const valid = () => {
  const passed = name => `--- PASS: ${name} (0.01s)`
  const primary = { label: 'real MySQL identity scenarios', exit_code: 0, output: names.map(passed).join('\n') + '\n' + [1,2,3,4,5].map(n => '    ' + passed(names[1] + '/' + n)).join('\n') }
  const steps = labels.map(label => ({ label, exit_code: 0, output: passed('TestDIBackupRestoreAndActualFiveSixMatrix') }))
  steps[1].output = ['pre06-server','pre06-admin','pre08-server','pre08-admin','server','identity-admin'].map((n,i) => (i + 1).toString().repeat(64) + '  /fixtures/' + n).join('\n')
  Object.assign(steps[3], { accepted5_commit: 'c1ac4213580df1fcc03520b8dddcfbece2a3344d', dump_bytes: 16384, dump_sha256: 'a'.repeat(64), backup_utc: '2026-11-14T00:00:00Z' })
  Object.assign(steps[7], { restore_started_utc: '2026-11-14T00:00:01Z', finished_utc: '2026-11-14T00:00:06Z', observed_rto_upper_bound_ms: 5000,
    source: 'idf_test_63', restore: 'idf_test_64', output: 'no promise to restore post-backup6 writes' })
  return { results: [primary,...steps,{label:'DI-SC-15 retained6 source identity',exit_code:0,commit:'d005b5e89d526842e035394e7bc526d07c1b6a52',archive_sha256:'f'.repeat(64)}] }
}
test('DI-SC-15 exact real migration groups and every stopped5/interrupted6/restored5 phase required', () => {
  assert.equal(validate(valid()).target, 6)
  for (const label of labels) for (const state of ['missing','failed','duplicate']) {
    const r = valid(), s = r.results.find(x => x.label === label)
    if (state === 'missing') r.results.splice(r.results.indexOf(s),1)
    else if (state === 'failed') s.exit_code = 1
    else r.results.push(structuredClone(s))
    assert.throws(() => validate(r), label + ' ' + state)
  }
})
test('DI-SC-15 missing/nested/duplicate PASS, skips and omitted DDL interruption block verification', () => {
  for (const name of names) for (const mutate of [s => s.replace(`--- PASS: ${name} (0.01s)`, ''), s => s.replace(`--- PASS: ${name}`, `    --- PASS: ${name}`), s => s + `\n--- PASS: ${name} (0.02s)`]) {
    const r = valid();r.results[0].output = mutate(r.results[0].output);assert.throws(() => validate(r))
  }
  for (const change of [s => s + '\n    --- SKIP: TestDI/subcase (0.01s)', s => s.replace('    --- PASS: '+names[1]+'/3 (0.01s)', '')]) {
    const r = valid();r.results[0].output = change(r.results[0].output);assert.throws(() => validate(r))
  }
})
test('DI-SC-15 binary/dump identity, real RTO and separate database data boundary cannot be omitted', () => {
  for (const mutate of [
    r => r.results[2].output = 'compiled',
    r => r.results[4].accepted5_commit = '0'.repeat(40),
    r => r.results[4].dump_bytes = 0,
    r => r.results[8].restore = r.results[8].source,
    r => r.results[8].observed_rto_upper_bound_ms = 1,
    r => r.results[8].observed_rto_upper_bound_ms = 3600001,
    r => r.results[8].output = 'rollback complete',
    r => r.results[7].output = 'all passed',
    r => { [r.results[4],r.results[5]] = [r.results[5],r.results[4]] },
  ]) { const r = valid(); mutate(r); assert.throws(() => validate(r)) }
})

test('DI-SC-19 default8 requires ordered real6 backup/dirty8/isolated6/binary8 and measured recovery',()=>{
 const fixture=()=>{
  const r=valid(),steps=ocrRecoverySteps.map(label=>({label,exit_code:0,output:'--- PASS: TestDIOCRBackupRestoreAndActualSixEightMatrix (0.01s)'}))
  Object.assign(steps[1],{retained6_commit:'d005b5e89d526842e035394e7bc526d07c1b6a52',dump_bytes:16384,dump_sha256:'a'.repeat(64),backup_utc:'2026-11-19T00:00:00Z'})
  Object.assign(steps[5],{source:'idf_test_80',restore:'idf_test_81',restore_started_utc:'2026-11-19T00:00:01Z',finished_utc:'2026-11-19T00:00:06Z',observed_rto_upper_bound_ms:5000,output:'no promise to restore post-backup8 writes'})
  r.results.push(...steps);return r
 }
 assert.equal(validateOCRMigrationEvidence(fixture()).restored_target,6)
 for(const label of ocrRecoverySteps)for(const kind of ['missing','failed','duplicate']){
  const r=fixture(),s=r.results.find(s=>s.label===label)
  if(kind==='missing')r.results.splice(r.results.indexOf(s),1)
  if(kind==='failed')s.exit_code=1
  if(kind==='duplicate')r.results.push({...s})
  assert.throws(()=>validateOCRMigrationEvidence(r))
 }
 for(const mutate of [r=>r.results.find(s=>s.label===ocrRecoverySteps[1]).dump_bytes=0,r=>r.results.find(s=>s.label===ocrRecoverySteps[4]).output='',r=>r.results.find(s=>s.label===ocrRecoverySteps[5]).restore='idf_test_80',r=>r.results.find(s=>s.label===ocrRecoverySteps[5]).observed_rto_upper_bound_ms=1]){
  const r=fixture();mutate(r);assert.throws(()=>validateOCRMigrationEvidence(r))
 }
})
