import assert from 'node:assert/strict'
import {copyFileSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {ProjectBudget} from './model-budget-project.mjs'
import {parseSemanticProbeConfig} from './semantic-probe-config.mjs'
import {verificationSubnets} from './verification-subnets.mjs'
import {recoveryState,auditRecoveryPrefix,claimRecovery} from './development-calibration-recovery.mjs'

const resume=process.argv.length===3&&process.argv[2]==='--resume'
assert.ok(process.argv.length===2||resume,'Only explicit fixed development --resume is accepted')
const root=resolve('.')
const budget=new ProjectBudget(),id=randomBytes(6).toString('hex'),output=resolve('output/model-service/development/run-'+id)
mkdirSync(output,{recursive:true,mode:0o700})
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const contractPath='docs/contracts/semantic-corpus/development-calibration-v1.json',contract=JSON.parse(readFileSync(contractPath))
assert.equal(contract.calls.maximum_paid_posts,90);assert.equal(contract.calls.batch_size,4)
const secretFile=resolve('output/model-service/.env')
assert.ok(lstatSync(secretFile).isFile()&&!lstatSync(secretFile).isSymbolicLink()&&lstatSync(secretFile).size<=65536)
const {credential}=parseSemanticProbeConfig(readFileSync(secretFile,'utf8'))
const prepared=spawnSync('python',['-B','scripts/prepare-development-calibration.py'],{encoding:'utf8',timeout:10000,maxBuffer:2<<20})
assert.equal(prepared.status,0,'Fixed development preparation failed')
const plan=JSON.parse(prepared.stdout),planSha=hash(Buffer.from(prepared.stdout))
assert.equal(plan.cohort,'development');assert.equal(plan.batches.length,90)
assert.equal(plan.contract_sha256,hash(readFileSync(contractPath)))
writeFileSync(resolve(output,'development-plan.json'),prepared.stdout)
const recoveryContractPath='docs/contracts/semantic-corpus/development-recovery-v2.json'
const recoveryContract=JSON.parse(readFileSync(recoveryContractPath)),recoverySha=hash(readFileSync(recoveryContractPath))
assert.equal(recoveryContract.legacy_contract_sha256,hash(readFileSync('docs/contracts/semantic-corpus/development-recovery-v1.json')))
const state=resume?recoveryState(budget,root,recoverySha,resolve(recoveryContract.initial_run),recoveryContract.legacy_contract_sha256):null
const prefix=resume?auditRecoveryPrefix(budget,state,plan,Buffer.from(prepared.stdout)):null
if(prefix){
 writeFileSync(resolve(output,'previous-progress.json'),prefix.progressBytes)
 writeFileSync(resolve(output,'previous-vectors.f32'),prefix.vectorBytes)
}
const prior=JSON.parse(readFileSync('output/model-service/preflights/run-49f178ea6173/results.json'))
assert.equal(prior.success,true);assert.equal(prior.native.dimension,4096)
assert.equal(prior.native.receipt_shape.native_model,'Qwen/Qwen3-Embedding-8B')
assert.equal(hash(readFileSync('output/model-service/preflights/run-49f178ea6173/vector.f32')),prior.native.vector_sha256)
const binding=budget.projectBinding(),initial=budget.status()
const files=['budget.py','embeddings.py','google_embeddings.py','development_probe.py','development_calibration.py','development_calibration_batch.py']
const sources=[...files.map(f=>'model-service/'+f),'model-service/project_ledger_volume.py','scripts/model-budget-project.mjs',
 'scripts/run-development-calibration.mjs','scripts/prepare-development-calibration.py','scripts/development-calibration-recovery.mjs',contractPath,recoveryContractPath,'docs/contracts/model-budget/embedding-response-identity.json','docs/contracts/model-budget/dns-v2.json']
const report={scope:'Explicit real development358 inputs/90 batches; not formal/runtime quality',created_utc:new Date().toISOString(),plan_sha256:planSha,before:initial,
 sources:sources.map(path=>({path,sha256:hash(readFileSync(path))})),cleanup:[]}
report.inherited_batches=prefix?.startBatch??0
if(prefix)report.previous_directory=prefix.previousDirectory
for(const source of report.sources){const target=resolve(output,'source-retained',source.path);mkdirSync(resolve(target,'..'),{recursive:true});copyFileSync(source.path,target);assert.equal(hash(readFileSync(target)),source.sha256)}
writeFileSync(resolve(output,'preparation.json'),JSON.stringify(report,null,2)+'\n')
const tc=JSON.parse(readFileSync('scripts/toolchain.json')),name='campus-semantic-development-'+id
let networkId,containerId,claimed
try{
 const ids=budget.command(['network','ls','--format','{{.ID}}']).trim().split(/\s+/).filter(Boolean)
 const networks=ids.length?JSON.parse(budget.command(['network','inspect',...ids])):[]
 const occupied=networks.flatMap(n=>n.IPAM.Config??[]).map(c=>c.Subnet).filter(s=>s&&/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(s))
 const subnet=verificationSubnets(occupied,1)[0]
 networkId=budget.command(['network','create','--driver','bridge','--subnet',subnet,'--label','campus.semantic.development='+id,name]).trim()
 const network=JSON.parse(budget.command(['network','inspect',networkId]))[0]
 assert.equal(network.Labels['campus.semantic.development'],id);assert.equal(network.Internal,false);assert.equal(network.IPAM.Config[0].Subnet,subnet)
 const args=['create','-i','--name',name,'--label','campus.semantic.development='+id,'--network',name,'--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--user','65532:65532','--tmpfs','/tmp:rw,noexec,nosuid,size=16m']
 for(const file of files)args.push('--mount',`type=bind,source=${resolve('model-service',file)},target=/input/${file},readonly`)
 if(prefix)for(const file of ['previous-progress.json','previous-vectors.f32'])args.push('--mount',`type=bind,source=${resolve(output,file)},target=/input/${file},readonly`)
 args.push('--mount',`type=bind,source=${resolve(output,'development-plan.json')},target=/input/development-plan.json,readonly`,
  '--mount',`type=volume,source=${budget.profile.volume},target=/ledger,volume-nocopy`,'--mount',`type=bind,source=${output},target=/output`,
  '--entrypoint','python',tc.documentPythonImage,'-I','-B',prefix?'/input/development_calibration_batch.py':'/input/development_calibration.py')
 containerId=budget.command(args).trim()
 const actual=JSON.parse(budget.command(['inspect',containerId]))[0]
 assert.equal(actual.Config.Image,tc.documentPythonImage);assert.equal(actual.Config.User,'65532:65532')
 assert.equal(actual.HostConfig.ReadonlyRootfs,true);assert.equal(actual.HostConfig.Privileged,false);assert.equal(actual.HostConfig.NetworkMode,name)
 assert.equal(actual.HostConfig.Memory,128*1024*1024);assert.equal(actual.HostConfig.NanoCpus,1e9);assert.equal(actual.HostConfig.PidsLimit,32)
 assert.deepEqual(actual.HostConfig.CapDrop,['ALL']);assert.equal(actual.HostConfig.RestartPolicy.Name,'no')
 assert.ok(actual.HostConfig.SecurityOpt.some(s=>s.startsWith('no-new-privileges')))
 assert.equal(Object.keys(actual.HostConfig.PortBindings??{}).length,0)
 assert.ok(!actual.Config.Env.some(v=>/^(?:HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|MODEL_.*API_KEY)=/i.test(v)))
 assert.equal(actual.Mounts.length,prefix?11:9);assert.equal(actual.Mounts.filter(m=>m.Destination.startsWith('/input/')&&!m.RW).length,prefix?9:7)
 assert.equal(actual.Mounts.filter(m=>m.Type==='volume'&&m.Name===budget.profile.volume&&m.Destination==='/ledger').length,1)
 report.image_id=actual.Image;report.container_id=containerId;report.network_id=networkId
 assert.equal(budget.command(['container','ls','-a','--filter','id='+prior.container_id,'--format','{{.ID}}']).trim(),'')
 claimed=prefix?claimRecovery(budget,root,recoverySha,resolve(recoveryContract.initial_run),{...prefix,runDirectory:output},recoveryContract.legacy_contract_sha256):budget.claimDevelopmentCalibration(hash(readFileSync(contractPath)),planSha,hash(readFileSync('docs/contracts/model-budget/development-probe-v3.json')))
 assert.equal(claimed.binding.identity,binding.identity);report.before=claimed.state
 writeFileSync(resolve(output,'intent.json'),JSON.stringify({...report,attempt_ids:claimed.marker.attempt_ids},null,2)+'\n')
 const request={identity:binding.identity,credential,plan_sha256:planSha,attempt_ids:claimed.marker.attempt_ids}
 if(prefix)request.recovery={start_batch:prefix.startBatch,progress_sha256:prefix.prefixProgressSha,vectors_sha256:prefix.prefixVectorsSha}
 const child=spawnSync('docker',['start','-a','-i',containerId],{input:JSON.stringify(request),encoding:'utf8',timeout:900000,maxBuffer:1<<20})
 assert.ok(!(child.stdout??'').includes(credential)&&!(child.stderr??'').includes(credential),'Credential must never be logged')
 const terminal=JSON.parse(budget.command(['inspect',containerId]))[0]
 assert.equal(terminal.State.Running,false)
 report.child_exit_code=child.status;report.container_exit_code=terminal.State.ExitCode
 report.native=JSON.parse(child.stdout)
 const progressBytes=readFileSync(resolve(output,'progress.json'));assert.ok(!progressBytes.toString().includes(credential))
 const progress=JSON.parse(progressBytes)
 report.success=child.status===0&&terminal.State.ExitCode===0&&progress.success===true
 report.completed_batches=progress.batches.filter(b=>b.success).length
 report.authoritative_attempts=budget.tool('attempts',{identity:binding.identity,attempt_ids:claimed.marker.attempt_ids})
 if(claimed.marker.replaced_attempt){
  const retained=budget.tool('attempt',{identity:binding.identity,attempt_id:claimed.marker.replaced_attempt})
  assert.deepEqual(retained.attempt,claimed.priorAttempt,'Prior fees/holds must remain unchanged')
  report.retained_prior_attempt={attempt:retained.attempt,state:retained.state}
 }
 if(report.success){
  assert.equal(progress.plan_sha256,planSha);assert.equal(progress.batches.length,90);assert.equal(progress.vectors.length,358)
  assert.equal(hash(readFileSync(resolve(output,'vectors.f32'))),progress.vectors_sha256)
  assert.equal(lstatSync(resolve(output,'vectors.f32')).size,358*16384)
  let charged=0,allSelected=0
  for(const [number,record] of progress.batches.entries()){
   const identifier=claimed.marker.attempt_ids[number];assert.equal(record.attempt_id,identifier)
   assert.deepEqual(report.authoritative_attempts.attempts[identifier],{state:'settled',reserved:plan.batches[number].items.length*4096,actual:record.usage.budget_units})
   allSelected+=record.usage.budget_units
   if(number>=report.inherited_batches)charged+=record.usage.budget_units
  }
  report.after=budget.status();assert.equal(report.after.charged,report.before.charged+charged);assert.equal(report.after.held,report.before.held)
  report.charged_units=charged;report.selected_vector_charged_units=allSelected;report.actual_fees_verified=true
 }
}catch{
 report.success=false;report.error='Development run unavailable; retain durable fees/holds, no automatic retry'
}finally{
 for(const [type,identifier] of [['container',containerId],['network',networkId]])if(identifier){
  try{
   const inspected=JSON.parse(budget.command(type==='container'?['inspect',identifier]:['network','inspect',identifier]))[0]
   assert.equal(type==='container'?inspected.Config.Labels['campus.semantic.development']:inspected.Labels['campus.semantic.development'],id)
   budget.command(type==='container'?['rm','-f',identifier]:['network','rm',identifier]);report.cleanup.push({type,exit_code:0})
  }catch{report.success=false;report.cleanup.push({type,exit_code:1})}
 }
 report.after=budget.status();report.source_unchanged=report.sources.every(s=>hash(readFileSync(s.path))===s.sha256)&&hash(readFileSync(resolve(output,'development-plan.json')))===planSha
 if(!report.source_unchanged)report.success=false
 writeFileSync(resolve(output,'results.json'),JSON.stringify(report,null,2)+'\n')
}
console.log(JSON.stringify({directory:output,success:report.success,completed_batches:report.completed_batches,after:report.after}))
process.exitCode=report.success?0:1
