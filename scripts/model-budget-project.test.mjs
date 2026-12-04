import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {spawn,spawnSync} from 'node:child_process'
import {ProjectBudget,projectProfile,removeTestBudget,testProfile} from './model-budget-project.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const tc=JSON.parse(readFileSync(resolve(root,'scripts/toolchain.json')))
const run=resolve(root,'output/model-budget-lifecycle/run-'+randomBytes(6).toString('hex'))
mkdirSync(run,{recursive:true})
const results=[]
async function fixture(name,body) {
 const id=randomBytes(6).toString('hex'),directory=resolve(run,name)
 const profile=testProfile(directory,id),budget=new ProjectBudget(profile)
 assert.equal(budget.inspect(),null)
 let nonce
 try{return await body(budget,profile,directory,id)}finally{
  if(existsSync(profile.binding))nonce=JSON.parse(readFileSync(profile.binding)).nonce
  if(nonce)removeTestBudget(profile,nonce)
  else assert.equal(budget.inspect(),null,'No unowned volume may be left or deleted')
  results.push({name,scope:'test',volume:profile.volume,remaining_volume:budget.inspect()!==null,receipts:budget.receipts})
  writeFileSync(resolve(run,'results.json'),JSON.stringify({scope:'Actual Docker/SQLite simulated fees only; no inference/private key/project-ledger access',results},null,2)+'\n')
 }
}
function fault(budget,mode) {
 assert.equal(budget.profile.scope,'test')
 const binding=JSON.parse(readFileSync(budget.profile.binding));budget.verifyVolume(binding)
 const name='campus-budget-fault-'+randomBytes(6).toString('hex')
 const args=['run','--rm','--name',name,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--user','65532:65532','--memory','128m','--cpus','1','--pids-limit','32',
  '--mount',`type=volume,source=${budget.profile.volume},target=/ledger,volume-nocopy`]
 for(const file of ['budget.py','test_project_ledger_fault.py'])args.push('--mount',`type=bind,source=${resolve(root,'model-service',file)},target=/input/${file},readonly`)
 args.push('--entrypoint','python',tc.documentPythonImage,'-I','-B','/input/test_project_ledger_fault.py',mode)
 const result=spawnSync('docker',args,{encoding:'utf8',timeout:15_000,maxBuffer:1<<20})
 assert.equal(result.status,0,'Owned test fault process failed')
 return JSON.parse(result.stdout)
}
function child(profile,id,action) {
 return new Promise((resolvePromise,reject)=>{
  const started=spawn(process.execPath,[resolve(root,'scripts/model-budget-test-child.mjs'),dirname(profile.binding),id,action],{stdio:['ignore','pipe','pipe']})
  let text='';started.stdout.on('data',b=>text+=b)
  const timer=setTimeout(()=>started.kill(),30_000)
  started.once('error',reject);started.once('close',code=>{clearTimeout(timer);resolvePromise({code,text})})
 })
}

test('DI-SC-24 real project profile is fixed and every test cleanup refuses it',()=>{
 const profile=projectProfile()
 assert.ok(!profile.binding.startsWith(resolve(root,'output')))
 assert.equal(profile.volume,'campusclaw-model-budget-v1')
 assert.throws(()=>removeTestBudget(profile,'a'.repeat(32)))
 assert.throws(()=>new ProjectBudget({...profile,volume:'another-new-budget'}))
 assert.throws(()=>testProfile(resolve(root,'outside'),'a'.repeat(12)))
 const guarded=new ProjectBudget(testProfile(resolve(run,'cannot-use-test-for-model'),'a'.repeat(12)))
 assert.throws(()=>guarded.projectBinding())
 assert.throws(()=>guarded.claimEmbeddingProbe('a'.repeat(64),'b'.repeat(64)))
 assert.throws(()=>guarded.claimEmbeddingProbeV2('a'.repeat(64),'b'.repeat(64),'c'.repeat(64),'d'.repeat(64)))
 assert.throws(()=>guarded.claimEmbeddingProbeV3('a'.repeat(64),'b'.repeat(64),'c'.repeat(64),'d'.repeat(64)))
 assert.throws(()=>guarded.claimDevelopmentCalibration('a'.repeat(64),'b'.repeat(64),'c'.repeat(64)))
})

test('DI-SC-24 actual container/process rebuild keeps charged and uncertain funds shared',()=>fixture('retained',async(budget,profile,directory,id)=>{
 const first=budget.initialize();assert.equal(first.available,20_000_000)
 const saved=readFileSync(profile.binding)
 const fees=fault(budget,'fees');assert.equal(fees.charged,1234);assert.equal(fees.held,5678)
 const restarted=await child(profile,id,'status')
 assert.equal(restarted.code,0);assert.deepEqual(JSON.parse(restarted.text),fees)
 assert.deepEqual(new ProjectBudget(profile).status(),fees)
 assert.throws(()=>budget.initialize())
 assert.deepEqual(readFileSync(profile.binding),saved)
 assert.deepEqual(budget.status(),fees)
}))

test('DI-SC-24 binding and volume identities must match before every access',()=>fixture('bindings',async(budget,profile)=>{
 budget.initialize();const fees=fault(budget,'fees'),original=readFileSync(profile.binding)
 for(const field of ['nonce','identity']){
  const changed=JSON.parse(original);changed[field]=randomBytes(16).toString('hex')
  writeFileSync(profile.binding,JSON.stringify(changed))
  try{assert.throws(()=>budget.status(),field+' mismatch must refuse')}finally{writeFileSync(profile.binding,original)}
  assert.deepEqual(budget.status(),fees)
 }
}))

test('DI-SC-24 complete adopts a real partially initialized ledger without erasing incurred fees',()=>fixture('completion',async(budget,profile)=>{
 const normal=budget.tool.bind(budget)
 budget.tool=(action,request)=>{const value=normal(action,request);if(action==='initialize')throw Error('owned interruption after durable initialization');return value}
 assert.throws(()=>budget.initialize())
 assert.equal(JSON.parse(readFileSync(profile.binding)).state,'initializing')
 const fees=fault(budget,'fees')
 const completed=new ProjectBudget(profile).complete();assert.deepEqual(completed,fees)
 assert.equal(JSON.parse(readFileSync(profile.binding)).state,'ready')
 assert.deepEqual(new ProjectBudget(profile).status(),fees)
}))

test('DI-SC-24 missing DB after interruption cannot be completed or initialized again',()=>fixture('missing-db',async(budget,profile)=>{
 const normal=budget.tool.bind(budget)
 budget.tool=(action,request)=>{if(action==='initialize')throw Error('owned interruption before database initialization');return normal(action,request)}
 assert.throws(()=>budget.initialize());assert.equal(fault(budget,'exists').exists,false)
 assert.throws(()=>new ProjectBudget(profile).complete())
 assert.throws(()=>new ProjectBudget(profile).initialize())
 assert.equal(fault(budget,'exists').exists,false)
}))

test('DI-SC-24 real corrupt ledger refuses instead of supplying new credit',()=>fixture('corrupt',async(budget,profile)=>{
 budget.initialize();fault(budget,'corrupt')
 assert.throws(()=>budget.status());assert.throws(()=>new ProjectBudget(profile).initialize())
 assert.equal(fault(budget,'exists').exists,true)
}))

test('DI-SC-24 actual simultaneous initialization has one winner and one durable identity',()=>fixture('concurrent',async(budget,profile,directory,id)=>{
 const processes=await Promise.all([child(profile,id,'initialize'),child(profile,id,'initialize')])
 assert.deepEqual(processes.map(p=>p.code).sort(),[0,1])
 assert.equal(budget.status().available,20_000_000)
 assert.throws(()=>budget.initialize())
}))

test('DI-SC-24 real absent-attempt lookup and one-shot successor never erase uncertain fees',()=>fixture('unsent-proof',async(budget,profile)=>{
 budget.initialize()
 const binding=JSON.parse(readFileSync(profile.binding)),prior='b'.repeat(32)
 assert.equal(budget.tool('attempt',{identity:binding.identity,attempt_id:prior}).attempt,null)
 assert.throws(()=>budget.tool('attempt',{identity:'f'.repeat(32),attempt_id:prior}))
 assert.throws(()=>budget.tool('attempt',{identity:binding.identity,attempt_id:'invalid'}))
 // Only this owned offline fixture substitutes project scope. No key/network/model dispatch exists here.
 budget.projectBinding=()=>binding
 writeFileSync(resolve(dirname(profile.binding),'embedding-preflight-v1.json'),JSON.stringify({version:1,attempt_id:prior,input_sha256:'a'.repeat(64),contract_sha256:'c'.repeat(64)}),{flag:'wx'})
 const oldMarker=readFileSync(resolve(dirname(profile.binding),'embedding-preflight-v1.json'))
 const claimed=budget.claimEmbeddingProbeV2('e'.repeat(64),'a'.repeat(64),'c'.repeat(64),'d'.repeat(64))
 assert.equal(claimed.marker.prior_unsent_attempt,prior)
 assert.throws(()=>budget.claimEmbeddingProbeV2('e'.repeat(64),'a'.repeat(64),'c'.repeat(64),'d'.repeat(64)))
 assert.deepEqual(readFileSync(resolve(dirname(profile.binding),'embedding-preflight-v1.json')),oldMarker)
 const fees=fault(budget,'fees')
 assert.equal(fees.held,5678);assert.equal(fees.charged,1234)
 const unknown=fault(budget,'unknown-id').attempt_id
 assert.deepEqual(budget.tool('attempt',{identity:binding.identity,attempt_id:unknown}).attempt,{state:'unknown',reserved:5678,actual:null})
 writeFileSync(resolve(dirname(profile.binding),'embedding-preflight-v1.json'),JSON.stringify({version:1,attempt_id:unknown,input_sha256:'a'.repeat(64),contract_sha256:'c'.repeat(64)}))
 assert.throws(()=>budget.claimEmbeddingProbeV2('e'.repeat(64),'a'.repeat(64),'c'.repeat(64),'d'.repeat(64)),/existing\/uncertain attempt/)
 assert.deepEqual(budget.status(),fees)
}))

test('DI-SC-24 new diagnosis keeps an actual settled prior fee and refuses unknown receipts',()=>fixture('settled-proof',async(budget,profile)=>{
 budget.initialize();const binding=JSON.parse(readFileSync(profile.binding))
 // Offline owned fixture only: no real project profile, credentials or dispatch.
 budget.projectBinding=()=>binding
 const marker=resolve(dirname(profile.binding),'embedding-preflight-v2.json')
 writeFileSync(marker,JSON.stringify({version:2,attempt_id:'b'.repeat(32),contract_sha256:'c'.repeat(64),input_sha256:'a'.repeat(64),prior_unsent_attempt:'f'.repeat(32)}),{flag:'wx'})
 const original=readFileSync(marker)
 assert.throws(()=>budget.claimEmbeddingProbeV3('e'.repeat(64),'a'.repeat(64),'c'.repeat(64),'d'.repeat(64)),/known settled diagnosis/)
 assert.equal(fault(budget,'probe-fee').charged,6)
 const claimed=budget.claimEmbeddingProbeV3('e'.repeat(64),'a'.repeat(64),'c'.repeat(64),'d'.repeat(64))
 assert.equal(claimed.marker.prior_settled_attempt,'b'.repeat(32));assert.equal(claimed.state.charged,6)
 assert.throws(()=>budget.claimEmbeddingProbeV3('e'.repeat(64),'a'.repeat(64),'c'.repeat(64),'d'.repeat(64)))
 assert.deepEqual(readFileSync(marker),original)
 const fees=fault(budget,'fees'),unknown=fault(budget,'unknown-id').attempt_id
 assert.equal(fees.charged,1240);assert.equal(fees.held,5678)
 writeFileSync(marker,JSON.stringify({...JSON.parse(original),attempt_id:unknown}))
 assert.throws(()=>budget.claimEmbeddingProbeV3('e'.repeat(64),'a'.repeat(64),'c'.repeat(64),'d'.repeat(64)),/known settled diagnosis/)
 writeFileSync(marker,JSON.stringify({...JSON.parse(original),version:1}))
 assert.throws(()=>budget.claimEmbeddingProbeV3('e'.repeat(64),'a'.repeat(64),'c'.repeat(64),'d'.repeat(64)))
 assert.deepEqual(budget.status(),fees)
}))

test('DI-SC-24 development plan gets one durable batch identity set and bulk authoritative fee proof',()=>fixture('calibration-proof',async(budget,profile)=>{
 budget.initialize();const binding=JSON.parse(readFileSync(profile.binding));budget.projectBinding=()=>binding
 const marker=resolve(dirname(profile.binding),'embedding-preflight-v3.json')
 writeFileSync(marker,JSON.stringify({version:3,attempt_id:'b'.repeat(32),contract_sha256:'c'.repeat(64),input_sha256:'a'.repeat(64),prior_settled_attempt:'f'.repeat(32)}),{flag:'wx'})
 assert.throws(()=>budget.claimDevelopmentCalibration('d'.repeat(64),'e'.repeat(64),'c'.repeat(64)),/known settled successful probe/)
 fault(budget,'probe-fee')
 const rows=budget.tool('attempts',{identity:binding.identity,attempt_ids:['b'.repeat(32),'f'.repeat(32)]})
 assert.deepEqual(rows.attempts['b'.repeat(32)],{state:'settled',reserved:4096,actual:6});assert.equal(rows.attempts['f'.repeat(32)],null)
 assert.throws(()=>budget.tool('attempts',{identity:binding.identity,attempt_ids:['b'.repeat(32),'b'.repeat(32)]}))
 assert.throws(()=>budget.tool('attempts',{identity:'f'.repeat(32),attempt_ids:['b'.repeat(32)]}))
 const claimed=budget.claimDevelopmentCalibration('d'.repeat(64),'e'.repeat(64),'c'.repeat(64))
 assert.equal(claimed.marker.attempt_ids.length,90);assert.equal(new Set(claimed.marker.attempt_ids).size,90)
 assert.equal(claimed.state.charged,6);assert.equal(claimed.state.held,0)
 assert.throws(()=>budget.claimDevelopmentCalibration('d'.repeat(64),'e'.repeat(64),'c'.repeat(64)))
 assert.equal(budget.status().charged,6)
}))
