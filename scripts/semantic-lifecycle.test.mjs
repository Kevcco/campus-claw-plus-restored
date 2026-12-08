import {readPreDNSApplication} from './dns-preparation-history.mjs'
import {readBeforePublicAudit,readBeforePersonalModels,readBeforeTrialExperience,readBeforeProductCopy,readBeforeMaterialSelection,readBeforeLearningInsights,readBeforeKnowledgePointPractice,readBeforeClassroomUpdates} from './public-audit-history.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {test} from 'node:test'
import {reviewLifecycleCalls,validateLifecycleContract,validateBrowserSuccessPredecessor,reviewProcessRecoveryCalls,validateProcessRecoveryContract} from './semantic-default-browser.mjs'

test('Classroom updates preserve the previously pinned inputs and reject current or historical drift', () => {
  const {inputs} = JSON.parse(readFileSync('reports/changes/classroom-subjects-20261208/historical-current-bindings.json'))
  assert.equal(Object.keys(inputs).length, 9)
  for (const [path, entry] of Object.entries(inputs)) {
    assert.deepEqual(readBeforeClassroomUpdates(path), readFileSync(entry.snapshot))
    readBeforePublicAudit(path)
    for (const target of [path, entry.snapshot]) {
      const corrupt = file => file === target ? Buffer.from('changed bytes') : readFileSync(file)
      assert.throws(() => readBeforePublicAudit(path, corrupt), /Changed .* (candidate|snapshot)/)
    }
  }
})

test('Knowledge-point practice preserves its previous candidate and detects independent source or snapshot drift', () => {
  const manifest = JSON.parse(readFileSync('reports/changes/knowledge-point-practice-20261206/historical-current-bindings.json'))
  assert.equal(manifest.previous_commit, 'be8be4215948872fbbf034e9a763540bb8b8b761')
  assert.deepEqual(Object.keys(manifest.inputs).sort(), [
    'backend/internal/httpserver/learning_workspace.go',
    'backend/internal/mysqlstore/assignments.go',
    'frontend/src/assignments/Pages.tsx',
    'frontend/src/auth/client.ts',
    'frontend/src/learning/workspace.ts',
    'frontend/src/pages/App.tsx',
    'model-service/generation.py',
    'scripts/verify-assistant-local.mjs',
  ])
  for (const [path, row] of Object.entries(manifest.inputs)) {
    assert.deepEqual(readBeforeKnowledgePointPractice(path), readFileSync(row.snapshot))
    for (const target of [path, row.snapshot]) {
      const corrupt = file => file === target ? Buffer.concat([readFileSync(file),Buffer.from('drift')]) : readFileSync(file)
      assert.throws(() => readBeforeKnowledgePointPractice(path, corrupt), /Changed .* (candidate|snapshot)/)
    }
  }
})

test('Dependency maintenance preserves the old manifest and rejects version rollback and unrelated changes', () => {
  const path = 'package.json'
  const current = readFileSync(path, 'utf8')
  const previous = readBeforeLearningInsights(path).toString('utf8')
  assert.equal(JSON.parse(previous).overrides['@fission-ai/openspec']['cross-spawn'], '7.1.0')
  assert.equal(previous.replace('"cross-spawn": "7.1.0"', '"cross-spawn": "7.1.1"'), current)
  for (const altered of [previous, current.replace('"audit":', '"discarded-audit":')]) {
    assert.throws(() => readBeforePublicAudit(path, p => p === path ? Buffer.from(altered) : readFileSync(p)), /Changed classroom candidate/)
  }
})

test('Learning insights projection rejects changes to every live input and every prior snapshot',()=>{
  const bindings=JSON.parse(readFileSync('reports/changes/learning-insights-20261204/historical-current-bindings.json'))
  assert.equal(bindings.previous_commit,'229f026e3fd1cbeb56bac69bcbf7ba149bc144e4')
  assert.deepEqual(Object.keys(bindings.inputs).sort(),[
    'backend/internal/httpserver/learning_workspace.go',
    'backend/internal/mysqlstore/grade_review.go',
    'frontend/src/assignments/Pages.tsx',
    'frontend/src/components/WorkspaceOverview.tsx',
    'frontend/src/learning/Assistant.tsx',
    'frontend/src/learning/Feedback.tsx',
    'frontend/src/learning/workspace.ts',
    'frontend/src/pages/App.tsx',
    'scripts/verify-assistant-local.mjs',
  ])
  for(const [path,row] of Object.entries(bindings.inputs)){
    assert.deepEqual(readBeforeLearningInsights(path),readFileSync(row.snapshot))
    for(const target of [path,row.snapshot]){
      const altered=p=>p===target?Buffer.concat([readFileSync(p),Buffer.from('\nchanged')]):readFileSync(p)
      assert.throws(()=>readBeforeLearningInsights(path,altered),/Changed .* (candidate|snapshot)/)
    }
  }
})

test('Material selection preserves each prior input while rejecting changed live and archived bytes',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/assistant-material-selection-review-20261204/historical-current-bindings.json')).inputs
 assert.deepEqual(Object.keys(rows).sort(),[
  'backend/internal/httpserver/learning_workspace.go','frontend/src/learning/AnswerEvidence.tsx',
  'frontend/src/learning/Assistant.tsx','frontend/src/learning/workspace.ts',
  'frontend/src/materials/CatalogPage.tsx','frontend/src/materials/catalog.ts','frontend/src/pages/App.tsx',
  'package.json','scripts/verify-assistant-local.mjs',
 ])
 for(const [path,row] of Object.entries(rows)){
  assert.deepEqual(readBeforeMaterialSelection(path),readFileSync(row.snapshot))
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('\nchanged material input')]):readFileSync(p)),/Changed .* candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===row.snapshot?Buffer.from('changed previous bytes'):readFileSync(p)),/Changed pre-classroom snapshot/)
  readBeforePublicAudit(path)
 }
 const command=JSON.parse(readFileSync('package.json')).scripts['check:frontend-auth']
 assert.ok(command.split(/\s+/).includes('frontend/tests/personal-materials.test.mjs'),'Private-note regressions must execute in the complete gate')
})

test('Product copy projection keeps verified trial originals and rejects live or archived drift',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/product-copy-20261203/historical-current-bindings.json')).inputs
 const previous=JSON.parse(readFileSync('reports/changes/trial-experience-20261203/historical-current-bindings.json')).inputs
 assert.equal(Object.keys(rows).length,3)
 for(const [path,row] of Object.entries(rows)){
  assert.equal(row.previous_candidate_sha256,previous[path].current_sha256)
  assert.deepEqual(readBeforeProductCopy(path),readFileSync(row.snapshot))
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('drift')]):readFileSync(p)),/Changed .* candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===row.snapshot?Buffer.from('bad snapshot'):readFileSync(p)),/Changed pre-.* snapshot/)
  readBeforePublicAudit(path)
 }
})

test('CJ/LR continuation adds only the optional classroom route to the pinned runtime snapshot',()=>{
 const path='backend/internal/runtimeapp/app.go',before=readFileSync('reports/changes/classroom-journeys-20261130/before/runtimeapp.go.txt','utf8')
 const current=readBeforePersonalModels(path).toString('utf8'),line='\t\thandler = httpserver.ClassroomJourneysHandler(logger, auth, assistant.Store{DB: repo.DB}, handler)\n'
 assert.equal(current.split(line).length,2);assert.equal(current.replace(line,''),before)
 readBeforePublicAudit(path)
 assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.from(current+'\n// drift'):readFileSync(p)),/Changed .* candidate/)
})

test('P1 exact source continuation retains historical snapshots and rejects every live drift',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/p1-agent-grading-20261129/historical-current-bindings.json')).inputs
 assert.ok(Object.keys(rows).length>0)
 for(const path of Object.keys(rows)){
  readBeforePublicAudit(path)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('\n// drift')]):readFileSync(p)),/Changed .* candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?readFileSync(p):Buffer.from('corrupted historical snapshot')),/Changed pre-.* snapshot/)
 }
})

test('SP/GW P0 bindings retain exact historical sources and reject each live drift',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/p0-workspace-20261128/historical-current-bindings.json')).inputs
 assert.ok(Object.keys(rows).length>=4)
 for(const path of Object.keys(rows)){
  readBeforePublicAudit(path)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('\n// drift')]):readFileSync(p)),/Changed .* candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?readFileSync(p):Buffer.from('corrupted historical snapshot')),/Changed pre-.* snapshot/)
 }
})

test('VI-04 upload transcription preserves historical bytes and rejects each current drift',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/upload-transcription-20261128/historical-current-bindings.json')).inputs
 assert.equal(Object.keys(rows).length,10)
 for(const path of Object.keys(rows)){
  readBeforePublicAudit(path)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('\n// drift')]):readFileSync(p)),/Changed .* candidate/)
 }
})

test('VI-04 historical visual bindings reject changed live bytes while keeping old snapshots',()=>{
  const bindings=JSON.parse(readFileSync('reports/changes/visual-grading-20261127/historical-current-bindings.json')).inputs
  assert.equal(Object.keys(bindings).length,5)
  for(const path of Object.keys(bindings)) {
    readBeforePublicAudit(path)
    assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('\n// drift')]):readFileSync(p)),/Changed .* candidate/)
  }
})

test('VI-01 phone repair extends one exact historical source binding without changing old snapshots',()=>{
  const rows=JSON.parse(readFileSync('reports/changes/visual-phone-repair-20261128/historical-current-bindings.json')).inputs
  assert.deepEqual(Object.keys(rows),['frontend/src/assignments/Pages.tsx'])
  const path=Object.keys(rows)[0]
  const old=JSON.parse(readFileSync('reports/changes/visual-grading-20261127/historical-current-bindings.json')).inputs[path]
  assert.equal(rows[path].previous_candidate_sha256,old.current_sha256)
  readBeforePublicAudit(path)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.from('different live bytes'):readFileSync(p)),/Changed classroom candidate/)
 const classroomSnapshot='reports/changes/10/B/before-classroom/assignment-pages.tsx.txt'
 assert.throws(()=>readBeforePublicAudit(path,p=>p===classroomSnapshot?Buffer.from('different snapshot'):readFileSync(p)),/Changed pre-classroom snapshot/)
})

test('DI-SC-24 lifecycle binds real application bytes, natural60s lease and all unchanged time/budget caps',()=>{
  const contract=JSON.parse(readFileSync('docs/contracts/semantic-v1/runtime-lifecycle-v1.json'))
  assert.throws(()=>validateLifecycleContract(contract),/Application drift/)
  validateLifecycleContract(contract,readPreDNSApplication)
  for(const mutate of [c=>c.maximum_provider_attempts++,c=>c.budgets_ms.lease=20000,c=>c.budgets_ms.lease_observation_minimum=20000,c=>c.budgets_ms.query_model=11000,c=>c.performance_p95_ms=11000,c=>c.root_gate_ms[0]++,c=>c.app_sources[0].sha256='0'.repeat(64)]){
    const bad=structuredClone(contract);mutate(bad);assert.throws(()=>validateLifecycleContract(bad,readPreDNSApplication))
  }
})
test('DI-SC-24 lifecycle cannot claim sent bytes from a reservation, or release old/new unknown holds',()=>{
  const settled=(purpose,budget_units)=>({purpose,status:200,attempt_state:'settled',budget_units,prompt_tokens:33})
  const calls=[settled('document',4),{purpose:'query',status:503,attempt_state:'unknown',budget_units:null,model_timings:{stage:'headers',send_ms:7}},settled('document',4),settled('document',4),settled('query',6)]
  const before={charged:2872,held:77824},after={charged:2890,held:81920}
  reviewLifecycleCalls(calls,before,after)
  for(const mutate of [r=>r[1].model_timings.stage='send',r=>r[1].model_timings.stage='connect_tls',r=>r[1].attempt_state='canceled',r=>r[1].model_timings.send_ms=NaN,r=>r.pop(),r=>r[3].attempt_state='unknown']){
    const bad=structuredClone(calls);mutate(bad);assert.throws(()=>reviewLifecycleCalls(bad,before,after))
  }
  assert.throws(()=>reviewLifecycleCalls(calls,before,{...after,held:77824}))
  const uncertain=structuredClone(calls);Object.assign(uncertain[2],{status:504,attempt_state:'unknown',budget_units:null})
  reviewLifecycleCalls(uncertain,before,{charged:2886,held:86016})
})
test('DI-SC-24 natural lease observer is readonly on actual synthetic SQLite; no private wallet access',()=>{
  const r=spawnSync('python',['-B','scripts/semantic_browser_lifecycle_test.py'],{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,PYTHONUTF8:'1'}})
  assert.equal(r.status,0,r.stdout+r.stderr);assert.match(r.stderr,/Ran 3 tests/)
})

test('DI-SC-24 process-only continuation preserves the sent-stop failure and all original timing guards',()=>{
  const c=JSON.parse(readFileSync('docs/contracts/semantic-v1/runtime-process-recovery-v1.json'));assert.throws(()=>validateProcessRecoveryContract(c),/Application drift/);validateProcessRecoveryContract(c,readPreDNSApplication)
  for(const mutate of [c=>c.maximum_provider_attempts=5,c=>c.budgets_ms.baseline_ready_to_rebuild_maximum=20000,c=>c.budgets_ms.lease=20000,c=>c.prior_active_stop.sha256='0'.repeat(64)]){const bad=structuredClone(c);mutate(bad);assert.throws(()=>validateProcessRecoveryContract(bad,readPreDNSApplication))}
})
test('DI-SC-24 OS recovery needs actual send before kill; canceled preparation and released unknown are rejected',()=>{
  const settled=(purpose,budget_units)=>({purpose,status:200,attempt_state:'settled',budget_units,prompt_tokens:33})
  const calls=[settled('document',4),{...settled('document',4),model_timings:{stage:'complete',send_ms:7}},settled('document',4),settled('query',6)]
  const before={charged:2876,held:81920},after={charged:2894,held:81920};reviewProcessRecoveryCalls(calls,before,after)
  for(const mutate of [c=>c[1].attempt_state='canceled',c=>c[1].model_timings.stage='connect_tls',c=>c[1].model_timings.send_ms=101,c=>c[1].model_timings.send_ms=NaN,c=>c.pop()]){const bad=structuredClone(calls);mutate(bad);assert.throws(()=>reviewProcessRecoveryCalls(bad,before,after))}
  const unknown=structuredClone(calls);Object.assign(unknown[1],{status:503,attempt_state:'unknown',budget_units:null});unknown[1].model_timings.stage='headers';reviewProcessRecoveryCalls(unknown,before,{charged:2890,held:86016});assert.throws(()=>reviewProcessRecoveryCalls(unknown,before,{charged:2890,held:81920}))
})

test('CJ-SC-06 UI A continuation retains historical snapshots and rejects live page drift',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/ui-a-20261201/historical-current-bindings.json')).inputs
 assert.ok(Object.keys(rows).length>0)
 for(const path of Object.keys(rows)){
  readBeforePublicAudit(path)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('\n// changed page')]):readFileSync(p)),/Changed .* candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?readFileSync(p):Buffer.from('corrupted historical snapshot')),/Changed pre-.* snapshot/)
 }
})

test('CJ-SC-07 role copy continuation rejects each changed live file and preserves prior snapshots',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/rag-quality-20261201/historical-current-bindings.json')).inputs
 assert.equal(Object.keys(rows).length,8)
 for(const path of Object.keys(rows)){
  readBeforePublicAudit(path)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('\n// changed role copy')]):readFileSync(p)),/Changed .* candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?readFileSync(p):Buffer.from('corrupted historical snapshot')),/Changed pre-.* snapshot/)
 }
})

test('Personal model continuation pins all prior inputs and rejects live or snapshot drift',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/personal-models-20261201/historical-current-bindings.json')).inputs
 assert.equal(Object.keys(rows).length,15)
 for(const [path,entry] of Object.entries(rows)){
  assert.deepEqual(readBeforePersonalModels(path),readFileSync(entry.snapshot))
  readBeforePublicAudit(path)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from(' drift')]):readFileSync(p)),/Changed .* candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===entry.snapshot?Buffer.from('drift'):readFileSync(p)),/Changed pre-.* snapshot/)
 }
})


test('TE historical projection preserves exact previous bytes and rejects all live/snapshot drift',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/trial-experience-20261203/historical-current-bindings.json')).inputs
 assert.equal(Object.keys(rows).length,6)
 for(const [path,row]of Object.entries(rows)){
  assert.deepEqual(readBeforeTrialExperience(path),readFileSync(row.snapshot))
  assert.throws(()=>readBeforeTrialExperience(path,p=>p===path?Buffer.concat([readFileSync(p),Buffer.from('drift')]):readFileSync(p)),/Changed .* candidate/)
  assert.throws(()=>readBeforeTrialExperience(path,p=>p===row.snapshot?Buffer.from('bad snapshot'):readFileSync(p)),/Changed pre-.* snapshot/)
  readBeforePublicAudit(path)
 }
})
