import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash,randomBytes} from 'node:crypto'
import {resolve} from 'node:path'
import {spawnSync} from 'node:child_process'

// DI-SC-20/21 preparation only: offline license/order/bounds/DOCX checks.
const profile=JSON.parse(readFileSync('docs/contracts/semantic-corpus/preparation.json'))
assert.equal(profile.status,'owner-frozen-preparation-only')
assert.equal(profile.runtime_activation,false);assert.equal(profile.paid_model_calls,false)
assert.deepEqual(profile.sources.map(s=>[s.id,s.chapters,s.development_chapter]),[['python',19,9],['stats',14,8],['bayes',20,6]])
const files=['scripts/semantic_source.py','scripts/test_semantic_source.py','scripts/prepare_semantic_source.py','docs/contracts/semantic-corpus/preparation.json']
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const sources=files.map(path=>({path,sha256:hash(path)}))
const out=resolve('output/semantic-source-check');mkdirSync(out,{recursive:true})
const tc=JSON.parse(readFileSync('scripts/toolchain.json'))
const id='campus-semantic-source-'+randomBytes(6).toString('hex')
const child=spawnSync('docker',['run','--rm','--name',id,'--label','campus.verifier='+id,'--network','none','--user','65532:65532','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m',...['semantic_source.py','test_semantic_source.py'].flatMap(f=>['--mount','type=bind,source='+resolve('scripts',f)+',target=/input/'+f+',readonly']),'--entrypoint','python',tc.documentPythonImage,'-B','-I','-c',"import sys,runpy;sys.path.insert(0,'/input');sys.argv=['/input/test_semantic_source.py'];runpy.run_path(sys.argv[0],run_name='__main__')"],{encoding:'utf8',timeout:30000,maxBuffer:1<<20})
const text=(child.stdout??'')+(child.stderr??'');writeFileSync(out+'/tests.txt',text)
const inspect=spawnSync('docker',['inspect',id],{encoding:'utf8',timeout:10000})
let cleanup=inspect.status===1&&(inspect.stderr??'').toLowerCase().includes('no such object: '+id)
if(inspect.status===0){
 const instance=JSON.parse(inspect.stdout)[0]
 assert.equal(instance.Config.Labels['campus.verifier'],id)
 cleanup=spawnSync('docker',['rm','-f',id],{encoding:'utf8',timeout:10000}).status===0
}
const unchanged=sources.every(s=>hash(s.path)===s.sha256)
const success=child.status===0&&/Ran 6 tests/.test(text)&&/\nOK\s*$/.test(text)&&!text.includes('skipped')&&cleanup&&unchanged
writeFileSync(out+'/results.json',JSON.stringify({exit_code:success?0:1,child_exit_code:child.status,scope:'DI-SC-20/21 licensed-source preparation; offline fixed Python, no environment/model or runtime activation',image:tc.documentPythonImage,tests:6,sources,source_unchanged:unchanged,cleanup,cleanup_probe:{id,exit_code:inspect.status,stderr:inspect.stderr}},null,2)+'\n')
assert.ok(success,'Semantic source tests failed; inspect output/semantic-source-check')
console.log('DI-SC-20/21: six actual offline source/license/order/bounds/DOCX/excerpt checks passed; no model calls.')
