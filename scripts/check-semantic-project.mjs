import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,mkdirSync,readFileSync,writeFileSync,existsSync,unlinkSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {parseEnv} from 'node:util'
import {verificationSubnets} from './verification-subnets.mjs'
import {ProjectBudget,projectVolume} from './model-budget-project.mjs'
import {loadSemanticContracts} from './semantic-contract.mjs'
import {validateUnsentProjectPredecessor} from './semantic-project-predecessor.mjs'
import {validateCanceledProjectPredecessor} from './semantic-project-canceled-predecessor.mjs'

const unsentContinuation=process.argv.length===3&&process.argv[2]==='--continue-unsent-v1'
const pooledContinuation=process.argv.length===3&&process.argv[2]==='--transport-pool-v3'
const queryConnection=process.argv.length===3&&process.argv[2]==='--query-connection-v5'
const queryWait=process.argv.length===3&&process.argv[2]==='--query-wait-v4'||queryConnection
const continuation=unsentContinuation||pooledContinuation
assert.ok(process.argv.length===2||continuation||queryWait)
const version=queryConnection?5:queryWait?4:pooledContinuation?3:unsentContinuation?2:1
const parent=resolve('output/semantic-project'),marker=parent+'/attempt-v'+version+'.json'
mkdirSync(parent,{recursive:true});assert.ok(!existsSync(marker),'Bounded native smoke is single-use; inspect its existing result instead of retrying')
const planPath='docs/contracts/semantic-v1/project-smoke-v'+version+'.json',plan=JSON.parse(readFileSync(planPath));assert.equal(plan.maximum_provider_attempts,3)
let predecessor
if(continuation){
 assert.equal(plan.predecessor_report,pooledContinuation?'output/semantic-project/campus-semantic-project-c909ca9f1574/results.json':'output/semantic-project/campus-semantic-project-e80e1b2fdc3e/results.json')
 const raw=readFileSync(plan.predecessor_report);assert.equal(createHash('sha256').update(raw).digest('hex'),plan.predecessor_report_sha256)
 predecessor=JSON.parse(raw)
 const previousMarker=JSON.parse(readFileSync(parent+'/attempt-v'+(version-1)+'.json'))
 if(pooledContinuation)validateCanceledProjectPredecessor(predecessor,previousMarker)
 else validateUnsentProjectPredecessor(predecessor,previousMarker)
}
const id='campus-semantic-project-'+randomBytes(6).toString('hex'),dir=parent+'/'+id,db=id+'-mysql',gateway=id+'-gateway',client=id+'-client',tag=id+':mysql'
const networks={data:id+'-data',model:id+'-model',egress:id+'-egress'},label='campus.semantic.project'
for(const name of ['backend','fixtures','evidence'])mkdirSync(dir+'/'+name,{recursive:true})
const tc=JSON.parse(readFileSync('scripts/toolchain.json'))
const proofPath=queryWait?'reports/changes/04E/model-gateway-runtime-v5/evidence-manifest.json':pooledContinuation?'reports/changes/04E/model-gateway-runtime-v3/evidence-manifest.json':'reports/changes/04E/model-gateway-runtime-v2/evidence-manifest.json'
const proof=JSON.parse(readFileSync(proofPath))
assert.equal(proof.audit.HIGH,0);assert.equal(proof.audit.CRITICAL,0);assert.equal(proof.exit_code,0)
if(pooledContinuation){
 assert.equal(plan.image_proof,proofPath)
 for(const[path,hash]of [[proofPath,plan.image_proof_sha256],[plan.transport_contract,plan.transport_contract_sha256],[plan.transport_preflight,plan.transport_preflight_sha256]])assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),hash)
 const preflight=JSON.parse(readFileSync(plan.transport_preflight));assert.equal(preflight.exit_code,0);assert.equal(preflight.image_id,proof.image_id)
 for(const file of proof.context_sources)assert.equal(createHash('sha256').update(readFileSync(file.path)).digest('hex'),file.sha256,'Current gateway source differs from audited transport candidate')
}
if(queryWait){
 assert.equal(plan.authorization,'docs/contracts/semantic-v1/query-latency-v2.json')
 assert.equal(createHash('sha256').update(readFileSync(plan.authorization)).digest('hex'),plan.authorization_sha256)
 const approved=JSON.parse(readFileSync(plan.authorization));assert.equal(approved.status,'user-authorized-query-wait-v2');assert.equal(approved.budgets_ms.query_model,5000);assert.equal(approved.budgets_ms.public_semantic_search,6000)
 assert.equal(plan.image_proof,proofPath);assert.equal(createHash('sha256').update(readFileSync(proofPath)).digest('hex'),plan.image_proof_sha256)
 for(const file of proof.context_sources)assert.equal(createHash('sha256').update(readFileSync(file.path)).digest('hex'),file.sha256,'Query wait gateway differs from its exact audited image')
 if(queryConnection){
  assert.equal(plan.preceding_result,'output/semantic-project/campus-semantic-project-f6e811aea153/results.json')
  assert.equal(createHash('sha256').update(readFileSync(plan.preceding_result)).digest('hex'),plan.preceding_result_sha256)
  const prior=JSON.parse(readFileSync(plan.preceding_result));assert.equal(prior.exit_code,1);assert.equal(prior.actual_model_requests.length,2);assert.ok(prior.actual_model_requests.every(r=>r.attempt_state==='settled'))
  assert.deepEqual(prior.budget_after,plan.budget_before);assert.equal(prior.source_unchanged,true);assert.equal(prior.private_configuration_unchanged,true)
 }
}
const gatewayEnv=resolve('output/model-gateway/runtime/gateway.env'),backendEnv=resolve('output/model-gateway/runtime/backend.env')
const gv=parseEnv(readFileSync(gatewayEnv,'utf8')),bv=parseEnv(readFileSync(backendEnv,'utf8'))
assert.deepEqual(Object.keys(bv).sort(),['MODEL_GATEWAY_TOKEN','MODEL_GATEWAY_URL']);assert.equal(bv.MODEL_GATEWAY_URL,'http://model-gateway:8093');assert.equal(bv.MODEL_GATEWAY_TOKEN,gv.MODEL_GATEWAY_TOKEN)
assert.equal(Object.keys(gv).length,7)
const secrets=['MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_BUDGET_EXPECTED_IDENTITY'].map(k=>gv[k]);assert.ok(secrets.every(v=>typeof v==='string'&&v.length>=32))
const clean=s=>secrets.reduce((out,value)=>out.replaceAll(value,'<private>'),s??'')
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),privateBefore=[gatewayEnv,backendEnv].map(path=>({path,sha256:sha(path)}))
const report={exit_code:1,scope:'single-use real provider smoke through current default Go app/verified SQL and exact audited gateway; synthetic parser/self-authored source, not default Nginx/browser or C3',run_id:id,image_id:proof.image_id,plan_sha256:sha(planPath),results:[],cleanup:[]}
const docker=(args,timeout=30000)=>spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:8<<20})
function run(name,args,timeout){const r=docker(args,timeout);report.results.push({label:name,exit_code:r.status});writeFileSync(dir+'/'+report.results.length+'.txt',clean((r.stdout??'')+(r.stderr??'')));assert.equal(r.status,0,name);return r.stdout.trim()}
const budget=new ProjectBudget(),sources=[]
const base=['--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--memory-swap','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m',
 '--mount',`type=bind,source=${dir}/backend,target=/src,readonly`,'--mount',`type=bind,source=${dir}/fixtures,target=/fixtures`,'--mount',`type=bind,source=${dir}/evidence,target=/evidence`,
 '-v','campus-claw-plus-go-modules:/go/pkg/mod','-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src']
let attempted=false
try{
 report.budget_before=budget.status();assert.equal(report.budget_before.limit_units,20000000);assert.equal(report.budget_before.breached,false);assert.ok(report.budget_before.available>=3*4096)
 if(queryWait)assert.deepEqual(report.budget_before,plan.budget_before)
 if(continuation){
  assert.deepEqual(report.budget_before,predecessor.budget_after)
  for(const name of [predecessor.run_id+'-client',predecessor.run_id+'-gateway',predecessor.run_id+'-mysql'])assert.equal(run('verify previous unsent container is absent',['container','ls','-a','--filter','name=^/'+name+'$','--format','{{.ID}}']),'')
 }
 const binding=budget.projectBinding();budget.verifyVolume(binding)
 const expected=Object.fromEntries(['version','application','scope','volume','nonce','identity','currency','limit_units'].map(k=>[k,binding[k]]))
 const projection=docker(['volume','inspect','campusclaw-model-runtime-binding-v1']);assert.equal(projection.status,0)
 assert.deepEqual(JSON.parse(projection.stdout)[0].Labels,{'campus.gateway.application':'campus-claw-plus','campus.gateway.purpose':'runtime-binding-v1','campus.gateway.binding-sha256':createHash('sha256').update(JSON.stringify(expected)).digest('hex')})
 const list=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'});assert.equal(list.status,0)
 for(const path of [...new Set(list.stdout.split('\0').filter(p=>p&&existsSync(p)))]){const out=dir+'/'+path;mkdirSync(dirname(out),{recursive:true});copyFileSync(path,out);sources.push({path,sha256:sha(path)})}
 copyFileSync('document-parser/testdata/ocr-v1/pdf/development-positive.pdf',dir+'/fixtures/development-positive.pdf')
 run('compile native bounded case without executing any test',['run','--rm','--network','none',...base,tc.goImage,'go','test','-tags=semanticruntime,semanticproject','-run=^$','./internal/integration/semanticruntime'],60000)
 run('generate disposable SQL TLS/credentials',['run','--rm','--network','none',...base,tc.goImage,'go','run','./internal/integration/fixture','/fixtures'],60000)
 const values=parseEnv(readFileSync(dir+'/fixtures/test.env','utf8'));secrets.push(readFileSync(dir+'/fixtures/root-password','utf8'),...Object.values(values))
 run('build owned current MySQL',['build','--label',label+'='+id,'-t',tag,'deploy/identity/mysql'],180000)
 if(docker(['image','inspect',proof.image_id]).status!==0){const archive=resolve(proof.retained_local_image_tar.path);assert.equal(sha(archive),proof.retained_local_image_tar.sha256);run('load exact retained audited gateway',['image','load','--input',archive],60000)}
 assert.equal(run('verify exact audited gateway identity',['image','inspect','--format','{{.Id}}',proof.image_id]),proof.image_id)
 const ids=run('inventory network IDs',['network','ls','-q']).split(/\s+/),ranges=run('inventory network ranges',['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...ids])
 const subnets=verificationSubnets([...ranges.matchAll(/(\d+\.\d+\.\d+\.\d+)\/(\d+)/g)].map(m=>m[0]),3)
 for(const [n,[kind,name]]of Object.entries(networks).entries())run('create owned '+kind+' network',['network','create',...(kind==='egress'?[]:['--internal']),'--subnet',subnets[n],'--label',label+'='+id,name])
 if(continuation){
  const dns=id+'-dns-preflight'
  const code="import sys,time,json;sys.path.insert(0,'/app');import google_embeddings as g;t=time.monotonic();a=g.resolve(t+2);print(json.dumps({'ready':True,'public_a_records':len(a),'duration_ms':round((time.monotonic()-t)*1000)}))"
  run('create unpaid DNS-only preflight',['create','--name',dns,'--label',label+'='+id,'--network',networks.model,'--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--entrypoint','python',proof.image_id,'-I','-B','-c',code])
  run('connect only unpaid preflight to fixed egress',['network','connect',networks.egress,dns])
  const result=JSON.parse(run('unpaid trusted DNS check before starting model gateway',['start','-a',dns],10000));assert.equal(result.ready,true);report.unpaid_dns_preflight=result
  run('remove owned DNS preflight',['rm',dns])
 }
 run('start owned TLS SQL',['run','-d','--name',db,'--label',label+'='+id,'--network',networks.data,'--network-alias','mysql','--memory','1g','--memory-swap','1g','--cpus','1',
  '--tmpfs','/var/lib/mysql','--tmpfs','/run/mysql-tls','--tmpfs','/docker-entrypoint-initdb.d','--mount',`type=bind,source=${dir}/fixtures,target=/input,readonly`,
  '--mount',`type=bind,source=${resolve('deploy/identity/mysql-entrypoint.sh')},target=/wiring/mysql-entrypoint.sh,readonly`,'-e','MYSQL_ROOT_PASSWORD_FILE=/input/root-password','--entrypoint','/bin/sh',tag,'/wiring/mysql-entrypoint.sh','mysqld','--require-secure-transport=ON','--ssl-ca=/run/mysql-tls/ca.pem','--ssl-cert=/run/mysql-tls/server.pem','--ssl-key=/run/mysql-tls/server.key'])
 let ready=false;for(let n=0;n<120;n++){const r=docker(['exec',db,'mysql','--defaults-extra-file=/input/backup-client.cnf','--batch','--skip-column-names','-e',"SELECT COUNT(*) FROM information_schema.schemata WHERE schema_name='idf_test_64'"],2000);if(r.status===0&&r.stdout.trim()==='1'){ready=true;break}await new Promise(r=>setTimeout(r,500))};assert.ok(ready,'Owned SQL startup failed')
 run('create exact audited native gateway',['create','--name',gateway,'--label',label+'='+id,'--network',networks.model,'--network-alias','model-gateway','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--env-file',gatewayEnv,
  '--mount',`type=volume,source=${projectVolume},target=/ledger,volume-nocopy`,'--mount','type=volume,source=campusclaw-model-runtime-binding-v1,target=/run/model-budget,readonly,volume-nocopy',proof.image_id])
 run('connect only gateway to provider egress',['network','connect',networks.egress,gateway]);run('start actual gateway without model probe',['start',gateway])
 ready=false;for(let n=0;n<30;n++){if(docker(['exec',gateway,'python','-I','-B','/app/gateway_main.py','--probe']).status===0){ready=true;break}await new Promise(r=>setTimeout(r,250))};assert.ok(ready,'Gateway health refused')
 run('create backend-only caller',['create','--name',client,'--label',label+'='+id,'--network',networks.data,'--network-alias','document-parser','--network-alias','document-ocr',...base,
  '--env-file',backendEnv,'-e','SEMANTIC_PROJECT_SMOKE=project-smoke-v'+version,tc.goImage,'go','test','-count=1','-tags=semanticruntime,semanticproject','-run=^TestSemanticProjectNativeBoundedPipeline$','-timeout=40s','-v','./internal/integration/semanticruntime'])
 run('connect backend caller to private model RPC',['network','connect',networks.model,client])
 for(const [name,wanted]of [[gateway,[networks.model,networks.egress]],[client,[networks.data,networks.model]],[db,[networks.data]]]){
  const info=JSON.parse(run('inspect own network-only boundary',['inspect','--format','{"networks":{{json .NetworkSettings.Networks}},"ports":{{json .HostConfig.PortBindings}}}',name]))
  assert.deepEqual(Object.keys(info.networks).sort(),wanted.sort());assert.equal(Object.keys(info.ports??{}).length,0)
 }
 report.network_isolation={backend_public_network:false,gateway_sql_network:false,host_ports:0,metadata_readonly:true}
 writeFileSync(marker,JSON.stringify({version,run_id:id,plan_sha256:report.plan_sha256,budget_before:report.budget_before,maximum_provider_attempts:3})+'\n',{flag:'wx',mode:0o600});attempted=true
 run('single bounded real model pipeline',['start','-a',client],60000)
 const evidence=JSON.parse(readFileSync(dir+'/evidence/semantic-runtime-project.json'));assert.equal(evidence.metadata.completed,true);assert.equal(evidence.metadata.document_artifacts,1);assert.equal(evidence.metadata.query_requests,2)
 const contracts=await loadSemanticContracts();let responses=0
 for(const r of evidence.responses){const validate=contracts.public.response(r.path,r.method,r.status);assert.ok(validate(r.body),JSON.stringify(validate.errors));responses++}
 report.validated_responses=responses;report.completed=true;report.exit_code=0
}catch(e){report.error=clean(e.stack??e.message);console.error(report.error)}finally{
 if(attempted){
  try{
   run('gracefully stop actual gateway after bounded run',['stop','--time','15',gateway],20000)
   const state=JSON.parse(run('verify actual gateway terminal state',['inspect','--format','{{json .State}}',gateway]));assert.equal(state.ExitCode,0);assert.equal(state.OOMKilled,false)
   const r=docker(['logs',gateway]);assert.equal(r.status,0);const raw=(r.stdout??'')+(r.stderr??'');assert.ok(secrets.every(v=>!raw.includes(v)));writeFileSync(dir+'/gateway-logs.txt',raw)
   const requests=raw.split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)).filter(r=>r.event==='request_complete'&&r.operation==='embeddings')
   report.actual_model_requests=requests;assert.ok(requests.length<=3,'Bounded smoke exceeded its maximum')
   report.budget_after=budget.status();assert.equal(report.budget_after.limit_units,20000000);assert.ok(report.budget_after.charged>=report.budget_before.charged);assert.ok(report.budget_after.held>=report.budget_before.held)
   if(report.completed){assert.equal(requests.length,3);assert.deepEqual(requests.map(r=>r.purpose),['document','query','query']);assert.ok(requests.every(r=>r.status===200&&r.attempt_state==='settled'&&Number.isInteger(r.prompt_tokens)));assert.equal(report.budget_after.charged-report.budget_before.charged,requests.reduce((n,r)=>n+r.budget_units,0))}
  }catch(e){report.exit_code=1;report.finalization_error=clean(e.message)}
 }
 for(const name of [client,gateway,db,id+'-dns-preflight']){
  const found=docker(['inspect','--format','{{index .Config.Labels "'+label+'"}}',name]);if(found.status!==0)continue
  if(found.stdout.trim()!==id){report.exit_code=1;continue}
  const removed=docker(['rm','-f',name]);report.cleanup.push({resource:name,exit_code:removed.status});if(removed.status!==0)report.exit_code=1
 }
 for(const [kind,name]of [...Object.values(networks).map(n=>['network',n]),['image',tag]]){
  const found=docker([kind,'inspect','--format',kind==='image'?'{{index .Config.Labels "'+label+'"}}':'{{index .Labels "'+label+'"}}',name]);if(found.status!==0)continue
  if(found.stdout.trim()!==id){report.exit_code=1;continue}
  const removed=docker([kind,'rm',name]);report.cleanup.push({resource:name,exit_code:removed.status});if(removed.status!==0)report.exit_code=1
 }
 for(const name of ['test.env','root-password','backup-client.cnf','initialize.sql','server.key','https.key']){const path=dir+'/fixtures/'+name;if(existsSync(path))unlinkSync(path)}
 report.source_unchanged=sources.every(s=>sha(s.path)===s.sha256);report.sources=sources
 report.private_configuration_unchanged=privateBefore.every(s=>sha(s.path)===s.sha256)
 if(!report.source_unchanged||!report.private_configuration_unchanged)report.exit_code=1
 writeFileSync(dir+'/results.json',JSON.stringify(report,null,2)+'\n');writeFileSync(parent+'/latest.json',JSON.stringify({directory:dir,exit_code:report.exit_code})+'\n')
}
console.log('Bounded native semantic project exit '+report.exit_code+': '+dir);process.exitCode=report.exit_code
