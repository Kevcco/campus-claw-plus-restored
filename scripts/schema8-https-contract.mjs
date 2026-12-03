import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

export const rollback8ContractPath='docs/contracts/semantic-https-rollback8-v1.json'
export const checksum=b=>createHash('sha256').update(b).digest('hex')
export const retained8Ids=Object.freeze({
  backend:'sha256:0fafb011e831544bd0b50de27e457d2d2f50a00ee9797af7576c78b4086961cb',
  admin:'sha256:50933c27ac7c5a7e0fe90f87ff82a126ec5922d211848606e750c5183fde4a55',
  frontend:'sha256:5f0de9116a5858d57ca4c792f59cfdb2bea79f0efc1f3b5e25107643154625ca',
})
export function validateRollback8Contract(c,read=p=>readFileSync(p)){
  assert.equal(c.status,'owner-frozen-semantic-https-rollback8-v1')
  assert.equal(c.retained8.path,'reports/changes/10/security-maintenance-20261120/schema8-retention.json')
  assert.equal(c.retained8.sha256,'442521ad708a24fe4f361060250a259d7799134f3b7321a90ef6bd9252a94c52')
  assert.equal(checksum(read(c.retained8.path)),c.retained8.sha256)
  const r=JSON.parse(read(c.retained8.path));assert.equal(r.schema_target,8);assert.equal(r.go_version,'1.27.4')
  assert.equal(r.status,'accepted-local-schema8-original-full-gate')
  assert.deepEqual(c.retained8.source,r.source)
  assert.equal(c.retained8.source.sha256,'5a19ac321c3b058fa391eb9709556340036cfd77df1b3d76993b7866824f6d8b')
  assert.equal(c.retained8.source.bytes,262518217);assert.equal(c.retained8.source.public_inputs,4040)
  assert.equal(c.retained8.source_manifest.sha256,'9f2584a8706315cd27b8c22d164e9c59ccac5640b6c60d2fab5bde101b97b369')
  assert.equal(c.retained8.source_manifest.logical_entries,4040);assert.equal(c.retained8.source_manifest.archive_files,4039)
  assert.deepEqual(c.retained8.source_manifest.missing,[{path:'frontend/vite.config.ts',bytes:null,sha256:'missing'}])
  assert.equal(c.retained8.source_manifest.archive_payload_fingerprint,'dfe06219f6320f9ec38935afb241bc5d310291b3ce506529978741ce4e8e5f41')
  assert.equal(c.retained8.images.length,3)
  for(const [service,id]of Object.entries(retained8Ids)){
    const image=c.retained8.images.find(i=>i.service===service)
    assert.equal(image?.image_id,id);assert.deepEqual(image,r.images.find(i=>i.service===service))
  }
  const patch=c.safe8_baseline.frontend_patch
  assert.equal(patch.contract,'docs/contracts/frontend-libxml-security-20261121.json')
  assert.equal(checksum(read(patch.contract)),patch.contract_sha256)
  assert.equal(patch.package,'libxml2=2.13.9-r3')
  assert.equal(patch.sha256,'8b37229c4761cf0eef5089045283526ef43bf335073050515010d34a313186ed')
  assert.equal(patch.url,'https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/libxml2-2.13.9-r3.apk')
  assert.equal(patch.bytes,495394)
  assert.equal(patch.inventory_identities,71)
  assert.equal(patch.inventory_sha256,'d2e31e4c08ae5a83fe356ea21e6ea2a3bdb495fdda655cebab3997e56aacda0e')
  assert.equal(c.prepared8_seed.sha256,'444c6c9e3a89a0be0c8d927a819dd5329d907d633f07c1fcef11025dd378f082')
  assert.equal(c.prepared8_seed.bytes,2568633)
  assert.equal(c.maximum_project_model_attempts,0)
  assert.deepEqual(c.budgets_ms,{public_health:3000,other_business:5000,compose_stop:15000,rollback_runtime:300000,original_verify_child:590000,root_check:600000,root_audit:180000,root_secret:300000,root_verify:600000,rto_original:3600000})
  return c
}
export const loadRollback8Contract=()=>validateRollback8Contract(JSON.parse(readFileSync(rollback8ContractPath)))

export function validateRollback8Audit(r){
  assert.equal(r.exit_code,0);assert.equal(r.retained_images,true)
  assert.equal(r.retained8.schema_target,8);assert.equal(r.retained8.source8_runtime_target,8)
  assert.equal(r.retained8.logical_inputs,4040);assert.equal(r.retained8.archive_files,4039)
  assert.equal(r.retained8.archive_payload_fingerprint,'dfe06219f6320f9ec38935afb241bc5d310291b3ce506529978741ce4e8e5f41')
  assert.equal(r.retained8.source_archive_sha256,'5a19ac321c3b058fa391eb9709556340036cfd77df1b3d76993b7866824f6d8b')
  const roles=Object.keys(r.services).sort()
  assert.deepEqual(roles,['admin','backend','document-ocr','document-parser','frontend','mysql'])
  for(const service of ['backend','admin'])assert.equal(r.services[service].image,retained8Ids[service])
  assert.equal(r.frontend_base,retained8Ids.frontend)
  assert.notEqual(r.services.frontend.image,r.frontend_base)
  assert.equal(r.frontend_assets.before.sha256,r.frontend_assets.after.sha256)
  assert.deepEqual(r.frontend_assets.before.files,r.frontend_assets.after.files)
  assert.equal(r.scans.length,3)
  assert.deepEqual(r.scans.map(x=>x.service),['backend','admin','frontend'])
  assert.ok(r.scans.every(s=>s.HIGH===0&&s.CRITICAL===0&&/^sha256:[a-f0-9]{64}$/.test(s.image_id)))
  for(const s of r.scans)assert.equal(r.services[s.service].image,s.image_id)
  assert.deepEqual(r.reused.map(x=>x.service),['mysql','document-parser','document-ocr'])
  assert.ok(r.reused.every(s=>s.HIGH===0&&s.CRITICAL===0&&s.image_id===r.services[s.service].image))
  assert.equal(r.database_unchanged,true)
  assert.ok(r.preparation_cleanup.every(s=>s.ok))
  return r
}

export function validateRollback8Runtime(r,audit){
  validateRollback8Audit(audit)
  assert.equal(r.exit_code,0)
  assert.match(r.source.project,/^campus-wiring-[a-f0-9]{12}$/)
  assert.match(r.restored.project,/^campus-wiring-[a-f0-9]{12}$/)
  assert.notEqual(r.source.project,r.restored.project)
  assert.equal(r.source.before_target,8);assert.equal(r.source.after_target,9)
  assert.equal(r.source.original8_check_exit,0);assert.equal(r.source.current9_check_exit,0)
  assert.ok(Number.isInteger(r.source.old8_reject9_exit)&&r.source.old8_reject9_exit!==0)
  assert.ok(Number.isInteger(r.source.old8_server_reject9_exit)&&r.source.old8_server_reject9_exit!==0)
  assert.equal(r.source.private_config_unchanged,true)
  assert.equal(r.source.post9_marker_before,1);assert.equal(r.source.post9_marker_after,1)
  assert.equal(r.restored.target,8);assert.equal(r.restored.check8_exit,0)
  assert.equal(r.restored.post9_marker,0)
  assert.equal(r.restored.backend_image,retained8Ids.backend)
  assert.equal(r.restored.admin_image,retained8Ids.admin)
  assert.equal(r.restored.frontend_image,audit.services.frontend.image)
  assert.equal(r.response_contracts?.exit_code,0);assert.equal(r.response_contracts.dual_path_responses,r.responses.length);assert.ok(r.responses.length>=30)
  assert.ok(r.duration_ms>0&&r.duration_ms<=300000)
  assert.equal(r.saved_sessions_valid,2)
  assert.equal(r.browser.old_cookie_refresh,true);assert.equal(r.browser.tls_errors_ignored,false)
  assert.equal(r.browser.word_original_sha256,r.before.word_original_sha256)
  assert.deepEqual(r.before.business,r.after.business)
  assert.deepEqual(r.before.formats,['txt','pdf','docx','png','jpeg'])
  assert.equal(r.after.pending_status,'pending');assert.equal(r.after.pending_attempt,0)
  for(const key of ['word_202_sha256','submission_202_sha256'])assert.equal(r.before[key],r.after[key])
  assert.ok(Number.isFinite(r.rto_ms)&&r.rto_ms>0&&r.rto_ms<=300000)
  assert.equal(r.project_model_calls,0);assert.equal(r.real_budget_mounted,false)
  assert.ok(r.cleanup.length>=4&&r.cleanup.every(c=>c.ok))
  return r
}
