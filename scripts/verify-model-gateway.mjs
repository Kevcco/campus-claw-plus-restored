import assert from'node:assert/strict'
import{spawnSync}from'node:child_process'
import{mkdirSync,readFileSync,writeFileSync,existsSync,unlinkSync}from'node:fs'
import{resolve}from'node:path'
import{createHash,randomBytes}from'node:crypto'
import{prepareGatewayContext}from'./model-gateway-context.mjs'
import{auditCache,scanner,databaseArgs}from'./verify-image-audits.mjs'
import{acquireLock}from'./gate-runner.mjs'

assert.equal(process.argv.length,2)
const id='campus-gateway-runtime-'+randomBytes(6).toString('hex'),tag=id+':candidate',folder=resolve('output/model-gateway-runtime/'+id)
mkdirSync(folder,{recursive:true})
const envfile=resolve('output/model-gateway/runtime/gateway.env')
const values=Object.fromEntries(readFileSync(envfile,'utf8').trim().split('\n').map(line=>{const n=line.indexOf('=');return[line.slice(0,n),line.slice(n+1)]}))
const privateValues=['MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_BUDGET_EXPECTED_IDENTITY'].map(k=>values[k]);assert.ok(privateValues.every(v=>typeof v==='string'&&v.length>=16))
const clean=s=>privateValues.reduce((text,v)=>text.replaceAll(v,'<redacted>'),s??'')
const report={run_id:id,exit_code:1,scope:'exact candidate image audit and network-none local health/idle PID1 stop using existing prepared budget; no model request/default activation',results:[],cleanup:[]}
const owned=[id,id+'-scanner'],privateFiles=[]
function docker(args,input,timeout=30000){return spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:8<<20})}
function run(label,args,input,timeout){const r=docker(args,input,timeout);report.results.push({label,exit_code:r.status});writeFileSync(folder+'/'+report.results.length+'.txt',clean((r.stdout??'')+(r.stderr??'')));assert.equal(r.status,0,label);return r.stdout.trim()}
function budget(){const r=spawnSync(process.execPath,['scripts/model-budget.mjs','status'],{encoding:'utf8',timeout:30000});assert.equal(r.status,0,'actual budget status');return JSON.parse(r.stdout)}
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
let release
try{
 report.budget_before=budget()
 const context=prepareGatewayContext();report.context=context
 run('build exact public-only candidate',['build','--label','campus.gateway.runtime='+id,'-t',tag,context.directory],undefined,180000)
 report.image_id=run('record immutable image',['image','inspect','--format','{{.Id}}',tag]);assert.match(report.image_id,/^sha256:[a-f0-9]{64}$/)
 const probe="import sys,ssl,os,json,hashlib,pathlib; p=pathlib.Path('/app'); print(json.dumps({'python':sys.version.split()[0],'openssl':ssl.OPENSSL_VERSION,'uid':os.getuid(),'files':sorted(x.name for x in p.iterdir()),'ca_sha256':hashlib.sha256(pathlib.Path(ssl.get_default_verify_paths().cafile).read_bytes()).hexdigest()}))"
 const actual=JSON.parse(run('actual runtime and closed application files',['run','--rm','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--entrypoint','python',report.image_id,'-I','-B','-c',probe]))
 assert.equal(actual.python,'3.14.10');assert.equal(actual.uid,65532);assert.deepEqual(actual.files,context.sources.map(x=>x.name).filter(n=>n!=='Dockerfile').sort());report.runtime=actual
 run('export exact candidate',['image','save','--output',folder+'/image.tar',report.image_id],undefined,60000)
 release=acquireLock(resolve('output/verification/trivy-db.lock'))
 const cache=auditCache(id,true)
 run('actual HIGH CRITICAL audit',['run','--rm','--name',id+'-scanner','--label','campus.gateway.runtime='+id,'--mount',`type=bind,source=${folder},target=/reports`,'-v',cache.volume+':/root/.cache/trivy',scanner,'image','--input','/reports/image.tar',...databaseArgs,'--cache-backend','memory','--scanners','vuln','--severity','HIGH,CRITICAL','--exit-code','1','--list-all-pkgs','--no-progress','--timeout','3m','--format','json','--output','/reports/scan.json'],undefined,210000)
 release();release=null
 const scan=JSON.parse(readFileSync(folder+'/scan.json'));assert.equal(scan.Metadata?.OS?.Family,'alpine');assert.ok(scan.Results.some(r=>r.Class==='os-pkgs'&&(r.Packages?.length??0)>10));assert.equal(scan.Results.flatMap(r=>r.Vulnerabilities??[]).length,0)
 report.audit={HIGH:0,CRITICAL:0,raw_sha256:sha(folder+'/scan.json'),coverage:'actual OS inventory; official pinned CPython runtime verified by version/image/closed file probe, not a fabricated Python package finding'}
 let negative=0
 for(const key of Object.keys(values)){
  const name=id+'-negative-'+(++negative);owned.push(name)
  const path=resolve('output/model-gateway/runtime',name+'.env');privateFiles.push(path)
  writeFileSync(path,Object.entries(values).filter(([k])=>k!==key).map(([k,v])=>k+'='+v+'\n').join(''),{mode:0o600,flag:'wx'})
  const r=docker(['run','--rm','--name',name,'--label','campus.gateway.runtime='+id,'--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--env-file',path,report.image_id],undefined,15000)
  const text=(r.stdout??'')+(r.stderr??'');assert.ok(privateValues.every(v=>!text.includes(v)));assert.equal(r.status,1,'missing configuration must exit1: '+key)
  assert.match(text,/startup_refused/);report.results.push({label:'missing '+key,exit_code:r.status,expected:1})
 }
 report.missing_config_cases=negative
 run('startup under actual private config and bound volumes',['run','-d','--name',id,'--label','campus.gateway.runtime='+id,'--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--env-file',envfile,'--mount','type=volume,source=campusclaw-model-budget-v1,target=/ledger,volume-nocopy','--mount','type=volume,source=campusclaw-model-runtime-binding-v1,target=/run/model-budget,readonly,volume-nocopy',report.image_id])
 let healthy=false
 for(let i=0;i<30;i++){const p=docker(['exec',id,'python','-I','-B','/app/gateway_main.py','--probe']);if(p.status===0){healthy=true;break}await new Promise(r=>setTimeout(r,250))}
 assert.ok(healthy,'actual private health failed')
 report.health_probe=true
 const format='{"memory":{{.HostConfig.Memory}},"swap":{{.HostConfig.MemorySwap}},"readonly":{{.HostConfig.ReadonlyRootfs}},"network":"{{.HostConfig.NetworkMode}}","pids":{{.HostConfig.PidsLimit}},"cpu":{{.HostConfig.NanoCpus}},"privileged":{{.HostConfig.Privileged}},"cap_drop":{{json .HostConfig.CapDrop}},"security":{{json .HostConfig.SecurityOpt}},"ports":{{json .HostConfig.PortBindings}},"tmpfs":{{json .HostConfig.Tmpfs}}}'
 const config=JSON.parse(run('effective actual resource configuration',['inspect','--format',format,id]))
 assert.equal(config.memory,134217728);assert.equal(config.swap,134217728);assert.equal(config.cpu,1000000000);assert.equal(config.pids,32)
 assert.equal(config.readonly,true);assert.equal(config.network,'none');assert.equal(config.privileged,false);assert.deepEqual(config.cap_drop,['ALL']);assert.ok(config.security.includes('no-new-privileges'));assert.equal(Object.keys(config.ports??{}).length,0);assert.match(config.tmpfs['/tmp'],/noexec/);report.effective_config=config
 const started=Date.now();run('real PID1 SIGTERM',['stop','--time','15',id],undefined,20000)
 report.stop_ms=Date.now()-started
 const state=JSON.parse(run('real terminal process state',['inspect','--format','{{json .State}}',id]));assert.equal(state.ExitCode,0);assert.equal(state.OOMKilled,false);assert.equal(state.Running,false);assert.ok(report.stop_ms<15000)
 report.process={exit_code:state.ExitCode,oom_killed:state.OOMKilled,stopped:true}
 const raw=docker(['logs',id]);const logs=(raw.stdout??'')+(raw.stderr??'');report.private_values_absent=privateValues.every(v=>!logs.includes(v));assert.ok(report.private_values_absent)
 writeFileSync(folder+'/runtime-logs.txt',clean(logs))
 report.budget_after=budget();assert.deepEqual(report.budget_after,report.budget_before)
 for(const item of context.sources)assert.equal(sha(item.path),item.sha256)
 report.exit_code=0
}catch(e){report.error=clean(e.message);console.error(report.error)}finally{
 if(release)release()
 for(const name of owned){
  const v=docker(['inspect','--format','{{index .Config.Labels "campus.gateway.runtime"}}',name])
  if(v.status!==0){report.cleanup.push({resource:name,absent:true});continue}
  if(v.stdout.trim()!==id){report.exit_code=1;report.cleanup.push({resource:name,owner_mismatch:true});continue}
  const rm=docker(['rm','-f',name]);report.cleanup.push({resource:name,status:rm.status});if(rm.status!==0)report.exit_code=1
 }
 const image=docker(['image','inspect','--format','{{index .Config.Labels "campus.gateway.runtime"}}',tag])
 if(image.status===0&&image.stdout.trim()===id){const rm=docker(['image','rm',tag]);report.cleanup.push({resource:tag,status:rm.status});if(rm.status!==0)report.exit_code=1}
 else if(image.status===0)report.exit_code=1
 for(const path of privateFiles){assert.equal(resolve(path,'..'),resolve('output/model-gateway/runtime'));if(existsSync(path))unlinkSync(path)}
 report.private_test_files_removed=privateFiles.every(p=>!existsSync(p))
 writeFileSync(folder+'/results.json',JSON.stringify(report,null,2)+'\n');writeFileSync('output/model-gateway-runtime/latest.json',JSON.stringify({directory:folder,exit_code:report.exit_code})+'\n')
}
console.log('Gateway candidate runtime exit '+report.exit_code+': '+folder)
process.exitCode=report.exit_code
