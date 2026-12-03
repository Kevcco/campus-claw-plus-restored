import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {loadSemanticContracts,privateResponseSemantics} from './semantic-contract.mjs'

assert.equal(process.argv.length,2)
const id='campus-model-gateway-'+randomBytes(6).toString('hex'),dir=resolve('output/model-gateway-component/'+id)
for(const p of [dir+'/model-service',dir+'/evidence',dir+'/docs/contracts/semantic-v1'])mkdirSync(p,{recursive:true})
const files=readdirSync('model-service').filter(n=>n.endsWith('.py')).map(n=>'model-service/'+n)
files.push('docs/contracts/semantic-v1/profile-v1.json','docs/contracts/semantic-v1/gateway-implementation-v1.json','docs/contracts/semantic-v1/runtime-timing-v1.json','docs/contracts/semantic-v1/query-latency-v3.json','docs/contracts/semantic-v1/runtime.json','scripts/check-model-gateway.mjs')
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),before=files.map(path=>({path,sha256:sha(path)})),results=[]
for(const p of files.filter(p=>p.endsWith('.py')))copyFileSync(p,dir+'/'+p)
copyFileSync('docs/contracts/semantic-v1/profile-v1.json',dir+'/docs/contracts/semantic-v1/profile-v1.json')
const modules=['test_gateway_core','test_gateway_http','test_gateway_config','test_gateway_probe','test_gateway_cancel','test_runtime_source_inputs','test_gateway_timing']
const tc=JSON.parse(readFileSync('scripts/toolchain.json'))
function test(label,expected,pattern){
 mkdirSync(dir+'/evidence/'+label,{recursive:true})
 const linux=label!=='windows'
 const command=linux?'docker':'python'
 const args=linux?['run','--rm','--name',id+'-'+label,'--label','campus.model.gateway.test='+id,'--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=32m','--mount',`type=bind,source=${dir},target=/input,readonly`,'--mount',`type=bind,source=${dir}/evidence,target=/evidence`,'-e','GATEWAY_TEST_EVIDENCE=/evidence/'+label,'--workdir','/input/model-service','--entrypoint','python',tc.documentPythonImage,'-B','-m','unittest',...modules,'-v']:['-B','-m','unittest',...modules,'-v']
 const r=spawnSync(command,args,{cwd:dir+'/model-service',encoding:'utf8',timeout:30000,maxBuffer:2<<20,env:{...process.env,GATEWAY_TEST_EVIDENCE:dir+'/evidence/'+label}})
 const log=(r.stdout??'')+(r.stderr??'');writeFileSync(dir+'/'+label+'.txt',log);results.push({label,exit_code:r.status,expected,log_sha256:sha(dir+'/'+label+'.txt')})
 assert.equal(r.status,expected,label+': '+dir);assert.match(log,/Ran 26 tests/);assert.doesNotMatch(log,/skipped/)
 if(pattern)assert.match(log,pattern);else assert.match(log,/\nOK\s*$/)
}
let code=1
try{
 test('windows',0);test('linux',0)
 const c=await loadSemanticContracts();let responses=0
 for(const phase of ['windows','linux'])for(const name of readdirSync(dir+'/evidence/'+phase).filter(n=>n.endsWith('.json'))){
  for(const item of JSON.parse(readFileSync(dir+'/evidence/'+phase+'/'+name))){
   const type=item.status===200?(item.request?'Response':'Health'):'Error'
   for(const validate of [c.private.direct[type],c.private.via[type]])assert.ok(validate(item.body),JSON.stringify(validate.errors))
   assert.equal(item.headers['Cache-Control'],'no-store')
   if(item.request)privateResponseSemantics(item.body,item.request)
   responses++
  }
 }
 assert.equal(responses,14)
 const p=dir+'/model-service/gateway_http.py',original=readFileSync(p,'utf8')
 const guard="len(auth)!=1 or not auth[0].isascii() or not hmac.compare_digest(auth[0],'Bearer '+self.server.token)"
 assert.equal(original.split(guard).length,2);writeFileSync(p,original.replace(guard,'False'))
 try{test('auth-red',1,/400 != 401/)}finally{writeFileSync(p,original)}
 test('auth-restored',0)
 const core=dir+'/model-service/gateway_core.py',coreRaw=readFileSync(core,'utf8'),bound="n > (17185 if d['purpose']=='document' else 12288)"
 assert.equal(coreRaw.split(bound).length,2);writeFileSync(core,coreRaw.replace(bound,"n > (17186 if d['purpose']=='document' else 12288)"))
 try{test('source-input-red',1,/Failure not raised|200 != 400/)}finally{writeFileSync(core,coreRaw)}
 test('source-input-restored',0)
 const timingGuard="source.get('stage') in ('input','dns','connect_tls','send','headers','body','decode_and_settle','complete')"
 assert.equal(coreRaw.split(timingGuard).length,2);writeFileSync(core,coreRaw.replace(timingGuard,'True'))
 try{test('timing-stage-red',1,/private fixture/)}finally{writeFileSync(core,coreRaw)}
 test('timing-stage-restored',0);code=0
}finally{
 const unchanged=before.every(i=>sha(i.path)===i.sha256)
 writeFileSync(dir+'/results.json',JSON.stringify({exit_code:code,scope:'26 Windows/Linux gateway application/loopback HTTP/config/probe/cancel/source-input/timing cases;14 separately retained actual Windows/Linux responses dual Schema/OpenAPI+receipt validation; authentication, document input and timing guards red/restored; simulated provider and temporary runtime ledger only, no project volume/key/model calls',sources:before,source_unchanged:unchanged,results},null,2)+'\n');assert.ok(unchanged)
}
console.log('DI-SC-20/23/24 gateway26 Windows/Linux;14 retained dual-path HTTP responses; auth/source-input/timing red1/restored0: '+dir)
