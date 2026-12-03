import assert from'node:assert/strict'
import{existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync,openSync,closeSync,fsyncSync,renameSync}from'node:fs'
import{dirname,resolve}from'node:path'
import{platform}from'node:os'
import{randomBytes,createHash}from'node:crypto'
import{spawnSync}from'node:child_process'
import{fileURLToPath}from'node:url'
import{parseDocument}from'yaml'
import{ProjectBudget,projectVolume}from'./model-budget-project.mjs'
import{parseSemanticProbeConfig}from'./semantic-probe-config.mjs'

const tc=JSON.parse(readFileSync(new URL('./toolchain.json',import.meta.url)))
const projectionVolume='campusclaw-model-runtime-binding-v1'
const root=fileURLToPath(new URL('..',import.meta.url))
function docker(args,input){const r=spawnSync('docker',args,{input,encoding:'utf8',timeout:30000,maxBuffer:1<<20});assert.equal(r.status,0);return r.stdout.trim()}
function labels(volume){return JSON.parse(docker(['volume','inspect',volume]))[0]}
function helper(action,volume,request){
 const name='campus-gateway-setup-'+randomBytes(6).toString('hex')
 const args=['run','--rm','-i','--name',name,'--label','campus.gateway.setup='+name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--user',action==='projection-root'?'0:0':'65532:65532']
 if(action==='projection-root')args.push('--cap-add','CHOWN','--cap-add','FOWNER')
 for(const n of ['budget.py','runtime_wallet.py','runtime_setup.py'])args.push('--mount',`type=bind,source=${resolve(root,'model-service',n)},target=/input/${n},readonly`)
 args.push('--mount',`type=volume,source=${volume},target=${action==='ledger-marker'?'/ledger':'/projection'},volume-nocopy`,'--entrypoint','python',tc.documentPythonImage,'-I','-B','/input/runtime_setup.py',action)
 try{return JSON.parse(docker(args,JSON.stringify(request)))}finally{
  const found=docker(['container','ls','-a','--filter','name=^'+name+'$','--format','{{.Names}}'])
  if(found){assert.equal(found,name);const obj=JSON.parse(docker(['inspect',name]))[0];assert.equal(obj.Config.Labels['campus.gateway.setup'],name);docker(['rm','-f',name])}
 }
}
function plain(path){const s=lstatSync(path);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=65536);return s}
function protect(dir){
 const fresh=!existsSync(dir);if(fresh)mkdirSync(dir,{recursive:true,mode:0o700})
 assert.ok(lstatSync(dir).isDirectory()&&!lstatSync(dir).isSymbolicLink())
 if(platform()==='win32'){
  const script=resolve(root,'scripts',fresh?'private-budget-directory.ps1':'check-private-gateway-directory.ps1')
  assert.equal(spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File',script,'-Directory',dir],{encoding:'utf8',timeout:10000,maxBuffer:8192}).status,0)
 }else assert.equal(lstatSync(dir).mode&0o777,0o700)
}
function atomic(path,text){
 if(existsSync(path))plain(path)
 const temp=resolve(dirname(path),'.prepare-'+randomBytes(6).toString('hex'))
 const fd=openSync(temp,'wx',0o600)
 try{writeFileSync(fd,text);fsyncSync(fd)}finally{closeSync(fd)}
 renameSync(temp,path)
}
try{
 assert.equal(process.argv.length,2)
 const source=resolve(root,'output/model-service/.env');plain(source)
 const {credential}=parseSemanticProbeConfig(readFileSync(source,'utf8'))
 const budget=new ProjectBudget(),binding=budget.projectBinding()
 plain(budget.profile.binding)
 const parsed=parseDocument(readFileSync(budget.profile.binding,'utf8'),{uniqueKeys:true});assert.equal(parsed.errors.length,0)
 const before=budget.status()
 const expected=Object.fromEntries(['version','application','scope','volume','nonce','identity','currency','limit_units'].map(k=>[k,binding[k]]))
 assert.equal(expected.volume,projectVolume)
 const digest=createHash('sha256').update(JSON.stringify(expected)).digest('hex')
 const wanted={'campus.gateway.application':'campus-claw-plus','campus.gateway.purpose':'runtime-binding-v1','campus.gateway.binding-sha256':digest}
 const found=docker(['volume','ls','--filter','name=^'+projectionVolume+'$','--format','{{.Name}}'])
 if(!found){const args=['volume','create'];for(const[k,v]of Object.entries(wanted))args.push('--label',k+'='+v);args.push(projectionVolume);docker(args)}
 const volume=labels(projectionVolume);assert.equal(volume.Name,projectionVolume);assert.equal(volume.Driver,'local');assert.ok(!volume.Options||Object.keys(volume.Options).length===0)
 assert.deepEqual(volume.Labels,wanted)
 if(!found)helper('projection-root',projectionVolume,{})
 helper('projection',projectionVolume,expected)
 budget.verifyVolume(binding)
 assert.deepEqual(helper('ledger-marker',projectVolume,expected),before)
 const dir=resolve(root,'output/model-gateway/runtime');protect(dir)
 const backend=resolve(dir,'backend.env')
 let token=randomBytes(32).toString('hex')
 if(existsSync(backend)){
  plain(backend);const text=readFileSync(backend,'utf8');const match=/^MODEL_GATEWAY_URL=http:\/\/model-gateway:8093\nMODEL_GATEWAY_TOKEN=([0-9a-f]{64})\n$/.exec(text);assert.ok(match);token=match[1]
 }
 const values={MODEL_GATEWAY_TOKEN:token,MODEL_SERVICE_EMBEDDING_BASE_URL:'https://openrouter.ai/api/v1',MODEL_SERVICE_EMBEDDING_API_KEY:credential,MODEL_SERVICE_EMBEDDING_MODEL:'qwen/qwen3-embedding-8b',MODEL_SERVICE_BUDGET_CURRENCY:'CNY',MODEL_SERVICE_BUDGET_TOTAL_LIMIT:'20',MODEL_BUDGET_EXPECTED_IDENTITY:binding.identity}
 atomic(resolve(dir,'gateway.env'),Object.entries(values).map(([k,v])=>k+'='+v+'\n').join(''))
 atomic(backend,'MODEL_GATEWAY_URL=http://model-gateway:8093\nMODEL_GATEWAY_TOKEN='+token+'\n')
 assert.deepEqual(budget.status(),before)
 console.log(JSON.stringify({prepared:true,model_calls:0,currency:before.currency,limit_units:before.limit_units,charged:before.charged,held:before.held,available:before.available}))
}catch{
 console.error('Gateway runtime preparation refused; existing budget and state retained. No model call was made.')
 process.exitCode=1
}
