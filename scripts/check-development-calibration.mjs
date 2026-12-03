import assert from 'node:assert/strict'
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
assert.equal(process.argv.length,2)
const name='campus-calibration-check-'+randomBytes(6).toString('hex'),output=resolve('output/semantic-calibration-check',name),input=resolve(output,'input')
mkdirSync(input,{recursive:true})
const files=['budget.py','embeddings.py','google_embeddings.py','development_probe.py','development_calibration.py','development_calibration_batch.py','test_development_calibration.py']
const sources=[...files.map(f=>'model-service/'+f),'scripts/prepare-development-calibration.py','scripts/check-development-calibration.mjs','docs/contracts/semantic-corpus/development-calibration-v1.json']
sources.push('scripts/semantic_retrieval.py','scripts/semantic_evaluation.py','scripts/test_semantic_retrieval.py','scripts/development-calibration-recovery.mjs','scripts/development-calibration-recovery.test.mjs','docs/contracts/semantic-corpus/development-recovery-v1.json')
sources.push('docs/contracts/semantic-corpus/development-recovery-v2.json')
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex'),before=sources.map(path=>({path,sha256:hash(path)})),results=[]
for(const file of files)copyFileSync('model-service/'+file,resolve(input,file))
for(const file of ['semantic_retrieval.py','semantic_evaluation.py','test_semantic_retrieval.py'])copyFileSync('scripts/'+file,resolve(input,file))
const prepared=spawnSync('python',['-B','scripts/prepare-development-calibration.py'],{encoding:'utf8',timeout:10000,maxBuffer:2<<20})
assert.equal(prepared.status,0)
const plan=JSON.parse(prepared.stdout);assert.equal(plan.cohort,'development');assert.equal(plan.batches.length,90)
assert.ok(plan.batches.every(b=>b.items.every(i=>Object.keys(i).sort().join(',')==='input,input_sha256,key')))
writeFileSync(resolve(input,'plan.json'),prepared.stdout)
const image=JSON.parse(readFileSync('scripts/toolchain.json')).documentPythonImage
function run(phase,expected,method=''){
 const child=spawnSync('docker',['run','--rm','--name',name+'-'+phase,'--label','campus.calibration.check='+name,'--network','none','--user','65532:65532','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
  '--memory','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--mount',`type=bind,source=${input},target=/input,readonly`,'--workdir','/tmp','--entrypoint','sh',image,'-c',
  'cp /input/*.py /tmp/ && python -B test_development_calibration.py /input/plan.json '+method+(phase==='normal'?' && python -B test_semantic_retrieval.py':'')],{encoding:'utf8',timeout:30000,maxBuffer:1<<20})
 const log=(child.stdout??'')+(child.stderr??'');writeFileSync(resolve(output,phase+'.txt'),log)
 results.push({phase,exit_code:child.status,sha256:hash(resolve(output,phase+'.txt'))});assert.equal(child.status,expected,'Offline calibration '+phase+' failed: '+output)
 return log
}
let code=1
try{
 const normal=run('normal',0);assert.match(normal,/Ran 7 tests/);assert.match(normal,/Ran 5 tests/);assert.ok(!normal.includes('skipped'))
 const path=resolve(input,'development_calibration.py'),original=readFileSync(path,'utf8'),guard="plan['cohort']=='development'"
 assert.equal(original.split(guard).length,2);writeFileSync(path,original.replace(guard,'True'))
 const red=run('formal-guard-red',1,'CalibrationTests.test_formal_scope_and_changed_input_refuse_before_any_dispatch');assert.match(red,/EmbeddingError not raised/)
 writeFileSync(path,original);const green=run('formal-guard-restored',0,'CalibrationTests.test_formal_scope_and_changed_input_refuse_before_any_dispatch');assert.match(green,/\nOK\s*$/)
 const recovery=spawnSync(process.execPath,['--test','scripts/development-calibration-recovery.test.mjs'],{encoding:'utf8',timeout:60000,maxBuffer:1<<20})
 const recoveryLog=(recovery.stdout??'')+(recovery.stderr??'');writeFileSync(resolve(output,'real-recovery-ledger.txt'),recoveryLog)
 if(recovery.status!==0)console.error(recoveryLog)
 assert.equal(recovery.status,0,'Real owned recovery ledger test failed: '+output);assert.match(recoveryLog,/pass 2/)
 assert.ok(before.every(s=>hash(s.path)===s.sha256));code=0
}finally{
 for(const phase of ['normal','formal-guard-red','formal-guard-restored']){
  const listed=spawnSync('docker',['container','ls','-a','--filter','name=^/'+name+'-'+phase+'$','--format','{{.Names}}'],{encoding:'utf8',timeout:10000});assert.equal(listed.status,0)
  if(listed.stdout.trim()){
   assert.equal(listed.stdout.trim(),name+'-'+phase)
   const record=spawnSync('docker',['inspect',name+'-'+phase],{encoding:'utf8',timeout:10000});assert.equal(record.status,0);assert.equal(JSON.parse(record.stdout)[0].Config.Labels['campus.calibration.check'],name)
   assert.equal(spawnSync('docker',['rm','-f',name+'-'+phase],{encoding:'utf8',timeout:10000}).status,0)
  }
 }
 writeFileSync(resolve(output,'results.json'),JSON.stringify({exit_code:code,scope:'Offline synthetic calibration fees/vectors in temporary SQLite only; no key, network, project ledger or inference',source_unchanged:before.every(s=>hash(s.path)===s.sha256),sources:before,results,cleanup:'only exact owned names/labels, none remaining'},null,2)+'\n')
}
console.log('DI-SC-20/21/24: development calibration7 offline tests and formal-scope red1/restored0 passed. '+output)
