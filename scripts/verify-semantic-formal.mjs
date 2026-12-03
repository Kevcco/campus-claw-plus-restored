import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,existsSync,copyFileSync,unlinkSync,openSync,closeSync,readSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {runtimeSource} from './runtime-source.mjs'
import {loadFormalPlan,formalSHA} from './semantic-formal-preparation.mjs'
import {ProjectBudget} from './model-budget-project.mjs'
import {runStage,acquireLock} from './gate-runner.mjs'
import {prepareSemanticWiringFixture,cleanupSemanticWiringFixture,verifySemanticWiringBudget} from './semantic-wiring-fixture.mjs'
import {reviewBrowserObservations} from './semantic-default-browser.mjs'
import {validateSchema8Responses} from './schema8-https-responses.mjs'
import {loadRetestPlan,loadRetestImages,retestAuthorization} from './semantic-formal-retest.mjs'
const home=resolve('output/semantic-formal-evaluation')
export function fileSHA(path){const h=createHash('sha256'),fd=openSync(path,'r'),buffer=Buffer.alloc(1024*1024);try{let n;while((n=readSync(fd,buffer,0,buffer.length,null)))h.update(buffer.subarray(0,n))}finally{closeSync(fd)}return h.digest('hex')}
export function validateRetention(manifest,directory,hash=fileSHA){
 assert.equal(manifest.exit_code,0);if(manifest.status==='exact-current-document20-seven-image-audit-retention'){
 assert.equal(manifest.fresh_current_seven,true);assert.equal(manifest.authorization,'docs/contracts/semantic-v1/document-wait-v1.json')
 assert.deepEqual(manifest.source_audits.map(x=>x.path),['mysql-audit.json','application-audit.json'])
 const audits=manifest.source_audits.map(x=>{assert.equal(hash(resolve(directory,x.path)),x.sha256);return JSON.parse(readFileSync(resolve(directory,x.path)))})
 for(const audit of audits)assert.equal(audit.exit_code,0)
 const all=[{service:'mysql',...audits[0].summary},...audits[1].summaries.filter(x=>x.service)]
 assert.equal(all.length,7)
 for(const f of manifest.files){const audit=all.find(x=>x.service===f.role);assert.ok(audit);assert.equal(audit.image_id,f.image_id);assert.equal(audit.raw_sha256,f.scan_sha256);assert.equal(audit.HIGH,0);assert.equal(audit.CRITICAL,0);assert.equal(f.audit_source,'document20-current-same-round')}
 }else if(manifest.status==='exact-five-current-and-two-refusal-policy-audit-retention'){
 assert.equal(manifest.previous_retention_sha256,'4b303bace904b5a8bc1426416a746c8283dd73867f6f3f2841835696dd8114bc');assert.equal(hash(resolve(directory,'previous-retention.json')),manifest.previous_retention_sha256)
 const previous=JSON.parse(readFileSync(resolve(directory,'previous-retention.json')));assert.equal(previous.status,'exact-five-current-and-two-response-write-audit-retention')
 for(const f of manifest.files.filter(x=>!['backend','admin'].includes(x.role)))assert.deepEqual(f,previous.files.find(x=>x.role===f.role))
 const audit=JSON.parse(readFileSync(resolve(directory,'refusal-application-audit.json')));assert.equal(hash(resolve(directory,'refusal-application-audit.json')),manifest.new_application_audit_sha256);assert.equal(audit.exit_code,0);assert.equal(manifest.policy_id,'01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee')
 for(const f of manifest.files.filter(x=>['backend','admin'].includes(x.role))){const row=audit.summaries.find(x=>x.service===f.role);assert.ok(row);assert.equal(f.image_id,row.image_id);assert.equal(f.scan_sha256,row.raw_sha256);assert.equal(row.HIGH,0);assert.equal(row.CRITICAL,0)}
 }else if(manifest.status==='exact-five-current-and-two-response-write-audit-retention'){
 assert.equal(manifest.previous_retention_sha256,'6ac7d17e1bc450c9d283ab376fd75f3a5af4a0ed7d6983aef21419393748e4c2');assert.equal(hash(resolve(directory,'previous-retention.json')),manifest.previous_retention_sha256)
 const previous=JSON.parse(readFileSync(resolve(directory,'previous-retention.json')));assert.equal(previous.status,'exact-six-document20-and-one-tls-address-audit-retention')
 for(const f of manifest.files.filter(x=>!['backend','admin'].includes(x.role)))assert.deepEqual(f,previous.files.find(x=>x.role===f.role))
 assert.equal(hash(resolve(directory,'response-write-audit.json')),manifest.response_write_audit_sha256);const audit=JSON.parse(readFileSync(resolve(directory,'response-write-audit.json')));assert.equal(audit.exit_code,0);const rows=audit.summaries.filter(x=>x.service);assert.deepEqual(rows.map(x=>x.service),['backend','admin'])
 for(const role of ['backend','admin']){const f=manifest.files.find(x=>x.role===role),a=rows.find(x=>x.service===role);assert.equal(f.image_id,a.image_id);assert.equal(f.scan_sha256,a.raw_sha256);assert.equal(a.HIGH,0);assert.equal(a.CRITICAL,0);assert.equal(f.audit_source,'response-write-current-two-image-audit')}
 }else if(manifest.status==='exact-six-document20-and-one-tls-address-audit-retention'){
 assert.equal(manifest.previous_retention_sha256,'ec8cb43a269d2f03b286209302d588e01c2307a3cccebc386e0b9314f76fea6d')
 assert.equal(hash(resolve(directory,'previous-retention.json')),manifest.previous_retention_sha256)
 const previous=JSON.parse(readFileSync(resolve(directory,'previous-retention.json')));assert.equal(previous.status,'exact-current-document20-seven-image-audit-retention')
 for(const f of manifest.files.filter(x=>x.role!=='model-gateway'))assert.deepEqual(f,previous.files.find(x=>x.role===f.role))
 assert.equal(hash(resolve(directory,'gateway-runtime.json')),manifest.gateway_runtime_sha256)
 const current=JSON.parse(readFileSync(resolve(directory,'gateway-runtime.json')));assert.equal(current.exit_code,0);assert.equal(current.audit.HIGH,0);assert.equal(current.audit.CRITICAL,0);assert.deepEqual(current.budget_before,current.budget_after)
 const gateway=manifest.files.find(x=>x.role==='model-gateway');assert.equal(gateway.image_id,current.image_id);assert.equal(gateway.scan_sha256,current.audit.raw_sha256);assert.equal(gateway.audit_source,'tls-address-current-runtime')
 }else if(['exact-six-corpus-v2-and-one-dns-v1-audit-retention','exact-six-corpus-v2-and-one-tls-v1-audit-retention'].includes(manifest.status)){assert.equal(manifest.previous_retention_sha256,'0b04c7b99b588ceeebceba490ec44b9ff7810eca24e952d65ed343aede47ca34');assert.deepEqual(manifest.files.filter(x=>x.audit_source==='corpus-v2-exact-unchanged').map(x=>x.role).sort(),['admin','backend','document-ocr','document-parser','frontend','mysql']);assert.equal(manifest.files.find(x=>x.role==='model-gateway').audit_source,manifest.status.includes('one-tls-v1')?'tls-preparation-v1-actual-current-runtime':'dns-preparation-v1-actual-current-runtime')}else assert.equal(manifest.status,'exact-byte-retention-of-successful-corpus-v2-seven-image-audit');assert.equal(manifest.files.length,7)
 assert.deepEqual(manifest.files.map(x=>x.role).sort(),['admin','backend','document-ocr','document-parser','frontend','model-gateway','mysql'])
 for(const f of manifest.files){assert.equal(manifest.services[f.role].image,f.image_id);assert.match(f.image_id,/^sha256:[a-f0-9]{64}$/);for(const [name,sha]of [[f.archive,f.sha256],[f.inspect,f.inspect_sha256],[f.role+'-scan.json',f.scan_sha256]]){assert.ok(!name.includes('/')&&!name.includes('\\'));assert.equal(hash(resolve(directory,name)),sha,'Accepted image evidence changed: '+f.role)}}
 return manifest
}
const ratio=s=>{assert.match(s,/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/);const [a,e='0']=s.toLowerCase().split('e'),[i,f='']=a.split('.'),n=BigInt(i+f),power=Number(e)-f.length;assert.ok(Math.abs(power)<1024);return power>=0?[n*10n**BigInt(power),1n]:[n,10n**BigInt(-power)]}
export function reconcileCalls(calls,before,after){
 assert.ok(calls.length<=1206);assert.equal(after.limit_units,20000000);assert.equal(after.breached,false)
 let charge=0,unknown=0,tokens=0;const usd=[]
 for(const c of calls){assert.ok(['document','query'].includes(c.purpose));if(c.attempt_state==='settled'){assert.equal(c.status,200);assert.ok(Number.isSafeInteger(c.prompt_tokens)&&c.prompt_tokens>0);const[n,d]=ratio(c.provider_cost_usd);assert.ok(n*100000000n<=BigInt(c.prompt_tokens)*d);assert.equal(BigInt(c.budget_units),(n*10000000n+d-1n)/d);charge+=c.budget_units;tokens+=c.prompt_tokens;usd.push(c.provider_cost_usd)}else if(['sent','unknown'].includes(c.attempt_state))unknown++}
 assert.equal(after.charged-before.charged,charge);assert.equal(after.held-before.held,unknown*4096);assert.ok(after.held>=81920,'Old eight unknown holds must remain')
 return {calls:calls.length,document:calls.filter(x=>x.purpose==='document').length,query:calls.filter(x=>x.purpose==='query').length,prompt_tokens:tokens,new_charged_micro_cny:charge,new_unknown:unknown,old_held_micro_cny:before.held,provider_cost_usd_per_call:usd,budget_valuation_cny_per_usd:10,per_call_rounding:true}
}
export function parseFormalArgs(args){
 assert.ok(Array.isArray(args)&&args.length<=1)
 if(!args.length)return {version:1,paid:true}
 if(args[0]==='--readiness')return {version:1,paid:false}
 const match=/^--(continue|readiness)-v([1-9][0-9]*)$/.exec(args[0]);assert.ok(match)
 const version=Number(match[2]);assert.ok(Number.isSafeInteger(version)&&version>=2&&version<=99)
 return {version,paid:match[1]==='continue'}
}
export function validateQueryOnlyExecution(frozen,meta,paid){
 if(frozen.execution_stage!==undefined)assert.ok(['query-only','source-and-query','policy-republish'].includes(frozen.execution_stage))
 if(frozen.execution_stage==='policy-republish'){assert.equal(paid,false);assert.equal(frozen.maximum_provider_calls,0);assert.equal(meta.policy_republish,true);assert.equal(meta.query_only,false);assert.equal(meta.vector_artifacts,1000);assert.equal(meta.new_policy_id,'01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee');assert.equal(frozen.policy_id,meta.new_policy_id);assert.match(meta.completed_index_version,/^[a-f0-9]{64}$/)}
 const queryOnly=frozen.execution_stage==='query-only';assert.equal(meta.query_only??false,queryOnly)
 if(queryOnly){assert.equal(frozen.maximum_provider_calls,206);assert.equal(meta.vector_artifacts,1000);assert.match(meta.completed_index_version,/^[a-f0-9]{64}$/);assert.match(meta.completed_job_id,/^[1-9][0-9]*$/);if(paid){
  const authorization=frozen.paid_query_authorization
  assert.ok(['user-authorized-new-full-matrix-after-response-write-fix','user-authorized-development-refusal-new-unseen-cohort',retestAuthorization].includes(authorization))
  if(authorization!=='user-authorized-new-full-matrix-after-response-write-fix'){assert.equal(meta.retrieval_policy_id,'01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee');assert.equal(frozen.policy_id,meta.retrieval_policy_id)}
  if(authorization===retestAuthorization)assert.equal(frozen.status,'owner-frozen-formal-execution-v16')
 }}
 return queryOnly
}
export async function main(args=process.argv.slice(2)){
 const {version,paid}=parseFormalArgs(args),contract='docs/contracts/semantic-v1/formal-execution-v'+version+'.json',frozen=JSON.parse(readFileSync(contract));assert.equal(frozen.status,'owner-frozen-formal-execution-v'+version)
 for(const ref of frozen.references)assert.equal(fileSHA(ref.path),ref.sha256,'Frozen execution input changed: '+ref.path)
 const retest=version===16,plan=retest?loadRetestPlan(frozen):loadFormalPlan()
 const queryOnly=validateQueryOnlyExecution(frozen,JSON.parse(readFileSync(resolve(frozen.prepared_directory,'prepared.json'))),paid)
 const prepared=resolve(frozen.prepared_directory),retention=resolve(frozen.retention_directory),images=retest?loadRetestImages(frozen):validateRetention(JSON.parse(readFileSync(retention+'/retention.json')),retention)
 assert.equal(JSON.parse(readFileSync(prepared+'/prepared.json')).checkpoint.sha256,fileSHA(prepared+'/private/prepared9.sql'))
 mkdirSync(home,{recursive:true,mode:0o700});const release=acquireLock(home+'/run.lock'),suffix=randomBytes(6).toString('hex'),artifacts=home+'/campus-formal-'+suffix,id='campus-wiring-'+suffix,directory=resolve('output/identity-wiring',id)
 mkdirSync(artifacts,{mode:0o700});mkdirSync(directory,{recursive:true,mode:0o700})
 const r={exit_code:1,time:new Date().toISOString(),paid,artifacts,project_id:id,steps:[],cleanup:[],accepted_image_audit_reused:true,new_image_builds:0,new_image_scans:0},budget=new ProjectBudget(),secrets=[],loaded=[],controller=new AbortController()
 if(retest)r.accepted_same_round_audit=images.files.map(({role,image_id})=>({role,image_id}))
 const cancel=()=>controller.abort();process.on('SIGINT',cancel);process.on('SIGTERM',cancel)
 const inspect=args=>spawnSync('docker',args,{encoding:'utf8',timeout:60000,maxBuffer:4<<20,windowsHide:true})
 const run=(label,args,options={})=>{const v=inspect(args);r.steps.push({label,exit_code:v.status});assert.equal(v.status,0,label+' failed; sensitive command output omitted');return v.stdout}
 let privateBefore;const privateState=()=>['backend.env','gateway.env'].map(n=>fileSHA(resolve('output/model-gateway/runtime',n)))
 const cleanupModels=()=>{for(const name of ['model-backend.env','model-gateway.env']){const p=directory+'/'+name;if(existsSync(p))unlinkSync(p)}}
 const claim=home+(paid?'/claim-v'+version+'.json':'/claim-readiness-'+suffix+'.json')
 try{
  r.source_before=runtimeSource();r.budget_before=budget.status();assert.deepEqual(r.budget_before,frozen.budget_before)
  if(retest)assert.ok(!r.budget_before.breached&&r.budget_before.available>=206*4096)
  if(paid){privateBefore=privateState();const ready=JSON.parse(readFileSync(home+'/readiness-results'+(version>=2?'-v'+version:'')+'.json'));assert.equal(ready.exit_code,0);assert.equal(ready.contract_sha256,fileSHA(contract));assert.equal(ready.provider_calls,0);writeFileSync(home+'/attempt-v'+version+'.json',JSON.stringify({parent_pid:process.pid,time:r.time,contract_sha256:fileSHA(contract),maximum_provider_calls:frozen.maximum_provider_calls,budget_before:r.budget_before})+'\n',{flag:'wx',mode:0o600})}
  for(const f of images.files){
   if(retest){
    const actual=JSON.parse(run('verify current audited '+f.role+' ID/layers',['image','inspect','--format','{{json .RootFS}}',f.image_id]))
    assert.deepEqual(actual.Layers,f.layers)
    continue
   }
   const saved=JSON.parse(readFileSync(retention+'/'+f.inspect))[0],scan=JSON.parse(readFileSync(retention+'/'+f.role+'-scan.json'));assert.equal(saved.Id,f.image_id)
   assert.ok((scan.Results??[]).every(v=>(v.Vulnerabilities??[]).every(x=>!['HIGH','CRITICAL'].includes(x.Severity))))
   if(inspect(['image','inspect',f.image_id]).status!==0){
    const tar=spawnSync('python',['-c',"import tarfile,json,sys; t=tarfile.open(sys.argv[1]); m=json.load(t.extractfile('manifest.json')); assert len(m)==1 and not m[0].get('RepoTags'); print('untagged exact-ID archive')",retention+'/'+f.archive],{encoding:'utf8',timeout:30000});assert.equal(tar.status,0,'Image import must not overwrite existing tags')
    run('load accepted exact '+f.role,['image','load','--input',retention+'/'+f.archive]);loaded.push(f.image_id)
   }
   const actual=JSON.parse(run('verify accepted '+f.role+' ID/layers',['image','inspect',f.image_id]))[0];assert.equal(actual.Id,f.image_id);assert.deepEqual(actual.RootFS.Layers,saved.RootFS.Layers)
  }
  if(paid){for(const [source,name]of [['backend.env','model-backend.env'],['gateway.env','model-gateway.env']])copyFileSync(resolve('output/model-gateway/runtime',source),directory+'/'+name)}
  else prepareSemanticWiringFixture({id,directory,run,secrets})
  const config={root:process.cwd(),project_id:id,prepared_directory:prepared,model_private_directory:directory,artifacts,real_provider:paid,services:images.services,plan,claim,version,execution_stage:frozen.execution_stage??'source-and-query',query_replay_authorization:frozen.paid_query_authorization??null,maximum_provider_calls:frozen.maximum_provider_calls}
  writeFileSync(claim,JSON.stringify({parent_pid:process.pid,phase:'audited-formal-runtime',maximum_provider_calls:paid?frozen.maximum_provider_calls:0,prepared_sha256:fileSHA(prepared+'/prepared.json')})+'\n',{flag:'wx',mode:0o600});writeFileSync(artifacts+'/config.json',JSON.stringify(config)+'\n',{flag:'wx',mode:0o600})
  r.stage=await runStage({name:paid?'actual formal C3':'zero-provider formal readiness',command:'python',args:['-X','utf8','-B','scripts/verify_semantic_formal.py',artifacts+'/config.json'],timeoutMs:paid?9000000:240000},{signal:controller.signal,onStart:console.log})
  const proof=JSON.parse(readFileSync(artifacts+'/results.json'));r.child_exit=proof.exit_code
  const calls=(proof.gateway_jsonl??'').split(/\r?\n/).filter(Boolean).map(x=>JSON.parse(x)).filter(x=>x.event==='request_complete'&&x.operation==='embeddings');r.budget_after=budget.status();r.accounting=reconcileCalls(calls,r.budget_before,r.budget_after);assert.ok(calls.length<=frozen.maximum_provider_calls);if(paid&&proof.error)throw new Error(proof.error)
  if(!paid){verifySemanticWiringBudget({id,directory,run,evidence:r.steps});assert.equal(calls.length,0);r.provider_calls=0;assert.equal(proof.readiness_passed,true)}
  else{
   const semantic=proof.http.filter(x=>x.path.startsWith('/api/v1/document-search?')&&[200,429,503,504].includes(x.status)&&new URL(x.path,'https://campus.test').searchParams.get('mode')!=='keyword').map(x=>({...x,path:'/api/v1/document-search'}))
   r.numeric_observations=reviewBrowserObservations({responses:semantic},(proof.backend_jsonl??'').split(/\r?\n/).filter(Boolean).map(x=>JSON.parse(x)))
   const responses=proof.http.filter(x=>x.body!==undefined&&x.body!==null&&!x.path.includes('/auth/')).map(x=>({...x,path:new URL(x.path,'https://campus.test').pathname}));r.response_contracts=await validateSchema8Responses({responses})
   assert.equal(calls.filter(x=>x.purpose==='document').length,1000-JSON.parse(readFileSync(prepared+'/prepared.json')).vector_artifacts);assert.equal(calls.filter(x=>x.purpose==='query').length,206);assert.ok(calls.every(x=>x.status===200&&x.attempt_state==='settled'))
   assert.equal(proof.formal_queries_sent,200);assert.equal(proof.source_job_posts,queryOnly?0:1);if(queryOnly){assert.equal(proof.source_reused_without_rebuild,true);assert.equal(JSON.parse(readFileSync(prepared+'/prepared.json')).vector_artifacts,1000)};assert.equal(proof.restored_sources_rechecked,1000)
  }
  assert.equal(r.stage.exitCode,0);assert.equal(proof.exit_code,0);r.exit_code=0
 }catch(e){r.error=e.message;console.error(e.message)}finally{
  // Python owns normal teardown; this fallback also covers a killed child.
  try{if(existsSync(directory+'/compose.env')&&existsSync(directory+'/override.json'))run('final own-project cleanup',['compose','--project-name',id,'--project-directory',process.cwd(),'--env-file',directory+'/compose.env','--file','compose.yaml','--file',directory+'/override.json','--profile','tools','down','--volumes','--timeout','15']);const found=inspect(['network','inspect',id]);if(found.status===0){assert.equal(JSON.parse(found.stdout)[0].Labels['campus.formal.runtime'],id);run('final own-proxy cleanup',['network','rm',id])}if(!paid)cleanupSemanticWiringFixture({id,directory,run,inspect});cleanupModels();r.cleanup.push({owned_runtime:true,ok:true})}catch(e){r.cleanup.push({owned_runtime:true,ok:false});r.exit_code=1;r.cleanup_error=e.message}
  for(const image of loaded){const v=inspect(['image','rm',image]);r.cleanup.push({newly_loaded_image:image,ok:v.status===0});if(v.status!==0)r.exit_code=1}
  try{r.source_after=runtimeSource();assert.deepEqual(r.source_after,r.source_before);r.source_unchanged=true;if(paid){assert.deepEqual(privateState(),privateBefore);r.private_configuration_unchanged=true}r.budget_after=budget.status();if(!paid)assert.deepEqual(r.budget_after,r.budget_before)}catch(e){r.final_error=e.message;r.exit_code=1}
  r.contract_sha256=fileSHA(contract);r.finished_at=new Date().toISOString();writeFileSync(artifacts+'/controller.json',JSON.stringify(r,null,2)+'\n');writeFileSync(home+(paid?'/results-v'+version+'.json':'/readiness-results'+(version>=2?'-v'+version:'')+'.json'),JSON.stringify(r,null,2)+'\n');release();process.off('SIGINT',cancel);process.off('SIGTERM',cancel)
 }
 console.log('Formal '+(paid?'paid':'free readiness')+' exit '+r.exit_code);return r
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=(await main()).exit_code
