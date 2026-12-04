import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {parseEnv} from 'node:util'
import {ProjectBudget,projectVolume} from './model-budget-project.mjs'
import {verificationSubnets} from './verification-subnets.mjs'

const continuation=process.argv.length===3&&process.argv[2]==='--continue-unsent-v1'
assert.ok(process.argv.length===2||continuation)
const version=continuation?2:1
const parent=resolve('output/semantic-query-timing'),marker=parent+'/attempt-v'+version+'.json'
mkdirSync(parent,{recursive:true});assert.ok(!existsSync(marker),'Single-use diagnosis already exists; read its result')
const planPath='docs/contracts/semantic-v1/query-timing-smoke-v'+version+'.json',plan=JSON.parse(readFileSync(planPath))
assert.equal(plan.maximum_provider_attempts,1)
const proof=JSON.parse(readFileSync(plan.image_proof));assert.equal(proof.exit_code,0);assert.equal(proof.audit.HIGH,0);assert.equal(proof.audit.CRITICAL,0)
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
for(const source of proof.context_sources)assert.equal(sha(source.path),source.sha256,'Audited gateway source changed')
const id='campus-semantic-query-timing-'+randomBytes(6).toString('hex'),dir=parent+'/'+id,gateway=id+'-gateway',client=id+'-client',networks=[id+'-model',id+'-egress'],label='campus.semantic.query-timing'
mkdirSync(dir,{recursive:true})
const gatewayEnv=resolve('output/model-gateway/runtime/gateway.env'),backendEnv=resolve('output/model-gateway/runtime/backend.env')
const gv=parseEnv(readFileSync(gatewayEnv,'utf8')),bv=parseEnv(readFileSync(backendEnv,'utf8'))
assert.equal(Object.keys(gv).length,7);assert.deepEqual(Object.keys(bv).sort(),['MODEL_GATEWAY_TOKEN','MODEL_GATEWAY_URL']);assert.equal(gv.MODEL_GATEWAY_TOKEN,bv.MODEL_GATEWAY_TOKEN)
const secrets=['MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_BUDGET_EXPECTED_IDENTITY'].map(k=>gv[k]);assert.ok(secrets.every(v=>typeof v==='string'&&v.length>=32))
const clean=s=>secrets.reduce((out,v)=>out.replaceAll(v,'<private>'),s??'')
const report={exit_code:1,run_id:id,image_id:proof.image_id,scope:plan.scope,results:[],cleanup:[]},budget=new ProjectBudget()
const inputs=[planPath,plan.image_proof,'scripts/check-semantic-query-timing.mjs',...proof.context_sources.map(s=>s.path)].map(path=>({path,sha256:sha(path)})),privateInputs=[gatewayEnv,backendEnv].map(path=>({path,sha256:sha(path)}))
function docker(args,timeout=30000){return spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:2<<20})}
function run(name,args,timeout){const r=docker(args,timeout),raw=(r.stdout??'')+(r.stderr??'');assert.ok(secrets.every(v=>!raw.includes(v)));writeFileSync(dir+'/'+(report.results.length+1)+'.txt',clean(raw));report.results.push({label:name,exit_code:r.status});assert.equal(r.status,0,name);return r.stdout.trim()}
let attempted=false
try{
  report.budget_before=budget.status();assert.deepEqual(report.budget_before,{currency:'CNY',limit_units:20000000,charged:2792,held:69632,breached:false,available:19927576})
  const binding=budget.projectBinding();budget.verifyVolume(binding)
  if(continuation){
    assert.equal(plan.predecessor_report,'output/semantic-query-timing/campus-semantic-query-timing-3117ca97e44d/results.json')
    assert.equal(sha(plan.predecessor_report),plan.predecessor_report_sha256);assert.equal(sha(plan.predecessor_proof),plan.predecessor_proof_sha256)
    const old=JSON.parse(readFileSync(plan.predecessor_report)),proof=JSON.parse(readFileSync(plan.predecessor_proof)),previous=JSON.parse(readFileSync(parent+'/attempt-v1.json'))
    assert.equal(old.exit_code,1);assert.deepEqual(old.requests,[]);assert.equal(old.source_unchanged,true);assert.equal(old.private_configuration_unchanged,true)
    assert.equal(proof.predecessor_sha256,plan.predecessor_report_sha256);assert.equal(proof.provider_rpc_count,0);assert.equal(proof.attempt_state,'absent')
    assert.equal(previous.version,1);assert.equal(previous.run_id,old.run_id);assert.deepEqual(previous.budget_before,old.budget_before)
    assert.deepEqual(report.budget_before,old.budget_before);assert.deepEqual(proof.budget_after,old.budget_before)
    assert.equal(old.cleanup.length,4);for(const item of old.cleanup){assert.ok(item.resource.startsWith(old.run_id));assert.equal(item.exit_code,0)}
    for(const name of [old.run_id+'-client',old.run_id+'-gateway'])assert.equal(run('previous unsent container is actually absent',['container','ls','-a','--filter','name=^/'+name+'$','--format','{{.ID}}']),'')
    assert.equal(budget.tool('attempt',{identity:binding.identity,attempt_id:previous.attempt_id}).attempt,null,'A sent or uncertain prior request cannot continue')
  }
  if(docker(['image','inspect',proof.image_id]).status!==0){const archive=proof.retained_local_image_tar;assert.equal(sha(archive.path),archive.sha256);run('load exact audited image',['image','load','--input',archive.path],60000)}
  const ids=run('network IDs',['network','ls','-q']).split(/\s+/),ranges=run('occupied prefixes',['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...ids]),subnets=verificationSubnets([...ranges.matchAll(/(\d+\.\d+\.\d+\.\d+)\/(\d+)/g)].map(m=>m[0]),2)
  for(const[n,network]of networks.entries())run('create owned network',['network','create',...(n===0?['--internal']:[]),'--subnet',subnets[n],'--label',label+'='+id,network])
  run('create exact gateway',['create','--name',gateway,'--label',label+'='+id,'--network',networks[0],'--network-alias','model-gateway','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--env-file',gatewayEnv,'--mount',`type=volume,source=${projectVolume},target=/ledger,volume-nocopy`,'--mount','type=volume,source=campusclaw-model-runtime-binding-v1,target=/run/model-budget,readonly,volume-nocopy',proof.image_id])
  run('attach gateway-only egress',['network','connect',networks[1],gateway]);run('start gateway',['start',gateway])
  let ready=false;for(let n=0;n<30;n++){if(docker(['exec',gateway,'python','-I','-B','/app/gateway_main.py','--probe']).status===0){ready=true;break}await new Promise(r=>setTimeout(r,100))}assert.ok(ready)
  await new Promise(r=>setTimeout(r,8000))
  const profile=JSON.parse(readFileSync('docs/contracts/semantic-v1/profile-v1.json')),attempt=randomBytes(16).toString('hex')
  const request={attempt_id:attempt,profile_id:profile.profile_sha256,purpose:'query',inputs:[profile.identity.query_instruction+plan.query]}
  const code=`import os,http.client,json,time
c=http.client.HTTPConnection('model-gateway',8093,timeout=2);started=time.monotonic()
c.request('POST','/internal/embeddings',${JSON.stringify(JSON.stringify(request))}.encode('utf8'),headers={'Authorization':'Bearer '+os.environ['MODEL_GATEWAY_TOKEN'],'Content-Type':'application/json'})
r=c.getresponse();body=json.loads(r.read(1048577));c.close()
print(json.dumps({'status':r.status,'duration_ms':round((time.monotonic()-started)*1000,3),'attempt_state':body.get('attempt_state','settled' if r.status==200 else 'absent'),'reason':body.get('reason','ok'),'usage':body.get('usage'),'vectors':len(body.get('vectors',[]))}))`
  run('create private caller without wallet or public network',['create','--name',client,'--label',label+'='+id,'--network',networks[0],'--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--env-file',backendEnv,'--entrypoint','python',proof.image_id,'-I','-B','-c',code])
  for(const[name,nets]of [[client,[networks[0]]],[gateway,networks]]){const actual=JSON.parse(run('inspect exact no-port network boundary',['inspect','--format','{"networks":{{json .NetworkSettings.Networks}},"ports":{{json .HostConfig.PortBindings}}}',name]));assert.deepEqual(Object.keys(actual.networks).sort(),[...nets].sort());assert.equal(Object.keys(actual.ports??{}).length,0)}
  writeFileSync(marker,JSON.stringify({version,run_id:id,attempt_id:attempt,plan_sha256:sha(planPath),budget_before:report.budget_before,maximum_provider_attempts:1})+'\n',{flag:'wx',mode:0o600});attempted=true
  report.response=JSON.parse(run('one new fixed diagnostic query; no retries',['start','-a',client],10000))
  assert.equal(report.response.status,200,'Native query did not satisfy the original deadline');assert.equal(report.response.vectors,1);report.exit_code=0
}catch(e){report.error=clean(e.message);console.error(report.error)}finally{
  const gatewayOwner=docker(['inspect','--format','{{index .Config.Labels "'+label+'"}}',gateway])
  if(gatewayOwner.status===0&&gatewayOwner.stdout.trim()===id){
    try{
      run('gracefully stop owned gateway',['stop','--time','15',gateway],20000)
      const state=JSON.parse(run('terminal PID1 state',['inspect','--format','{{json .State}}',gateway]));assert.equal(state.ExitCode,0);assert.equal(state.OOMKilled,false)
      const logs=run('body-free final logs',['logs',gateway]);const requests=logs.split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s)).filter(r=>r.event==='request_complete'&&r.operation==='embeddings')
      report.requests=requests;assert.ok(requests.length<=(attempted?1:0));if(report.response)assert.equal(requests.length,1)
      report.budget_after=budget.status();assert.equal(report.budget_after.limit_units,20000000);assert.ok(report.budget_after.held>=report.budget_before.held);assert.ok(report.budget_after.charged>=report.budget_before.charged)
    }catch(e){report.exit_code=1;report.finalization_error=clean(e.message)}
  }
  for(const name of [client,gateway]){const r=docker(['inspect','--format','{{index .Config.Labels "'+label+'"}}',name]);if(r.status===0){assert.equal(r.stdout.trim(),id);const rm=docker(['rm','-f',name]);report.cleanup.push({resource:name,exit_code:rm.status});if(rm.status!==0)report.exit_code=1}}
  for(const name of networks){const r=docker(['network','inspect','--format','{{index .Labels "'+label+'"}}',name]);if(r.status===0){assert.equal(r.stdout.trim(),id);const rm=docker(['network','rm',name]);report.cleanup.push({resource:name,exit_code:rm.status});if(rm.status!==0)report.exit_code=1}}
  report.source_unchanged=inputs.every(s=>sha(s.path)===s.sha256);report.private_configuration_unchanged=privateInputs.every(s=>sha(s.path)===s.sha256);report.sources=inputs
  if(!report.source_unchanged||!report.private_configuration_unchanged)report.exit_code=1
  writeFileSync(dir+'/results.json',JSON.stringify(report,null,2)+'\n');writeFileSync(parent+'/latest.json',JSON.stringify({directory:dir,exit_code:report.exit_code})+'\n')
}
console.log('Single native query timing exit '+report.exit_code+': '+dir);process.exitCode=report.exit_code
