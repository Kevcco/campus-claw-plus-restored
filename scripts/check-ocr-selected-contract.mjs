// Static provenance/compatibility checks; real native HTTP run is recorded separately.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { loadOCRPublic } from './ocr-public-contract.mjs'
const read=p=>readFileSync(p), json=p=>JSON.parse(read(p)), sha=b=>createHash('sha256').update(b).digest('hex')
const candidate=json('docs/contracts/ocr-quality/v2/candidate.json'), runtime='document-parser/ocr_v2'
assert.deepEqual(readdirSync(runtime).sort(),['ocr_image.py','ocr_orientation.py','ocr_pdf.py','ocr_process.py','ocr_result.py'])
for(const name of readdirSync(runtime))assert.equal(sha(read(runtime+'/'+name)),candidate.files['docs/contracts/ocr-quality/v2/engine/'+name], 'Selected runtime core drift: '+name)
const fixture='document-parser/testdata/ocr-mixed-v2', inputs=json(fixture+'/manifest.json')
assert.equal(inputs.generator_sha256,sha(read(fixture+'/generate.py')))
assert.equal(inputs.scan_input_sha256,sha(read('document-parser/testdata/'+inputs.scan_input)))
assert.deepEqual(Object.keys(inputs.files).sort(),['corrupt.pdf','encrypted.pdf','mixed.pdf','oversized.pdf','partial-blank.pdf','text-only.pdf','too-many.pdf'])
for(const [name,digest]of Object.entries(inputs.files))assert.equal(sha(read(fixture+'/'+name)),digest)
const recorded=json('reports/changes/04E/ocr-selected-runtime/manifest.json')
const legacy=json('reports/changes/04E/ocr-selected-runtime/manifest-before-reaping-fix.json')
assert.equal(legacy.command_exit_code,0);assert.equal(legacy.tests,4);assert.equal(legacy.image_id,candidate.image_id)
for(const [path,digest]of Object.entries(legacy.files)){
 const old=['document-parser/ocr_server.py','document-parser/ocr_v2_server.py'].includes(path)
 const target=old?'reports/changes/04E/ocr-selected-runtime/source-before-reaping-fix/'+path.split('/').at(-1):path
 assert.equal(sha(read(target)),digest,'Historical selected evidence/source drift: '+path)
}
const profilePath='docs/contracts/ocr-v2/source-runtime.json',profile=json(profilePath)
assert.equal(profile.status,'frozen-source-runtime-candidate');assert.equal(profile.runtime_activation,false)
const producer=json(recorded.source_runtime_producer),actual=json(recorded.source_runtime_http)
assert.equal(producer.exit_code,0);assert.equal(actual.exit_code,0)
assert.equal(recorded.image_id,producer.image_id);assert.equal(actual.image_id,producer.image_id)
assert.equal(recorded.source_runtime_profile_sha256,sha(read(profilePath)))
assert.equal(producer.sources.find(row=>row.path===profilePath).sha256,sha(read(profilePath)))
for(const [name,digest]of Object.entries(profile.code_files))assert.equal(sha(read('document-parser/'+name)),digest,'Current native code drift: '+name)
assert.equal(producer.probe.sdk_sha256,profile.sdk_library_sha256);assert.equal(producer.probe.freetype_version,profile.font_version)
assert.equal(producer.probe.uid,65532);assert.equal(producer.container_cleanup,true)
assert.deepEqual(producer.actual_limits,{network:'none',memory:536870912,cpus:1000000000,pids:32,readonly:true})
assert.equal(actual.test_sha256,sha(read('document-parser/test_ocr_v2_http.py')))
assert.equal(actual.driver_sha256,sha(read('scripts/verify-ocr-source-runtime.mjs')))
assert.equal(actual.results.find(row=>row.label==='source').exit_code,0);assert.equal(actual.responses.length,7)
assert.ok(actual.cleanup.every(row=>row.ok))
const actualLog=read(recorded.source_runtime_http_log).toString('utf8');assert.match(actualLog,/Ran 4 tests/);assert.match(actualLog,/\nOK\s*$/)
const proofRoot='reports/changes/04E/ocr-source-runtime',proof=json(proofRoot+'/manifest.json')
assert.equal(sha(read(proofRoot+'/'+proof.archive.file)),proof.archive.sha256)
for(const [path,entry]of [[recorded.source_runtime_producer,'runtime/'+producer.run_id+'/results.json'],
 [recorded.source_runtime_http,'http/'+actual.run_id+'/results.json'],[recorded.source_runtime_http_log,'http/'+actual.run_id+'/source.txt']]){
 assert.equal(sha(read(path)),proof.archive.entries.find(row=>row.path===entry).sha256,'Current proof is not the archived actual run')
}
assert.equal(recorded.command_exit_code,0);assert.equal(recorded.tests,4)
assert.deepEqual(recorded.resources,{network:'none',cpus:1,memory:536870912,pids:32,tmpfs:67108864,readonly_root:true,user:'65532:65532'})
assert.deepEqual(legacy.resources,recorded.resources)
for(const [path,digest]of Object.entries(recorded.files)){assert.ok(!path.includes('..'));assert.equal(sha(read(path)),digest,'Real selected HTTP evidence/source drift: '+path)}
const {response}=await loadOCRPublic(),check=response('/api/v1/documents/{id}/ocr-source','get',200)
const responses=Object.keys(recorded.files).filter(p=>p.includes('/responses/'))
assert.equal(responses.length,7)
for(const path of responses){const source=json(path);assert.equal(check(source),true,JSON.stringify(check.errors));assert.equal(source.engine,candidate.engine)}
for(const row of actual.responses)assert.equal(sha(read('reports/changes/04E/ocr-selected-runtime/responses/'+row.name)),row.source_sha256)
for(const name of ['mixed.pdf','text-only.pdf'])assert.deepEqual(read('backend/internal/ocrreview/testdata/selected-'+name+'.response.json'),read('reports/changes/04E/ocr-selected-runtime/responses/'+name+'.response.json'))
console.log('DI-SC-16/17/19 selected core bytes, 7 real HTTP snapshots, mixed fixtures and public compatibility: passed (static replay, not a new native run)')
