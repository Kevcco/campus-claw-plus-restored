import test from 'node:test'
import assert from 'node:assert/strict'
import {loadRollback8Contract,validateRollback8Contract,validateRollback8Audit,retained8Ids} from './schema8-https-contract.mjs'
import {cleanupSchema8Images,frontend8Dockerfile} from './verify-schema8-images.mjs'

test('DI-SC-15/19 exact original8 source, executables and signed-only security patch',()=>{
 const c=loadRollback8Contract();assert.equal(c.maximum_project_model_attempts,0)
 for(const mutate of [c=>c.retained8.source.sha256='0'.repeat(64),c=>c.retained8.images[0].image_id='sha256:'+'0'.repeat(64),c=>c.retained8.source_manifest.archive_files=4040,c=>c.retained8.source_manifest.missing=[],c=>c.budgets_ms.original_verify_child=600000,c=>c.maximum_project_model_attempts=1]){
  const copy=structuredClone(c);mutate(copy);assert.throws(()=>validateRollback8Contract(copy))
 }
 const docker=frontend8Dockerfile();assert.match(docker,/FROM \$\{RETAINED_FRONTEND_IMAGE\}/);assert.match(docker,/apk add --no-network/);assert.ok(!docker.includes('--allow-untrusted'));assert.ok(!docker.includes('COPY'));assert.match(docker,/libcrypto3=3\.5\.10-r0 libssl3=3\.5\.10-r0/)
})
test('DO-SC-13 cleanup preserves preexisting exact8 IDs and rejects foreign tag drift',()=>{
 const id='campus-schema8-audit-0123456789ab',calls=[]
 const report={run_id:id,owned_tags:[{tag:id+'-frontend:verification',image_id:'sha256:'+'1'.repeat(64)}],imported_images:[{image_id:retained8Ids.backend,was_absent:false}]}
 const execute=args=>{calls.push(args);return {status:0,stdout:args[0]==='image'&&args[1]==='inspect'?'sha256:'+'1'.repeat(64)+'\n':'',stderr:''}}
 const rows=cleanupSchema8Images(report,execute);assert.ok(rows.every(x=>x.ok));assert.equal(calls.length,2);assert.ok(!JSON.stringify(calls).includes(retained8Ids.backend))
 assert.throws(()=>cleanupSchema8Images(report,()=>({status:0,stdout:'sha256:'+'2'.repeat(64),stderr:''})),/Foreign image/)
})
test('DI-SC-19 audit guards require exact8 IDs, unchanged assets and all fresh strict scan roles',()=>{
 const image=n=>'sha256:'+n.repeat(64),services=Object.fromEntries(['admin','backend','document-ocr','document-parser','frontend','mysql'].map((name,i)=>[name,{image:retained8Ids[name]??image(String(i+1))}]))
 services.frontend.image=image('9')
 const r={exit_code:0,retained_images:true,retained8:{schema_target:8,source8_runtime_target:8,logical_inputs:4040,archive_files:4039,archive_payload_fingerprint:'dfe06219f6320f9ec38935afb241bc5d310291b3ce506529978741ce4e8e5f41',source_archive_sha256:'5a19ac321c3b058fa391eb9709556340036cfd77df1b3d76993b7866824f6d8b'},services,frontend_base:retained8Ids.frontend,frontend_assets:{before:{sha256:'unchanged',files:['index.html']},after:{sha256:'unchanged',files:['index.html']}},scans:['backend','admin','frontend'].map(service=>({service,image_id:services[service].image,HIGH:0,CRITICAL:0})),reused:['mysql','document-parser','document-ocr'].map(service=>({service,image_id:services[service].image,HIGH:0,CRITICAL:0})),database_unchanged:true,preparation_cleanup:[{ok:true}]}
 validateRollback8Audit(r)
 for(const mutate of [r=>r.services.backend.image=image('0'),r=>r.services.admin.image=image('0'),r=>r.frontend_assets.after.files=['replaced.js'],r=>r.scans.pop(),r=>r.scans[0].HIGH=1,r=>r.database_unchanged=false,r=>r.reused[0].image_id=image('0')]){const bad=structuredClone(r);mutate(bad);assert.throws(()=>validateRollback8Audit(bad))}
})
