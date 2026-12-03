import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'

assert.equal(process.argv.length,2)
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const folder=resolve('output/semantic-contract/campus-semantic-contract-'+randomBytes(6).toString('hex'))
mkdirSync(folder+'/scripts/contracts',{recursive:true})
const lock=JSON.parse(readFileSync('docs/contracts/semantic-v1/contract-lock.json'))
assert.equal(lock.status,'owner-frozen-local-candidate')
for(const item of lock.files)assert.equal(sha(item.path),item.sha256,'Frozen semantic contract drift: '+item.path)
const files=[...lock.files.map(x=>x.path),'scripts/semantic-contract.mjs','scripts/semantic-contract.test.mjs','scripts/contracts/ocr-runtime.mjs','scripts/contracts/semantic-runtime.mjs','scripts/query-latency-v3.mjs','scripts/query-latency-v3.test.mjs','scripts/check-semantic-contract.mjs']
const before=files.map(path=>({path,sha256:sha(path)})),results=[]
function test(phase,path,expected,pattern){
 const r=spawnSync(process.execPath,['--test',path],{encoding:'utf8',timeout:15000,maxBuffer:2<<20})
 const output=(r.stdout??'')+(r.stderr??'');writeFileSync(folder+'/'+phase+'.txt',output)
 results.push({phase,exit_code:r.status,log_sha256:sha(folder+'/'+phase+'.txt')})
 assert.equal(r.status,expected,phase+' failed: '+folder)
 assert.match(output,pattern);assert.match(output,/skipped 0/)
}
let code=1
try{
 test('normal','scripts/semantic-contract.test.mjs',0,/pass 9/)
 test('query-wait-v3','scripts/query-latency-v3.test.mjs',0,/pass 2/)
 for(const path of ['scripts/semantic-contract.mjs','scripts/semantic-contract.test.mjs','scripts/contracts/ocr-runtime.mjs','scripts/contracts/semantic-runtime.mjs'])copyFileSync(path,folder+'/'+path)
 const copied=folder+'/scripts/semantic-contract.mjs',original=readFileSync(copied,'utf8')
 const guard='assert.equal(end-start,[...c.quote].length)'
 assert.equal(original.split(guard).length,2)
 writeFileSync(copied,original.replace(guard,'void 0'))
 test('unicode-range-red',folder+'/scripts/semantic-contract.test.mjs',1,/Missing expected exception/)
 writeFileSync(copied,original)
 test('unicode-range-restored',folder+'/scripts/semantic-contract.test.mjs',0,/pass 9/)
 code=0
}finally{
 const unchanged=before.every(s=>sha(s.path)===s.sha256)
 writeFileSync(folder+'/results.json',JSON.stringify({exit_code:code,scope:'single-source JSON Schema/OpenAPI dual-path and semantic fixtures; no runtime/SQL/model activation',sources:before,source_unchanged:unchanged,results},null,2)+'\n')
 assert.ok(unchanged)
}
console.log('DI-SC-20..25:9 semantic contract groups and Unicode guard red1/restored0 passed. '+folder)
