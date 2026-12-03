import assert from 'node:assert/strict'
import {spawn,spawnSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomBytes,createHash} from 'node:crypto'
import {verificationSubnets} from './verification-subnets.mjs'

assert.equal(process.argv.length,2)
const id='campus-gateway-active-'+randomBytes(6).toString('hex'),gateway=id+'-gateway',client=id+'-client',network=id+'-rpc',dir=resolve('output/model-gateway-active/'+id)
mkdirSync(dir,{recursive:true})
const proof=JSON.parse(readFileSync('reports/changes/04E/model-gateway-runtime-v2/evidence-manifest.json'))
assert.equal(proof.exit_code,0);assert.equal(proof.audit.HIGH,0);assert.equal(proof.audit.CRITICAL,0)
const gatewayEnv=resolve('output/model-gateway/runtime/gateway.env'),backendEnv=resolve('output/model-gateway/runtime/backend.env')
const parse=p=>Object.fromEntries(readFileSync(p,'utf8').trim().split('\n').map(l=>{const i=l.indexOf('=');return[l.slice(0,i),l.slice(i+1)]}))
const values=parse(gatewayEnv),backend=parse(backendEnv),secrets=['MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_BUDGET_EXPECTED_IDENTITY'].map(k=>values[k])
assert.equal(backend.MODEL_GATEWAY_TOKEN,values.MODEL_GATEWAY_TOKEN)
const clean=s=>secrets.reduce((v,key)=>v.replaceAll(key,'<private>'),s??''),sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),beforeFiles=[gatewayEnv,backendEnv].map(p=>({p,sha256:sha(p)}))
const report={exit_code:1,scope:'exact audited Python PID1 while an authenticated partial body is actively read; no embedding dispatch, native provider, paid-attempt shutdown, default activation or network-separation claim',image_id:proof.image_id,results:[],cleanup:[]}
function docker(args,timeout=30000){return spawnSync('docker',args,{encoding:'utf8',timeout,maxBuffer:2<<20})}
function run(label,args,timeout){const r=docker(args,timeout);report.results.push({label,exit_code:r.status});writeFileSync(dir+'/'+report.results.length+'.txt',clean((r.stdout??'')+(r.stderr??'')));assert.equal(r.status,0,label);return r.stdout.trim()}
function budget(){const r=spawnSync(process.execPath,['scripts/model-budget.mjs','status'],{encoding:'utf8',timeout:30000});assert.equal(r.status,0);return JSON.parse(r.stdout)}
let helper
try{
 report.budget_before=budget()
 assert.equal(run('inspect exact retained image',['image','inspect','--format','{{.Id}}',proof.image_id]),proof.image_id)
 const ids=run('inventory network IDs',['network','ls','-q']).split(/\s+/),inventory=run('inventory occupied prefixes',['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...ids])
 const subnet=verificationSubnets([...inventory.matchAll(/(\d+\.\d+\.\d+\.\d+)\/(\d+)/g)].map(v=>v[0]),1)[0]
 run('create owned internal network',['network','create','--internal','--label','campus.gateway.active='+id,'--subnet',subnet,network])
 run('start exact audited gateway',['run','-d','--name',gateway,'--label','campus.gateway.active='+id,'--network',network,'--network-alias','model-gateway','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--env-file',gatewayEnv,'--mount','type=volume,source=campusclaw-model-budget-v1,target=/ledger,volume-nocopy','--mount','type=volume,source=campusclaw-model-runtime-binding-v1,target=/run/model-budget,readonly,volume-nocopy',proof.image_id])
 let ready=false;for(let n=0;n<30;n++){if(docker(['exec',gateway,'python','-I','-B','/app/gateway_main.py','--probe']).status===0){ready=true;break}await new Promise(r=>setTimeout(r,100))};assert.ok(ready)
 const program=`import os,socket,json,http.client
s=socket.create_connection(('model-gateway',8093),timeout=5);s.settimeout(6)
token=os.environ['MODEL_GATEWAY_TOKEN']
s.sendall(('POST /internal/embeddings HTTP/1.1\\r\\nHost: model-gateway:8093\\r\\nAuthorization: Bearer '+token+'\\r\\nContent-Type: application/json\\r\\nContent-Length: 64\\r\\nConnection: close\\r\\n\\r\\n{').encode('ascii'))
print('partial_body_sent',flush=True)
try:
 r=http.client.HTTPResponse(s);r.begin();body=json.loads(r.read(1024));assert r.status==400 and body['reason']=='invalid_request'
 print(json.dumps({'http_status':r.status,'reason':body['reason']}),flush=True)
except (http.client.RemoteDisconnected,ConnectionResetError):
 print(json.dumps({'connection_closed':True,'scope':'incomplete request body'}),flush=True)
s.close()
`
 const stdout=[],stderr=[]
 helper=spawn('docker',['run','--rm','--name',client,'--label','campus.gateway.active='+id,'--network',network,'--read-only','--user','65532:65532','--memory','128m','--cpus','1','--pids-limit','32','--env-file',backendEnv,'--entrypoint','python',proof.image_id,'-I','-B','-u','-c',program],{stdio:['ignore','pipe','pipe']})
 helper.stdout.on('data',v=>stdout.push(v));helper.stderr.on('data',v=>stderr.push(v))
 const exited=new Promise(resolve=>helper.once('exit',(code,signal)=>resolve({code,signal})))
 let sent=false;for(let n=0;n<50;n++){if(Buffer.concat(stdout).toString().includes('partial_body_sent')){sent=true;break}if(helper.exitCode!==null)break;await new Promise(r=>setTimeout(r,25))};assert.ok(sent,'partial request client did not start')
 const tasks=Number(run('observe actual native PID1 request threads',['exec',gateway,'python','-I','-B','-c',"import os;assert b'gateway_main.py' in open('/proc/1/cmdline','rb').read();print(len(os.listdir('/proc/1/task')))"]))
 assert.ok(tasks>=3,'no native request/read-deadline thread');report.active_pid1_threads=tasks
 const started=Date.now();run('SIGTERM actual active PID1',['stop','--time','15',gateway],20000);report.stop_ms=Date.now()-started
 const terminal=await Promise.race([exited,new Promise(resolve=>{const timer=setTimeout(()=>resolve(null),7000);timer.unref()})]);assert.ok(terminal)
 const text=Buffer.concat(stdout).toString()+Buffer.concat(stderr).toString();assert.ok(secrets.every(v=>!text.includes(v)));writeFileSync(dir+'/client.txt',clean(text));assert.equal(terminal.code,0)
 const state=JSON.parse(run('record actual terminal state',['inspect','--format','{{json .State}}',gateway]));assert.equal(state.ExitCode,0);assert.equal(state.Running,false);assert.equal(state.OOMKilled,false);assert.ok(report.stop_ms<15000);report.process={exit_code:state.ExitCode,oom_killed:state.OOMKilled}
 const logs=run('record body-free gateway logs',['logs',gateway]);assert.ok(secrets.every(v=>!logs.includes(v)));report.active_requests=logs.split('\n').filter(Boolean).map(l=>JSON.parse(l)).filter(v=>v.event==='request_complete'&&v.status===400).length;assert.equal(report.active_requests,1)
 report.budget_after=budget();assert.deepEqual(report.budget_after,report.budget_before);assert.ok(beforeFiles.every(v=>sha(v.p)===v.sha256));report.private_config_unchanged=true;report.exit_code=0
}catch(e){console.error(clean(e.stack??e.message))}finally{
 for(const name of [client,gateway]){const r=docker(['inspect','--format','{{index .Config.Labels "campus.gateway.active"}}',name]);if(r.status===0){assert.equal(r.stdout.trim(),id);const removed=docker(['rm','-f',name]);report.cleanup.push({resource:name,exit_code:removed.status});if(removed.status!==0)report.exit_code=1}}
 const r=docker(['network','inspect','--format','{{index .Labels "campus.gateway.active"}}',network]);if(r.status===0){assert.equal(r.stdout.trim(),id);const removed=docker(['network','rm',network]);report.cleanup.push({resource:network,exit_code:removed.status});if(removed.status!==0)report.exit_code=1}
 writeFileSync(dir+'/results.json',JSON.stringify(report,null,2)+'\n')
}
console.log('Gateway active body shutdown exit '+report.exit_code+': '+dir);process.exitCode=report.exit_code
