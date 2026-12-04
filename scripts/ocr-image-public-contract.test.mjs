import test from'node:test'
import assert from'node:assert/strict'
import{readFileSync}from'node:fs'
import{createHash}from'node:crypto'
import{loadImagePublic}from'./ocr-image-public-contract.mjs'
const read=p=>JSON.parse(readFileSync(p)),loaded=await loadImagePublic()
test('DI-SC-02/17/18 image originals explicitly freeze six compatible operations without default activation',()=>{
 const{api}=loaded
 assert.equal(api['x-runtime-activation'],false)
 const ops=Object.values(api.paths).flatMap(p=>Object.values(p));assert.equal(ops.length,6)
 for(const op of ops){assert.equal(op['x-contract-status'],'frozen');assert.equal(op['x-budget-ms'],5000);assert.deepEqual(op.security,[{BearerAuth:[]}]);assert.equal(op['x-authorization'].class_scope,'server_session')}
 assert.deepEqual(Object.keys(api.paths['/api/v1/documents/{id}/download'].get.responses[200].content).sort(),['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png'])
 assert.deepEqual(read('docs/contracts/schemas/Document.schema.json').properties.format.enum,['pdf','docx'])
})
test('DI-SC-02/09/18 real image HTTP snapshots pass standalone and OpenAPI paths; fake ready/source metadata fail',()=>{
 const files=['TestImagePublicHTTPSAtomicReplayWithoutAutomaticJobs','TestImagePublicPublishedVisibilityDownloadsAndSnapshot']
 let count=0
 for(const name of files){const rows=read('reports/changes/04E/ocr-image-public/evidence/'+name+'.json');for(const row of rows){if(!['/api/v1/documents','/api/v1/documents/{id}'].includes(row.Path))continue
  const check=loaded.response(row.Path,row.Method.toLowerCase(),row.Code);assert.equal(check(row.Body),true,JSON.stringify(check.errors));count++
  if(row.Code===202){assert.equal(loaded.direct.Document(row.Body),true);for(const patch of [{status:'ready'},{attempts:1},{page_count:2},{failure_reason:'corrupt'},{private:true}]){const bad={...row.Body,...patch};assert.equal(loaded.direct.Document(bad),false);assert.equal(check(bad),false)}}
 }}assert.ok(count>=30)
})
