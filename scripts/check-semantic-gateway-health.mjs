import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{copyFileSync,mkdirSync,readFileSync,writeFileSync,existsSync}from'node:fs'
import{dirname,resolve}from'node:path'
import{randomBytes,createHash}from'node:crypto'
import{verificationSubnets}from'./verification-subnets.mjs'

assert.equal(process.argv.length,2)
const root=resolve('.'),id='campus-semantic-health-'+randomBytes(6).toString('hex'),folder=resolve('output/semantic-gateway-health/'+id),network=id+'-rpc',gateway=id+'-gateway',client=id+'-client'
mkdirSync(folder+'/backend',{recursive:true})
const proof=JSON.parse(readFileSync('reports/changes/04E/model-gateway-runtime-v2/evidence-manifest.json')),tc=JSON.parse(readFileSync('scripts/toolchain.json'))
assert.equal(proof.exit_code,0);assert.equal(proof.audit.HIGH,0);assert.equal(proof.audit.CRITICAL,0)
const gatewayEnv=resolve('output/model-gateway/runtime/gateway.env'),backendEnv=resolve('output/model-gateway/runtime/backend.env')
const parse=path=>Object.fromEntries(readFileSync(path,'utf8').trim().split('\n').map(line=>{const n=line.indexOf('=');assert.ok(n>0);return[line.slice(0,n),line.slice(n+1)]}))
const gatewayValues=parse(gatewayEnv),backendValues=parse(backendEnv)
assert.deepEqual(Object.keys(backendValues).sort(),['MODEL_GATEWAY_TOKEN','MODEL_GATEWAY_URL']);assert.equal(backendValues.MODEL_GATEWAY_URL,'http://model-gateway:8093');assert.equal(backendValues.MODEL_GATEWAY_TOKEN,gatewayValues.MODEL_GATEWAY_TOKEN)
const secrets=['MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_BUDGET_EXPECTED_IDENTITY'].map(k=>gatewayValues[k]);assert.ok(secrets.every(v=>typeof v==='string'&&v.length>=16))
const clean=text=>secrets.reduce((s,v)=>s.replaceAll(v,'<redacted>'),text??'')
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex'),privateBefore=[gatewayEnv,backendEnv].map(path=>({path,sha256:sha(path)}))
const report={exit_code:1,scope:'actual Go fixed RPC adapter to exact previously audited Python image; health/auth only, no model dispatch/default activation',image_id:proof.image_id,results:[],cleanup:[]}
function docker(args,timeout=30000){return spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:8<<20})}
function run(label,args,timeout){const r=docker(args,timeout);report.results.push({label,exit_code:r.status});writeFileSync(folder+'/'+report.results.length+'.txt',clean((r.stdout??'')+(r.stderr??'')));assert.equal(r.status,0,label);return r.stdout.trim()}
function budget(){const r=spawnSync(process.execPath,['scripts/model-budget.mjs','status'],{encoding:'utf8',timeout:30000});assert.equal(r.status,0);return JSON.parse(r.stdout)}
let sources=[]
try{
 report.budget_before=budget()
 const list=spawnSync('git',['ls-files','-z','-co','--exclude-standard','--','backend'],{encoding:'utf8'});assert.equal(list.status,0)
 sources=[...new Set(list.stdout.split('\0').filter(p=>p&&existsSync(p)))].map(path=>({path,sha256:sha(path)}))
 for(const {path}of sources){const target=folder+'/'+path;mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target)}
 const test=`package semanticclient
import("context";"crypto/rand";"encoding/hex";"os";"testing")
func TestActualPythonGatewayHealth(t *testing.T){
 for _,key:=range []string{"MODEL_SERVICE_EMBEDDING_API_KEY","MODEL_BUDGET_EXPECTED_IDENTITY","MODEL_SERVICE_CHAT_API_KEY"}{if os.Getenv(key)!=""{t.Fatal("backend received gateway-only configuration")}}
 c,e:=New(os.Getenv("MODEL_GATEWAY_URL"),os.Getenv("MODEL_GATEWAY_TOKEN"));if e!=nil{t.Fatal("private configuration refused")};defer c.Close()
 if !c.Healthy(context.Background()){t.Fatal("actual Python gateway health unavailable")}
 var wrong [32]byte;if _,e=rand.Read(wrong[:]);e!=nil{t.Fatal("test nonce unavailable")}
 denied,e:=New(Origin,hex.EncodeToString(wrong[:]));if e!=nil{t.Fatal("negative fixture refused")};defer denied.Close()
 if denied.Healthy(context.Background()){t.Fatal("incorrect internal authentication accepted")}
 if !c.Healthy(context.Background()){t.Fatal("health unavailable after rejected authentication")}
}
`
 writeFileSync(folder+'/backend/internal/semanticclient/live_health_test.go',test)
 if(docker(['image','inspect',proof.image_id]).status!==0){const tar=resolve(proof.retained_local_image_tar.path);assert.ok(tar.startsWith(resolve('output/model-gateway-runtime')+'/')||tar.startsWith(resolve('output/model-gateway-runtime')+'\\'));assert.equal(sha(tar),proof.retained_local_image_tar.sha256);run('load exact retained audited image',['image','load','--input',tar],60000)}
 assert.equal(run('verify exact image',['image','inspect','--format','{{.Id}}',proof.image_id]),proof.image_id)
 const ids=run('list network allocations',['network','ls','--format','{{.ID}}']).split('\n').filter(Boolean)
 const occupied=ids.length?JSON.parse(run('inspect only network allocations',['network','inspect',...ids])).flatMap(n=>(n.IPAM?.Config??[]).map(c=>c.Subnet).filter(s=>s&&!s.includes(':'))):[]
 const [subnet]=verificationSubnets(occupied,1)
 run('create owned internal RPC network',['network','create','--internal','--subnet',subnet,'--label','campus.semantic.health='+id,network])
 run('start audited gateway without external egress',['run','-d','--name',gateway,'--label','campus.semantic.health='+id,'--network',network,'--network-alias','model-gateway','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--env-file',gatewayEnv,'--mount','type=volume,source=campusclaw-model-budget-v1,target=/ledger,volume-nocopy','--mount','type=volume,source=campusclaw-model-runtime-binding-v1,target=/run/model-budget,readonly,volume-nocopy',proof.image_id])
 let ready=false;for(let i=0;i<30;i++){if(docker(['exec',gateway,'python','-I','-B','/app/gateway_main.py','--probe']).status===0){ready=true;break}await new Promise(r=>setTimeout(r,250))};assert.ok(ready)
 run('actual Go RPC health and wrong-token rejection',['run','--rm','--name',client,'--label','campus.semantic.health='+id,'--network',network,'--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','512m','--cpus','1','--pids-limit','128','--tmpfs','/tmp:rw,exec,nosuid,size=128m','--env-file',backendEnv,'--mount',`type=bind,source=${folder}/backend,target=/src,readonly`,'-v','campus-claw-plus-go-cache:/root/.cache/go-build','-w','/src',tc.goImage,'go','test','-count=1','-timeout=15s','-v','-run','^TestActualPythonGatewayHealth$','./internal/semanticclient'],60000)
 const live=JSON.parse(run('inspect actual gateway isolation',['inspect','--format','{"image":{{json .Image}},"networks":{{json .NetworkSettings.Networks}},"ports":{{json .HostConfig.PortBindings}},"mounts":{{json .Mounts}}}',gateway]))
 assert.equal(live.image,proof.image_id);assert.deepEqual(Object.keys(live.networks),[network]);assert.equal(Object.keys(live.ports??{}).length,0);assert.equal(live.mounts.filter(m=>m.Name==='campusclaw-model-runtime-binding-v1')[0].RW,false);report.isolation={internal_network:network,ports:0,backend_has_model_credentials:false,metadata_readonly:true}
 run('stop real gateway',['stop','--time','15',gateway],20000)
 const state=JSON.parse(run('terminal state',['inspect','--format','{{json .State}}',gateway]));assert.equal(state.ExitCode,0);assert.equal(state.OOMKilled,false);assert.equal(state.Running,false);report.process={exit_code:0,oom_killed:false}
 const log=docker(['logs',gateway]);assert.equal(log.status,0);const logs=(log.stdout??'')+(log.stderr??'');assert.ok(secrets.every(v=>!logs.includes(v)));writeFileSync(folder+'/gateway-logs.txt',logs);report.private_values_absent=true
 report.budget_after=budget();assert.deepEqual(report.budget_after,report.budget_before);report.model_calls=0
 assert.ok(privateBefore.every(f=>sha(f.path)===f.sha256));report.private_configuration_unchanged=true
 assert.ok(sources.every(f=>sha(f.path)===f.sha256));report.sources=sources;report.source_unchanged=true;report.exit_code=0
}catch(e){report.error=clean(e.message);console.error(report.error)}finally{
 for(const name of [client,gateway]){const r=docker(['inspect','--format','{{index .Config.Labels "campus.semantic.health"}}',name]);if(r.status!==0){report.cleanup.push({resource:name,absent:true});continue};if(r.stdout.trim()!==id){report.exit_code=1;report.cleanup.push({resource:name,owner_mismatch:true});continue};const removed=docker(['rm','-f',name]);report.cleanup.push({resource:name,status:removed.status});if(removed.status!==0)report.exit_code=1}
 const n=docker(['network','inspect','--format','{{index .Labels "campus.semantic.health"}}',network]);if(n.status===0){if(n.stdout.trim()!==id)report.exit_code=1;else{const removed=docker(['network','rm',network]);report.cleanup.push({resource:network,status:removed.status});if(removed.status!==0)report.exit_code=1}}
 writeFileSync(folder+'/results.json',JSON.stringify(report,null,2)+'\n')
}
console.log('Actual semantic gateway health exit '+report.exit_code+': '+folder);process.exitCode=report.exit_code
