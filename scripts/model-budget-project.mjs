import assert from 'node:assert/strict'
import {closeSync,existsSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {homedir,platform} from 'node:os'
import {dirname,isAbsolute,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'

export const projectVolume = 'campusclaw-model-budget-v1'
const application = 'campus-claw-plus', maximum = 20_000_000
const tc = JSON.parse(readFileSync(new URL('./toolchain.json',import.meta.url)))
const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const hex = value => typeof value==='string' && /^[0-9a-f]{32}$/.test(value)

export function projectProfile() {
 const state = platform()==='win32' ? resolve(homedir(),'AppData/Local/CampusClawPlus/model-budget-v1') : resolve(homedir(),'.local/state/campus-claw-plus/model-budget-v1')
 return Object.freeze({scope:'project',volume:projectVolume,binding:resolve(state,'ledger-binding.json')})
}
export function testProfile(directory,id) {
 assert.match(id,/^[0-9a-f]{12}$/)
 const root=resolve(sourceRoot,'output/model-budget-lifecycle'),path=resolve(directory)
 assert.ok(path.startsWith(root+sep),'Test bindings must stay in the owned test workspace')
 return Object.freeze({scope:'test',volume:'campusclaw-budget-test-'+id,binding:resolve(path,'ledger-binding.json')})
}
function validateProfile(profile) {
 assert.ok(['project','test'].includes(profile.scope))
 assert.ok(isAbsolute(profile.binding))
 if(profile.scope==='project')assert.deepEqual(profile,projectProfile())
 else {
  assert.match(profile.volume,/^campusclaw-budget-test-[0-9a-f]{12}$/)
  assert.deepEqual(profile,testProfile(dirname(profile.binding),profile.volume.slice(-12)))
 }
}
function plain(path) {
 assert.ok(!lstatSync(path).isSymbolicLink(),'Budget state cannot be a link')
}
function readBinding(profile) {
 plain(profile.binding)
 assert.ok(lstatSync(profile.binding).isFile() && lstatSync(profile.binding).size<=4096)
 const data=JSON.parse(readFileSync(profile.binding,'utf8'))
 const fields=['version','application','scope','volume','nonce','currency','limit_units','state',...(data.state==='ready'?['identity']:[])].sort()
 assert.deepEqual(Object.keys(data).sort(),fields)
 assert.equal(data.version,1);assert.equal(data.application,application)
 assert.equal(data.scope,profile.scope);assert.equal(data.volume,profile.volume)
 assert.equal(data.currency,'CNY');assert.equal(data.limit_units,maximum)
 assert.ok(hex(data.nonce));assert.ok(['initializing','ready'].includes(data.state))
 if(data.state==='ready')assert.ok(hex(data.identity))
 return data
}
function durableFile(path,body) {
 const fd=openSync(path,'wx',0o600)
 try{writeFileSync(fd,JSON.stringify(body)+'\n');fsyncSync(fd)}finally{closeSync(fd)}
}
function readProbeMarker(profile,version) {
 const path=resolve(dirname(profile.binding),'embedding-preflight-v'+version+'.json')
 plain(path);assert.ok(lstatSync(path).isFile() && lstatSync(path).size<=4096)
 const marker=JSON.parse(readFileSync(path,'utf8'))
 assert.deepEqual(Object.keys(marker).sort(),['version','attempt_id','contract_sha256','input_sha256',...(version===2?['prior_unsent_attempt']:version===3?['prior_settled_attempt']:[])].sort())
 assert.equal(marker.version,version);assert.ok(hex(marker.attempt_id))
 assert.match(marker.contract_sha256,/^[a-f0-9]{64}$/);assert.match(marker.input_sha256,/^[a-f0-9]{64}$/)
 if(version===2)assert.ok(hex(marker.prior_unsent_attempt))
 if(version===3)assert.ok(hex(marker.prior_settled_attempt))
 return marker
}
function privateDirectory(path) {
 mkdirSync(path,{recursive:true,mode:0o700});plain(path)
 assert.equal(readdirSync(path).length,0,'Unrecognized existing budget state refuses initialization')
 if(platform()==='win32') {
  const script=resolve(sourceRoot,'scripts/private-budget-directory.ps1')
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File',script,'-Directory',path],{encoding:'utf8',timeout:10_000,maxBuffer:8192})
  assert.equal(result.status,0,'Cannot protect private budget directory')
 } else assert.equal(lstatSync(path).mode&0o777,0o700)
}

export class ProjectBudget {
 constructor(profile=projectProfile()) {validateProfile(profile);this.profile=profile;this.receipts=[]}
 command(args,input) {
  const result=spawnSync('docker',args,{encoding:'utf8',input,timeout:30_000,maxBuffer:1<<20})
  if(result.error || result.status!==0)throw new Error('Budget Docker operation refused')
  return result.stdout
 }
 inspect() {
  const names=this.command(['volume','ls','--filter','name=^'+this.profile.volume+'$','--format','{{.Name}}']).trim()
  if(!names)return null
  assert.equal(names,this.profile.volume)
  return this.inspectExisting()
 }
 inspectExisting() {
  // Required operations fail closed on a missing or inaccessible volume.
  // Inspect the exact name in a single daemon request on every access.
  const values=JSON.parse(this.command(['volume','inspect',this.profile.volume]))
  assert.equal(values.length,1);assert.equal(values[0].Name,this.profile.volume)
  return values[0]
 }
 labels(binding) {return {'campus.model-budget.application':application,'campus.model-budget.scope':this.profile.scope,'campus.model-budget.version':'1','campus.model-budget.nonce':binding.nonce}}
 verifyVolume(binding) {
  const volume=this.inspectExisting()
  for(const [key,value] of Object.entries(this.labels(binding)))assert.equal(volume.Labels?.[key],value,'Budget volume binding mismatch')
  assert.equal(volume.Driver,'local');assert.ok(!volume.Options || Object.keys(volume.Options).length===0,'Custom volume drivers/options refused')
  return volume
 }
 tool(action,request={}) {
  const name='campus-budget-tool-'+randomBytes(6).toString('hex')
  const args=['run','--rm','-i','--name',name,'--label','campus.model-budget.tool='+name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--tmpfs','/tmp:rw,noexec,nosuid,size=16m','--user',action==='prepare'?'0:0':'65532:65532']
  if(action==='prepare')args.push('--cap-add','CHOWN','--cap-add','FOWNER')
  for(const file of ['budget.py','project_ledger_volume.py'])args.push('--mount',`type=bind,source=${resolve(sourceRoot,'model-service',file)},target=/input/${file},readonly`)
  args.push('--mount',`type=volume,source=${this.profile.volume},target=/ledger,volume-nocopy`,'--entrypoint','python',tc.documentPythonImage,'-I','-B','/input/project_ledger_volume.py',action)
  const started=Date.now()
  const result=spawnSync('docker',args,{input:JSON.stringify(request),encoding:'utf8',timeout:20_000,maxBuffer:1<<20})
  this.receipts.push({action,exit_code:result.status,duration_ms:Date.now()-started,image:tc.documentPythonImage,network:'none',user:action==='prepare'?'0:0':'65532:65532'})
  try {
   assert.ok(!result.error && !result.signal && result.status===0,'Budget lifecycle helper refused')
   // An attached --rm invocation waits for Docker to remove the container.
   return JSON.parse(result.stdout)
  } catch (error) {
   const listed=this.command(['container','ls','-a','--filter','name=^/'+name+'$','--format','{{.Names}}']).trim()
   if(listed) {
    assert.equal(listed,name)
    const record=JSON.parse(this.command(['inspect',name]))[0]
    assert.equal(record.Config.Labels['campus.model-budget.tool'],name)
    this.command(['rm','-f',name])
   }
   throw error
  }
 }
 publish(intent,identity) {
  assert.ok(hex(identity));const current=readBinding(this.profile)
  if(current.state==='ready'){assert.equal(current.identity,identity);assert.equal(current.nonce,intent.nonce);return}
  assert.deepEqual(current,intent)
  const temporary=resolve(dirname(this.profile.binding),'.publish-'+randomBytes(16).toString('hex')+'.json')
  durableFile(temporary,{...intent,state:'ready',identity})
  try{assert.deepEqual(readBinding(this.profile),intent);renameSync(temporary,this.profile.binding)}finally{if(existsSync(temporary))unlinkSync(temporary)}
 }
 initialize() {
  assert.ok(!existsSync(this.profile.binding),'Budget binding already exists; initialize cannot reset')
  assert.equal(this.inspect(),null,'Existing budget volume refuses new credit')
  privateDirectory(dirname(this.profile.binding))
  const intent={version:1,application,scope:this.profile.scope,volume:this.profile.volume,nonce:randomBytes(16).toString('hex'),currency:'CNY',limit_units:maximum,state:'initializing'}
  durableFile(this.profile.binding,intent) // Sole initialization winner; never removed on error.
  const args=['volume','create']
  for(const [key,value] of Object.entries(this.labels(intent)))args.push('--label',key+'='+value)
  args.push(this.profile.volume);this.command(args);this.verifyVolume(intent)
  this.tool('prepare');const created=this.tool('initialize')
  this.publish(intent,created.identity)
  return this.status()
 }
 complete() {
  const intent=readBinding(this.profile);assert.equal(intent.state,'initializing')
  this.verifyVolume(intent)
  const adopted=this.tool('adopt') // Never initializes, repairs, resets or releases funds.
  this.publish(intent,adopted.identity)
  return this.status()
 }
 status() {
  const binding=readBinding(this.profile);assert.equal(binding.state,'ready')
  this.verifyVolume(binding)
  const actual=this.tool('status',{identity:binding.identity})
  assert.equal(actual.identity,binding.identity);assert.equal(actual.state.currency,'CNY');assert.equal(actual.state.limit_units,maximum)
  return actual.state
 }
 projectBinding() {
  assert.equal(this.profile.scope,'project','Real model calls require the fixed project budget')
  const binding=readBinding(this.profile);assert.equal(binding.state,'ready')
  this.verifyVolume(binding)
  return binding
 }
 claimEmbeddingProbe(contractSha,inputSha) {
  assert.match(contractSha,/^[a-f0-9]{64}$/);assert.match(inputSha,/^[a-f0-9]{64}$/)
  const binding=this.projectBinding(),state=this.status()
  assert.ok(!state.breached && state.available>=4096,'Project model budget unavailable')
  const marker={version:1,attempt_id:randomBytes(16).toString('hex'),contract_sha256:contractSha,input_sha256:inputSha}
  durableFile(resolve(dirname(this.profile.binding),'embedding-preflight-v1.json'),marker)
  return {binding,marker,state}
 }
 claimEmbeddingProbeV2(contractSha,inputSha,oldContractSha,oldContainer) {
  assert.match(contractSha,/^[a-f0-9]{64}$/);assert.match(inputSha,/^[a-f0-9]{64}$/);assert.match(oldContractSha,/^[a-f0-9]{64}$/)
  assert.match(oldContainer,/^[a-f0-9]{64}$/)
  const binding=this.projectBinding(),old=readProbeMarker(this.profile,1)
  assert.ok(hex(old.attempt_id));assert.equal(old.input_sha256,inputSha);assert.equal(old.contract_sha256,oldContractSha)
  assert.equal(this.command(['container','ls','-a','--filter','id='+oldContainer,'--format','{{.ID}}']).trim(),'','Old unsent process must be actually absent')
  const prior=this.tool('attempt',{identity:binding.identity,attempt_id:old.attempt_id})
  assert.equal(prior.attempt,null,'An existing/uncertain attempt must never be retried')
  const state=this.status();assert.ok(!state.breached && state.available>=4096)
  const marker={version:2,attempt_id:randomBytes(16).toString('hex'),contract_sha256:contractSha,input_sha256:inputSha,prior_unsent_attempt:old.attempt_id}
  durableFile(resolve(dirname(this.profile.binding),'embedding-preflight-v2.json'),marker)
  return {binding,marker,state}
 }
 claimEmbeddingProbeV3(contractSha,inputSha,oldContractSha,oldContainer) {
  assert.match(contractSha,/^[a-f0-9]{64}$/);assert.match(inputSha,/^[a-f0-9]{64}$/);assert.match(oldContractSha,/^[a-f0-9]{64}$/)
  assert.match(oldContainer,/^[a-f0-9]{64}$/)
  const binding=this.projectBinding(),old=readProbeMarker(this.profile,2)
  assert.equal(old.input_sha256,inputSha);assert.equal(old.contract_sha256,oldContractSha)
  assert.equal(this.command(['container','ls','-a','--filter','id='+oldContainer,'--format','{{.ID}}']).trim(),'','Old paid process must be actually absent')
  const prior=this.tool('attempt',{identity:binding.identity,attempt_id:old.attempt_id})
  assert.deepEqual(prior.attempt,{state:'settled',reserved:4096,actual:6},'Only the known settled diagnosis may be followed; uncertain fees remain held')
  const state=this.status();assert.ok(!state.breached && state.available>=4096)
  const marker={version:3,attempt_id:randomBytes(16).toString('hex'),contract_sha256:contractSha,input_sha256:inputSha,prior_settled_attempt:old.attempt_id}
  durableFile(resolve(dirname(this.profile.binding),'embedding-preflight-v3.json'),marker)
  return {binding,marker,state}
 }
 claimDevelopmentCalibration(contractSha,planSha,probeContractSha) {
  for(const value of [contractSha,planSha,probeContractSha])assert.match(value,/^[a-f0-9]{64}$/)
  const binding=this.projectBinding(),prior=readProbeMarker(this.profile,3)
  assert.equal(prior.contract_sha256,probeContractSha)
  const actual=this.tool('attempt',{identity:binding.identity,attempt_id:prior.attempt_id})
  assert.deepEqual(actual.attempt,{state:'settled',reserved:4096,actual:6},'Development calibration requires the known settled successful probe')
  const state=this.status();assert.ok(!state.breached && state.available>=1466368,'Full development upper bound is unavailable')
  const marker={version:1,contract_sha256:contractSha,plan_sha256:planSha,prior_probe_attempt:prior.attempt_id,attempt_ids:Array.from({length:90},()=>randomBytes(16).toString('hex'))}
  durableFile(resolve(dirname(this.profile.binding),'development-calibration-v1.json'),marker)
  return {binding,marker,state}
 }
}

export function removeTestBudget(profile,nonce) {
 validateProfile(profile)
 assert.equal(profile.scope,'test','Real project budget must never be removed')
 assert.notEqual(profile.volume,projectVolume)
 assert.ok(hex(nonce))
 const budget=new ProjectBudget(profile),volume=budget.inspect()
 if(!volume)return
 for(const [key,value] of Object.entries(budget.labels({nonce})))assert.equal(volume.Labels?.[key],value,'Only this owned test budget may be removed')
 budget.command(['volume','rm',profile.volume])
 assert.equal(budget.inspect(),null)
}
