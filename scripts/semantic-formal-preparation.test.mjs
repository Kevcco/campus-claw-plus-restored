import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {readBeforePublicAudit,readPreviousFormalRunner} from './public-audit-history.mjs'
import {loadFormalPlan,validateFormalPlan,validatePreparedCounts} from './semantic-formal-preparation.mjs'

test('DI-SC-20..24 formal plan keeps frozen profile, all targets, true resource envelope and zero-provider preparation',()=>{
 assert.throws(()=>loadFormalPlan(readPreviousFormalRunner),/Frozen C3 input changed/)
 const c=loadFormalPlan(readBeforePublicAudit);assert.equal(c.app_sources.length,461)
 for(const mutate of [c=>c.preparation.provider_calls=1,c=>c.preparation.real_provider_config_loaded=true,c=>c.evaluation.primary_targets.recall_at_5_min=.5,c=>c.evaluation.p95_upper_ms=11000,c=>c.paid_source_job.automatic_query_retry=true,c=>c.resource_envelope.services.backend.cpuset='0-19',c=>c.resource_envelope.services.mysql.memory_swap_bytes*=2,c=>c.budgets_ms.original_runtime_child=600000,c=>c.app_sources[0].sha256='0'.repeat(64)]){const bad=structuredClone(c);mutate(bad);assert.throws(()=>validateFormalPlan(bad,readBeforePublicAudit))}
})
test('DO-SC-17 historical inputs reject changes to either the 5.4 source or its pre-audit bytes',()=>{
 for (const path of ['backend/cmd/server/main.go','backend/internal/migrations/structure.go','backend/internal/migrations/assignments.go']) {
 const damageCurrent=p=>p===path ? Buffer.from('changed candidate') : readFileSync(p)
 const damageSnapshot=p=>p!==path ? Buffer.from('changed snapshot') : readFileSync(p)
 assert.throws(()=>readBeforePublicAudit(path,damageCurrent),/Changed public audit candidate/)
 assert.throws(()=>readBeforePublicAudit(path,damageSnapshot),/Changed pre-audit snapshot/)
 }
})

test('RQ-02 response double preserves frozen bytes and rejects live or historical corruption',()=>{
 const path='scripts/test_semantic_formal.py',snapshot='reports/changes/rag-quality-20261201/before/test_semantic_formal.py.txt'
 assert.deepEqual(readPreviousFormalRunner(path),readFileSync(snapshot))
 assert.throws(()=>readPreviousFormalRunner(path,p=>p===path?Buffer.from('changed live test'):readFileSync(p)),/Changed formal response double/)
 assert.throws(()=>readPreviousFormalRunner(path,p=>p===snapshot?Buffer.from('changed frozen test'):readFileSync(p)),/Changed frozen formal response double/)
})
test('DO-SC-17 classroom source and its retained historical content are both required',()=>{
 const path='frontend/src/pages/App.tsx'
 const snapshot='reports/changes/10/B/before-classroom/app.tsx.txt'
 assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.from('changed candidate'):readFileSync(p)),/Changed classroom candidate/)
 assert.throws(()=>readBeforePublicAudit(path,p=>p===snapshot?Buffer.from('changed snapshot'):readFileSync(p)),/Changed pre-classroom snapshot/)
 assert.deepEqual(readBeforePublicAudit(path),readFileSync(snapshot))
})

test('Assignment follow-up retains exact live source and historical snapshot checks for all seven changed files',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/assignment-boundaries-20261126/historical-current-bindings.json')).inputs
 assert.equal(Object.keys(rows).length,7)
 for(const path of Object.keys(rows)){
  const snapshots=[]
  const original=readBeforePublicAudit(path,p=>{if(p!==path)snapshots.push(p);return readFileSync(p)})
  assert.ok(original.length>0)
  assert.ok(snapshots.length>0)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.from('changed live source'):readFileSync(p)),/Changed (public audit|classroom) candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===snapshots.at(-1)?Buffer.from('changed historical source'):readFileSync(p)),/Changed pre-(audit|classroom) snapshot/)
 }
})

test('Assignment snapshots retain the ten original formal source digests and reject live/snapshot corruption',()=>{
 const rows=JSON.parse(readFileSync('reports/changes/assignment-boundaries-20261126/historical-snapshots.json'))
 const original=JSON.parse(readFileSync('docs/contracts/semantic-v1/formal-runtime-v9.json')).app_sources
 assert.equal(Object.keys(rows).length,10)
 for(const [path,row] of Object.entries(rows)){
  assert.equal(row.before_sha256,original.find(x=>x.path===path).sha256)
  assert.deepEqual(readBeforePublicAudit(path),readFileSync(row.snapshot))
  assert.throws(()=>readBeforePublicAudit(path,p=>p===path?Buffer.from('changed candidate'):readFileSync(p)),/Changed assignment candidate/)
  assert.throws(()=>readBeforePublicAudit(path,p=>p===row.snapshot?Buffer.from('changed snapshot'):readFileSync(p)),/Changed pre-assignment snapshot/)
 }
})
test('DI-SC-20/23 checkpoint cannot accept old schema, prebuilt vectors, attempts or incomplete1000-source corpus',()=>{
 const v=[9,0,0,0,100,1000,101];validatePreparedCounts(v)
 for(const [i,value]of [[0,8],[1,1],[2,1],[3,1],[4,99],[5,999],[6,0]]){const bad=[...v];bad[i]=value;assert.throws(()=>validatePreparedCounts(bad))}
 assert.throws(()=>validatePreparedCounts([...v,0]))
})
test('DI-SC-24 formal preparation cannot be directly invoked without keyword scope and parent plan before creating fixtures',()=>{
 const snapshot=()=>existsSync('output/identity-wiring')?{exists:true,entries:readdirSync('output/identity-wiring').sort()}:{exists:false,entries:[]}
 const before=snapshot()
 const p=spawnSync(process.execPath,['scripts/verify-identity-wiring.mjs','--audited-images','--formal-preparation'],{encoding:'utf8',timeout:10000,maxBuffer:1<<20})
 assert.equal(p.status,1);assert.match(p.stderr,/AssertionError/);assert.deepEqual(snapshot(),before)
})
