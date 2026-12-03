import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync,mkdirSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {randomBytes} from 'node:crypto'
import {ProjectBudget,testProfile,removeTestBudget} from './model-budget-project.mjs'
import {recoveryState,claimRecovery} from './development-calibration-recovery.mjs'
const root=resolve('.'),id=randomBytes(6).toString('hex'),directory=resolve(root,'output/model-budget-lifecycle/recovery-'+id)
mkdirSync(directory,{recursive:true,mode:0o700})
const profile=testProfile(directory,id)

test('DI-SC-24 recovery cannot use a test budget for an actual model plan',()=>{
 const budget=new ProjectBudget(profile)
 assert.throws(()=>recoveryState(budget,root,'a'.repeat(64),resolve(root,'output/model-service/development/run-'+id)))
})

test('DI-SC-23/24 real uncertain fee stays held through a one-shot checkpoint marker',()=>{
 const budget=new ProjectBudget(profile),image=JSON.parse(readFileSync('scripts/toolchain.json')).documentPythonImage
 let binding
 function fault(mode,data={}){
  const name='campus-recovery-fault-'+randomBytes(6).toString('hex')
  try{
   const args=['run','--rm','-i','--name',name,'--label','campus.recovery.test='+name,'--network','none','--user','65532:65532','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32',
    '--mount',`type=volume,source=${profile.volume},target=/ledger,volume-nocopy`]
   for(const file of ['budget.py','test_project_ledger_fault.py'])args.push('--mount',`type=bind,source=${resolve('model-service',file)},target=/input/${file},readonly`)
   args.push('--entrypoint','python',image,'-I','-B','/input/test_project_ledger_fault.py',mode)
   return JSON.parse(budget.command(args,JSON.stringify(data)))
  }finally{
   const listed=budget.command(['container','ls','-a','--filter','name=^/'+name+'$','--format','{{.Names}}']).trim()
   if(listed){assert.equal(listed,name);assert.equal(JSON.parse(budget.command(['inspect',name]))[0].Config.Labels['campus.recovery.test'],name);budget.command(['rm','-f',name])}
  }
 }
 try{
  budget.initialize();binding=JSON.parse(readFileSync(profile.binding))
  // Owned offline fixture only. No credential, network or real project calls.
  budget.projectBinding=()=>binding
  writeFileSync(resolve(dirname(profile.binding),'embedding-preflight-v3.json'),JSON.stringify({version:3,attempt_id:'b'.repeat(32),contract_sha256:'c'.repeat(64),input_sha256:'a'.repeat(64),prior_settled_attempt:'f'.repeat(32)}),{flag:'wx'})
  fault('probe-fee')
  const base=budget.claimDevelopmentCalibration('d'.repeat(64),'e'.repeat(64),'c'.repeat(64))
  const actual=fault('calibration-prefix',base.marker.attempt_ids)
  assert.equal(actual.charged,26);assert.equal(actual.held,16384)
  const initial=resolve(root,'output/model-service/development/run-'+id),next=resolve(root,'output/model-service/development/run-'+randomBytes(6).toString('hex'))
  const proof={previousDirectory:initial,runDirectory:next,planSha:'e'.repeat(64),parentResultsSha:'f'.repeat(64),prefixProgressSha:'a'.repeat(64),prefixVectorsSha:'b'.repeat(64),startBatch:20,prefixVectorCount:80,previousState:actual}
  const claimed=claimRecovery(budget,root,'f'.repeat(64),initial,proof)
  assert.equal(claimed.marker.round,1);assert.equal(claimed.marker.replaced_attempt,base.marker.attempt_ids[20])
  assert.notEqual(claimed.marker.attempt_ids[20],base.marker.attempt_ids[20])
  assert.deepEqual(claimed.marker.attempt_ids.slice(0,20),base.marker.attempt_ids.slice(0,20))
  assert.deepEqual(claimed.marker.attempt_ids.slice(21),base.marker.attempt_ids.slice(21))
  const old=budget.tool('attempt',{identity:binding.identity,attempt_id:base.marker.attempt_ids[20]})
  assert.deepEqual(old.attempt,{state:'unknown',reserved:16384,actual:null});assert.deepEqual(old.state,actual)
  assert.throws(()=>claimRecovery(budget,root,'f'.repeat(64),initial,proof))
  const marker=resolve(dirname(profile.binding),'development-calibration-recovery-01.json'),saved=readFileSync(marker)
  writeFileSync(marker,JSON.stringify({...JSON.parse(saved),plan_sha256:'0'.repeat(64)}))
  assert.throws(()=>recoveryState(budget,root,'f'.repeat(64),initial));writeFileSync(marker,saved)
  const hole=resolve(dirname(profile.binding),'development-calibration-recovery-03.json')
  writeFileSync(hole,saved,{flag:'wx'})
  try{assert.throws(()=>recoveryState(budget,root,'f'.repeat(64),initial),/missing markers/)}finally{unlinkSync(hole)}
  assert.deepEqual(budget.status(),actual)
 }finally{
  if(!binding&&existsSync(profile.binding))binding=JSON.parse(readFileSync(profile.binding))
  if(binding)removeTestBudget(profile,binding.nonce)
  assert.equal(budget.inspect(),null)
 }
})
