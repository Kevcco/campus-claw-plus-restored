import assert from 'node:assert/strict'
import {copyFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'

assert.equal(process.argv.length,2,'Offline checks accept no provider/private configuration')
const name='campus-probe-check-'+randomBytes(6).toString('hex')
const output=resolve('output/semantic-probe-check',name),input=resolve(output,'input')
mkdirSync(input,{recursive:true})
const files=['budget.py','embeddings.py','google_embeddings.py','development_probe.py','test_google_embeddings.py','test_development_probe.py']
const sources=[...files.map(f=>'model-service/'+f),'scripts/semantic-probe-config.mjs','scripts/semantic-probe-config.test.mjs','scripts/check-semantic-probe.mjs',
 'scripts/prepare-semantic-development-probe.py','docs/contracts/model-budget/dns-v2.json','docs/contracts/model-budget/development-probe-v2.json',
 'docs/contracts/model-budget/development-probe-v3.json','docs/contracts/model-budget/embedding-response-identity.json']
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const before=sources.map(path=>({path,sha256:hash(path)})),results=[]
for(const file of files)copyFileSync('model-service/'+file,resolve(input,file))
function run(phase,command,args,expected=0){
 const child=spawnSync(command,args,{encoding:'utf8',timeout:30_000,maxBuffer:1<<20})
 const log=(child.stdout??'')+(child.stderr??'')
 writeFileSync(resolve(output,phase+'.txt'),log)
 results.push({phase,exit_code:child.status,log_sha256:hash(resolve(output,phase+'.txt'))})
 assert.equal(child.status,expected,'Offline semantic probe '+phase+' failed: '+output)
 return log
}
run('config',process.execPath,['--test','scripts/semantic-probe-config.test.mjs'])
const prepared=run('prepare','python',['-B','scripts/prepare-semantic-development-probe.py','document-parser/testdata/semantic-v2/candidate-inputs.zip'])
assert.equal(JSON.parse(prepared).input_sha256,'e11466318c341409f2ffca7873167570f522ff64f5d8f444a2378ef651e6e568')
writeFileSync(resolve(input,'development.json'),prepared)
const tc=JSON.parse(readFileSync('scripts/toolchain.json'))
function docker(phase,script,expected=0){
 return run(phase,'docker',['run','--rm','--name',name+'-'+phase,'--label','campus.semantic.probe.check='+name,
  '--network','none','--user','65532:65532','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
  '--memory','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m',
  '--mount',`type=bind,source=${input},target=/input,readonly`,'--workdir','/tmp','--entrypoint','sh',tc.documentPythonImage,
  '-c','cp /input/*.py /tmp/ && '+script],expected)
}
let code=1
const clean=[]
try{
 const normal=docker('normal','python -B -m unittest test_google_embeddings -v && python -B test_development_probe.py /input/development.json')
 assert.match(normal,/Ran 5 tests/);assert.match(normal,/Ran 4 tests/);assert.ok(!normal.includes('skipped'))
 const path=resolve(input,'google_embeddings.py'),original=readFileSync(path,'utf8')
 const condition="question.get('name','').rstrip('.').lower()==e.HOST"
 assert.equal(original.split(condition).length,2)
 writeFileSync(path,original.replace(condition,'True'))
 const red=docker('question-red','python -B -m unittest test_google_embeddings.DNSTests.test_only_fixed_native_public_answers_and_bounded_ttl -v',1)
 assert.match(red,/EmbeddingError not raised/)
 writeFileSync(path,original)
 const green=docker('question-restored','python -B -m unittest test_google_embeddings -v')
 assert.match(green,/Ran 5 tests/);assert.match(green,/\nOK\s*$/)
 assert.ok(before.every(s=>hash(s.path)===s.sha256))
 code=0
}finally{
 for(const phase of ['normal','question-red','question-restored']){
  const listed=spawnSync('docker',['container','ls','-a','--filter','name=^/'+name+'-'+phase+'$','--format','{{.Names}}'],{encoding:'utf8',timeout:10_000})
  assert.equal(listed.status,0)
  if(listed.stdout.trim()){
   assert.equal(listed.stdout.trim(),name+'-'+phase)
   const inspect=spawnSync('docker',['inspect',name+'-'+phase],{encoding:'utf8',timeout:10_000})
   assert.equal(inspect.status,0);assert.equal(JSON.parse(inspect.stdout)[0].Config.Labels['campus.semantic.probe.check'],name)
   const removed=spawnSync('docker',['rm','-f',name+'-'+phase],{encoding:'utf8',timeout:10_000})
   assert.equal(removed.status,0)
  }
  clean.push({phase,remaining:false})
 }
 writeFileSync(resolve(output,'results.json'),JSON.stringify({exit_code:code,scope:'Offline synthetic probe/DNS/config tests only; no key, network, real ledger or model calls',sources:before,source_unchanged:before.every(s=>hash(s.path)===s.sha256),results,cleanup:clean},null,2)+'\n')
}
console.log('DI-SC-23/24: config2, offline DNS5/probe4 and wrong-question red1/restored0 passed. '+output)
