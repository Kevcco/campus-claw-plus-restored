import assert from 'node:assert/strict'
import {closeSync,fsyncSync,existsSync,lstatSync,openSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const hex32=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value)
const hex64=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
function read(path){
 const stat=lstatSync(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=16384,'Recovery marker invalid')
 const raw=readFileSync(path);return {data:JSON.parse(raw),sha256:digest(raw)}
}
function attempts(ids){assert.ok(Array.isArray(ids)&&ids.length===90&&new Set(ids).size===90&&ids.every(hex32),'Recovery batch identities invalid')}
function directory(path,root){assert.equal(resolve(path,'..'),resolve(root,'output/model-service/development'));assert.match(path.split(/[\\/]/).at(-1),/^run-[a-f0-9]{12}$/)}
export function recoveryState(budget,root,contractSha,initialDirectory,legacySha=null){
 budget.projectBinding();assert.ok(hex64(contractSha));directory(initialDirectory,root)
 const stateDir=dirname(budget.profile.binding),base=read(resolve(stateDir,'development-calibration-v1.json'))
 assert.deepEqual(Object.keys(base.data).sort(),['version','contract_sha256','plan_sha256','prior_probe_attempt','attempt_ids'].sort())
 assert.equal(base.data.version,1);assert.ok(hex64(base.data.plan_sha256));attempts(base.data.attempt_ids)
 assert.ok(hex64(base.data.contract_sha256)&&hex32(base.data.prior_probe_attempt))
 if(legacySha!==null)assert.ok(hex64(legacySha)&&legacySha!==contractSha)
 let previousDirectory=initialDirectory,previousMarkerSha=base.sha256,ids=base.data.attempt_ids,round=0,missing=false,currentSeen=false
 for(let index=1;index<=10;index++){
  const path=resolve(stateDir,'development-calibration-recovery-'+String(index).padStart(2,'0')+'.json')
  if(!existsSync(path)){missing=true;continue}
  assert.equal(missing,false,'Recovery chain has missing markers')
  const item=read(path),marker=item.data
  assert.deepEqual(Object.keys(marker).sort(),['version','round','contract_sha256','plan_sha256','parent_marker_sha256','parent_results_sha256','previous_directory','run_directory','start_batch','prefix_progress_sha256','prefix_vectors_sha256','replaced_attempt','attempt_ids'].sort())
  assert.equal(marker.version,1);assert.equal(marker.round,index)
  if(marker.contract_sha256===contractSha)currentSeen=true
  else assert.ok(legacySha!==null&&marker.contract_sha256===legacySha&&!currentSeen,'Recovery contract changed or downgraded')
  assert.equal(marker.plan_sha256,base.data.plan_sha256);assert.equal(marker.parent_marker_sha256,previousMarkerSha)
  assert.equal(marker.previous_directory,previousDirectory);directory(marker.run_directory,root);attempts(marker.attempt_ids)
  assert.ok(Number.isInteger(marker.start_batch)&&marker.start_batch>=0&&marker.start_batch<90)
  assert.ok(hex64(marker.parent_results_sha256)&&hex64(marker.prefix_progress_sha256)&&hex64(marker.prefix_vectors_sha256))
  assert.ok(marker.replaced_attempt===null||hex32(marker.replaced_attempt))
  for(let n=0;n<90;n++)if(n!==marker.start_batch)assert.equal(marker.attempt_ids[n],ids[n])
  if(marker.replaced_attempt===null)assert.equal(marker.attempt_ids[marker.start_batch],ids[marker.start_batch])
  else{assert.equal(marker.replaced_attempt,ids[marker.start_batch]);assert.notEqual(marker.attempt_ids[marker.start_batch],ids[marker.start_batch])}
  previousDirectory=marker.run_directory;previousMarkerSha=item.sha256;ids=marker.attempt_ids;round=index
 }
 return {round,previousDirectory,previousMarkerSha,attemptIds:ids,planSha:base.data.plan_sha256,stateDir}
}

export function claimRecovery(budget,root,contractSha,initialDirectory,proof,legacySha=null){
 const state=recoveryState(budget,root,contractSha,initialDirectory,legacySha)
 assert.ok(state.round<10,'Development recovery limit exhausted')
 assert.equal(proof.previousDirectory,state.previousDirectory);assert.equal(proof.planSha,state.planSha)
 assert.ok(Number.isInteger(proof.startBatch)&&proof.startBatch>=0&&proof.startBatch<90)
 directory(proof.runDirectory,root)
 for(const value of [proof.parentResultsSha,proof.prefixProgressSha,proof.prefixVectorsSha])assert.ok(hex64(value))
 const binding=budget.projectBinding(),actual=budget.tool('attempts',{identity:binding.identity,attempt_ids:state.attemptIds})
 assert.deepEqual(actual.state,proof.previousState,'Changed global fees/holds require a fresh audit')
 for(let n=0;n<proof.startBatch;n++)assert.equal(actual.attempts[state.attemptIds[n]]?.state,'settled','Recovery prefix must have trustworthy settled fees')
 for(let n=proof.startBatch+1;n<90;n++)assert.equal(actual.attempts[state.attemptIds[n]],null,'Unstarted suffix already has an attempt')
 const ids=[...state.attemptIds],old=actual.attempts[ids[proof.startBatch]],replaced=old?ids[proof.startBatch]:null
 if(old){assert.ok(['prepared','sent','unknown','canceled','settled'].includes(old.state));ids[proof.startBatch]=randomBytes(16).toString('hex')}
 attempts(ids)
 const remaining=(358-proof.prefixVectorCount)*4096
 assert.equal(proof.prefixVectorCount,proof.startBatch*4-(proof.startBatch>84?2:0))
 assert.ok(Number.isInteger(proof.prefixVectorCount)&&proof.prefixVectorCount>=0&&proof.prefixVectorCount<358)
 assert.ok(!actual.state.breached&&actual.state.available>=remaining,'Remaining development upper bound unavailable')
 const marker={version:1,round:state.round+1,contract_sha256:contractSha,plan_sha256:state.planSha,parent_marker_sha256:state.previousMarkerSha,
  parent_results_sha256:proof.parentResultsSha,previous_directory:state.previousDirectory,run_directory:proof.runDirectory,start_batch:proof.startBatch,
  prefix_progress_sha256:proof.prefixProgressSha,prefix_vectors_sha256:proof.prefixVectorsSha,replaced_attempt:replaced,attempt_ids:ids}
 const path=resolve(state.stateDir,'development-calibration-recovery-'+String(marker.round).padStart(2,'0')+'.json'),fd=openSync(path,'wx',0o600)
 try{writeFileSync(fd,JSON.stringify(marker)+'\n');fsyncSync(fd)}finally{closeSync(fd)}
 return {binding,marker,state:actual.state,priorAttempt:old}
}

export function auditRecoveryPrefix(budget,state,plan,planBytes){
 const parentDirectory=state.previousDirectory
 const bounded=(name,maximum)=>{
  const path=resolve(parentDirectory,name),stat=lstatSync(path)
  assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=maximum,'Recovery evidence invalid')
  return readFileSync(path)
 }
 assert.equal(digest(planBytes),state.planSha)
 assert.equal(digest(bounded('development-plan.json',2<<20)),state.planSha)
 const resultBytes=bounded('results.json',1<<20),parent=JSON.parse(resultBytes)
 const progressBytes=bounded('progress.json',1<<20),progress=JSON.parse(progressBytes)
 assert.equal(parent.success,false);assert.equal(parent.source_unchanged,true)
 assert.equal(parent.child_exit_code,1);assert.equal(parent.container_exit_code,1)
 assert.ok(parent.cleanup.length===2&&parent.cleanup.every(c=>c.exit_code===0))
 assert.equal(progress.success,false);assert.equal(progress.cohort,'development');assert.equal(progress.plan_sha256,state.planSha)
 assert.equal(parent.plan_sha256,state.planSha)
 assert.match(parent.container_id,/^[a-f0-9]{64}$/)
 for(const source of parent.sources){
  assert.ok(source.path&&!source.path.split(/[\\/]/).includes('..')&&!/^[A-Za-z]:|^\//.test(source.path))
  const retained=resolve(parentDirectory,'source-retained',source.path)
  assert.equal(digest(readFileSync(retained)),source.sha256,'Recovery source receipt differs')
 }
 let start=0
 while(start<progress.batches.length&&progress.batches[start].success===true)start++
 assert.ok(start<90&&progress.batches.length<=start+1)
 assert.equal(parent.completed_batches,start)
 if(progress.batches[start]){
  assert.equal(progress.batches[start].number,start)
  assert.equal(progress.batches[start].attempt_id,state.attemptIds[start])
 }
 const beforeDispatch=progress.batches.length===start&&progress.provider===undefined
 assert.ok(['embedding dependency unavailable','Trusted DNS unavailable','DNS refused'].includes(progress.error)||beforeDispatch,'Only transient/unstarted development calls may be resumed')
 const binding=budget.projectBinding(),snapshot=budget.tool('attempts',{identity:binding.identity,attempt_ids:state.attemptIds})
 assert.deepEqual(snapshot.state,parent.after,'Project budget changed since the terminal predecessor')
 assert.equal(budget.command(['container','ls','-a','--filter','id='+parent.container_id,'--format','{{.ID}}']).trim(),'','Prior development process must be actually absent')
 for(let number=0;number<start;number++){
  const record=progress.batches[number]
  assert.equal(record.number,number);assert.equal(record.role,plan.batches[number].role);assert.equal(record.attempt_id,state.attemptIds[number])
  assert.ok(['qwen/qwen3-embedding-8b','Qwen/Qwen3-Embedding-8B'].includes(record.receipt_shape.native_model))
  assert.deepEqual(snapshot.attempts[record.attempt_id],{state:'settled',reserved:plan.batches[number].items.length*4096,actual:record.usage.budget_units})
 }
 for(let n=start+1;n<90;n++)assert.equal(snapshot.attempts[state.attemptIds[n]],null)
 const items=plan.batches.slice(0,start).flatMap(b=>b.items.map(i=>({...i,role:b.role})))
 const vectors=bounded('vectors.f32',358*16384)
 assert.equal(vectors.length,items.length*16384);assert.equal(progress.vectors.length,items.length)
 for(const [number,item] of items.entries()){
  const ref=progress.vectors[number],part=vectors.subarray(number*16384,(number+1)*16384)
  assert.equal(ref.key,item.key);assert.equal(ref.role,item.role);assert.equal(ref.input_sha256,item.input_sha256)
  assert.equal(ref.offset,number*16384);assert.equal(ref.bytes,16384);assert.equal(ref.vector_sha256,digest(part))
  let norm=0
  for(let offset=0;offset<16384;offset+=4){const value=part.readFloatLE(offset);assert.ok(Number.isFinite(value));norm+=value*value}
  assert.ok(Math.abs(Math.sqrt(norm)-1)<0.0001)
 }
 return {previousDirectory:parentDirectory,planSha:state.planSha,parentResultsSha:digest(resultBytes),prefixProgressSha:digest(progressBytes),prefixVectorsSha:digest(vectors),
  startBatch:start,prefixVectorCount:items.length,previousState:snapshot.state,progressBytes,vectorBytes:vectors,parent}
}
