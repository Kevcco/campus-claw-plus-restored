import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {resolve,dirname} from 'node:path'
import {parseEnv} from 'node:util'

export function semanticWiringVolumes(id,directory){
 assert.match(id,/^campus-wiring-[a-f0-9]{12}$/)
 assert.equal(resolve(directory),resolve('output/identity-wiring',id))
 return {'model-budget':{external:true,name:id+'-model-budget'},'model-binding':{external:true,name:id+'-model-binding'}}
}

// Every Docker resource is owned by this disposable verifier. This helper
// never reads private provider files, the real wallet or its host binding.
export function prepareSemanticWiringFixture({id,directory,run,secrets}){
 const volumes=semanticWiringVolumes(id,directory),label='campus.semantic.wiring',fixture=resolve(directory)
 assert.equal(dirname(fixture),resolve('output/identity-wiring'))
 for(const name of ['model-backend.env','model-gateway.env'])assert.ok(!existsSync(resolve(fixture,name)))
 const {documentPythonImage}=JSON.parse(readFileSync('scripts/toolchain.json'))
 for(const {name} of Object.values(volumes)){
  run('DI create owned synthetic model volume',['volume','create','--label',label+'='+id,name])
  const owner=run('DI verify synthetic model volume owner',['volume','inspect','--format','{{index .Labels "'+label+'"}}',name]).trim()
  assert.equal(owner,id)
 }
 const mounts=['--mount',`type=volume,source=${volumes['model-budget'].name},target=/ledger,volume-nocopy`,
  '--mount',`type=volume,source=${volumes['model-binding'].name},target=/projection,volume-nocopy`]
 const base=['run','--rm','--name',id+'-model-prepare','--label',label+'='+id,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
  '--memory','128m','--memory-swap','128m','--cpus','1','--pids-limit','32',...mounts,'--entrypoint','python']
 const root="import os,pathlib;roots=[pathlib.Path('/ledger'),pathlib.Path('/projection')];assert all(p.is_dir() and not p.is_symlink() and not list(p.iterdir()) for p in roots);[(os.chmod(p,0o700),os.chown(p,65532,65532)) for p in roots];print('owned empty synthetic volumes prepared')"
 run('DI prepare only empty synthetic model volumes',[...base.slice(0,-2),'--user','0:0','--cap-add','CHOWN','--cap-add','FOWNER','--entrypoint','python',documentPythonImage,'-I','-B','-c',root])
 const prepared=JSON.parse(run('DI initialize isolated synthetic model fixture',[...base.slice(0,-2),'--user','65532:65532',
  '--mount',`type=bind,source=${resolve('model-service')},target=/input,readonly`,
  '--mount',`type=bind,source=${resolve('scripts/semantic-wiring-fixture.py')},target=/fixture.py,readonly`,
  '--entrypoint','python',documentPythonImage,'-I','-B','/fixture.py'],{sensitiveOutput:true}))
 assert.equal(prepared.prepared,true);assert.equal(prepared.synthetic,true);assert.match(prepared.identity,/^[a-f0-9]{32}$/)
 const token=randomBytes(32).toString('hex'),key=randomBytes(32).toString('hex')
 secrets.push(prepared.identity,token,key)
 const values={
  'model-backend.env':{MODEL_GATEWAY_URL:'http://model-gateway:8093',MODEL_GATEWAY_TOKEN:token},
  'model-gateway.env':{MODEL_GATEWAY_TOKEN:token,MODEL_SERVICE_EMBEDDING_BASE_URL:'https://openrouter.ai/api/v1',MODEL_SERVICE_EMBEDDING_API_KEY:key,
   MODEL_SERVICE_EMBEDDING_MODEL:'qwen/qwen3-embedding-8b',MODEL_SERVICE_BUDGET_CURRENCY:'CNY',MODEL_SERVICE_BUDGET_TOTAL_LIMIT:'20',MODEL_BUDGET_EXPECTED_IDENTITY:prepared.identity},
 }
 for(const[name,value]of Object.entries(values))writeFileSync(resolve(fixture,name),Object.entries(value).map(([k,v])=>k+'='+v).join('\n')+'\n',{flag:'wx',mode:0o600})
 const backend=parseEnv(readFileSync(resolve(fixture,'model-backend.env'),'utf8')),gateway=parseEnv(readFileSync(resolve(fixture,'model-gateway.env'),'utf8'))
 assert.deepEqual(Object.keys(backend).sort(),['MODEL_GATEWAY_TOKEN','MODEL_GATEWAY_URL'])
 assert.equal(backend.MODEL_GATEWAY_URL,'http://model-gateway:8093');assert.equal(backend.MODEL_GATEWAY_TOKEN,gateway.MODEL_GATEWAY_TOKEN)
 assert.equal(Object.keys(gateway).length,7)
 for(const key of ['MODEL_GATEWAY_TOKEN','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_BUDGET_EXPECTED_IDENTITY'])assert.ok(gateway[key]?.length>=32)
 return volumes
}

export function cleanupSemanticWiringFixture({id,directory,run,inspect}){
 const volumes=semanticWiringVolumes(id,directory),label='campus.semantic.wiring'
 const helper=id+'-model-prepare',container=inspect(['inspect','--format','{{index .Config.Labels "'+label+'"}}',helper])
 if(container.status===0){assert.equal(container.stdout.trim(),id);run('DI cleanup owned model fixture helper',['rm','-f',helper])}
 for(const {name}of Object.values(volumes)){
  const found=inspect(['volume','inspect','--format','{{index .Labels "'+label+'"}}',name])
  if(found.status===0){assert.equal(found.stdout.trim(),id);run('DI remove owned synthetic model volume',['volume','rm',name])}
 }
}

export function verifySemanticWiringIsolation({id,directory,compose,run,evidence}){
 const volumes=semanticWiringVolumes(id,directory)
 const own=service=>{
  const cid=compose('DI semantic resolve '+service,['ps','-q',service]).trim();assert.match(cid,/^[a-f0-9]{64}$/)
  const info=JSON.parse(run('DI semantic inspect '+service,['inspect',cid]))[0];assert.equal(info.Config.Labels['com.docker.compose.project'],id);return info
 }
 const gateway=own('model-gateway'),backend=own('backend'),model=id+'_semantic_model',egress=id+'_semantic_egress'
 assert.deepEqual(Object.keys(gateway.NetworkSettings.Networks).sort(),[model,egress].sort())
 assert.ok(!Object.keys(backend.NetworkSettings.Networks).includes(egress))
 assert.equal(gateway.Config.User,'65532:65532');assert.equal(gateway.HostConfig.ReadonlyRootfs,true)
 assert.equal(gateway.HostConfig.Memory,134217728);assert.equal(gateway.HostConfig.MemorySwap,134217728)
 assert.equal(gateway.HostConfig.NanoCpus,1e9);assert.equal(gateway.HostConfig.PidsLimit,32);assert.deepEqual(gateway.HostConfig.PortBindings,{})
 const names=item=>item.Config.Env.map(s=>s.split('=')[0]).filter(k=>/^(MODEL_|MYSQL_|AUTH_|DOCUMENT_)/.test(k)).sort()
 assert.deepEqual(names(gateway),['MODEL_BUDGET_EXPECTED_IDENTITY','MODEL_GATEWAY_TOKEN','MODEL_SERVICE_BUDGET_CURRENCY','MODEL_SERVICE_BUDGET_TOTAL_LIMIT','MODEL_SERVICE_EMBEDDING_API_KEY','MODEL_SERVICE_EMBEDDING_BASE_URL','MODEL_SERVICE_EMBEDDING_MODEL'])
 assert.deepEqual(names(backend).filter(k=>k.startsWith('MODEL_')),['MODEL_GATEWAY_TOKEN','MODEL_GATEWAY_URL'])
 assert.ok(gateway.Mounts.every(m=>m.Type==='volume'||m.Type==='tmpfs'&&m.Destination==='/tmp'))
 assert.ok(gateway.HostConfig.Tmpfs['/tmp'].includes('size=16m'))
 assert.deepEqual(gateway.Mounts.filter(m=>m.Type==='volume').map(m=>({name:m.Name,target:m.Destination,rw:m.RW})).sort((a,b)=>a.target.localeCompare(b.target)),[
  {name:volumes['model-budget'].name,target:'/ledger',rw:true},
  {name:volumes['model-binding'].name,target:'/run/model-budget',rw:false},
 ].sort((a,b)=>a.target.localeCompare(b.target)))
 for(const [name,members]of [[model,[backend.Id,gateway.Id]],[egress,[gateway.Id]]]){
  const net=JSON.parse(run('DI inspect own semantic network',['network','inspect',name]))[0]
  assert.equal(net.Internal,true,'Disposable model fixture has no internet');assert.deepEqual(Object.keys(net.Containers).sort(),members.sort())
 }
 compose('DI native gateway probe without provider dispatch',['exec','-T','model-gateway','python','-I','-B','/app/gateway_main.py','--probe'])
 compose('DI synthetic gateway cannot route to provider network',['exec','-T','model-gateway','python','-I','-B','-c','import socket,sys\ntry:\n s=socket.create_connection(("1.1.1.1",443),timeout=.2);s.close()\nexcept OSError:sys.exit(0)\nsys.exit(1)'])
 evidence.push({label:'DI-SC-23/24 actual synthetic gateway isolation',exit_code:0,image_id:gateway.Image,backend_image:backend.Image,
  internal_model_members:['backend','model-gateway'],egress_members:['model-gateway'],fixture_egress_internal:true,host_ports:false,metadata_readonly:true,
  backend_model_inputs:2,gateway_model_inputs:7,project_wallet_mounted:false,provider_calls:0})
}

export function verifySemanticWiringBudget({id,directory,run,evidence}){
 const volumes=semanticWiringVolumes(id,directory),{documentPythonImage}=JSON.parse(readFileSync('scripts/toolchain.json'))
 const code="import sys,json,sqlite3;sys.path.insert(0,'/input');from runtime_wallet import RuntimeLedger,read_binding;v=read_binding('/run/model-budget/binding.json');s=RuntimeLedger('/run/model-budget/binding.json','/ledger/shared.sqlite',v['identity']).state();assert s['charged']==0 and s['held']==0;db=sqlite3.connect('/ledger/shared.sqlite');assert db.execute('SELECT COUNT(*) FROM attempts').fetchone()[0]==0;print(json.dumps({'charged':0,'held':0,'attempts':0}))"
 const state=JSON.parse(run('DI prove isolated synthetic wallet has no dispatches',['run','--rm','--network','none','--read-only','--user','65532:65532','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32',
  '--mount',`type=volume,source=${volumes['model-budget'].name},target=/ledger,volume-nocopy`,
  '--mount',`type=volume,source=${volumes['model-binding'].name},target=/run/model-budget,readonly,volume-nocopy`,
  '--mount',`type=bind,source=${resolve('model-service')},target=/input,readonly`,'--entrypoint','python',documentPythonImage,'-I','-B','-c',code]))
 assert.deepEqual(state,{charged:0,held:0,attempts:0});evidence.push({label:'DI-SC-24 synthetic wallet retained through default restart without model calls',exit_code:0,...state})
}
