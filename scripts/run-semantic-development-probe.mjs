import assert from 'node:assert/strict'
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {ProjectBudget} from './model-budget-project.mjs'
import {parseSemanticProbeConfig} from './semantic-probe-config.mjs'
import {verificationSubnets} from './verification-subnets.mjs'

assert.equal(process.argv.length,2,'No model/path/budget/retry options')
const budget=new ProjectBudget(),id=randomBytes(6).toString('hex')
const output=resolve('output/model-service/preflights/run-'+id)
mkdirSync(output,{recursive:true,mode:0o700})
const hash=b=>createHash('sha256').update(b).digest('hex')
const contractPath='docs/contracts/model-budget/development-probe-v3.json'
const contract=JSON.parse(readFileSync(contractPath))
assert.equal(contract.paid_model_calls_authorized,1)
const tc=JSON.parse(readFileSync('scripts/toolchain.json'))
const secretFile=resolve('output/model-service/.env')
assert.ok(lstatSync(secretFile).isFile() && !lstatSync(secretFile).isSymbolicLink() && lstatSync(secretFile).size<=65536)
const {credential}=parseSemanticProbeConfig(readFileSync(secretFile,'utf8'))
const prepared=spawnSync('python',['-B','scripts/prepare-semantic-development-probe.py','document-parser/testdata/semantic-v2/candidate-inputs.zip'],{encoding:'utf8',timeout:10000,maxBuffer:32768})
assert.equal(prepared.status,0,'Fixed development input preparation failed')
const input=JSON.parse(prepared.stdout)
assert.equal(input.input_sha256,contract.input.input_sha256);assert.equal(input.cohort,'development')
const binding=budget.projectBinding(),initialState=budget.status()
const network='campus-semantic-probe-'+id,container=network+'-client'
let networkId,containerId,terminal
const report={scope:'Explicit once-only development probe v3 after a settled paid diagnosis; not semantic quality',created_utc:new Date().toISOString(),input_sha256:input.input_sha256,chunk:input.chunk_key,before:initialState,sources:['model-service/budget.py','model-service/embeddings.py','model-service/google_embeddings.py','model-service/development_probe.py','scripts/run-semantic-development-probe.mjs','scripts/model-budget-project.mjs','model-service/project_ledger_volume.py','docs/contracts/model-budget/embedding-response-identity.json','docs/contracts/model-budget/dns-v2.json',contractPath].map(path=>({path,sha256:hash(readFileSync(path))})),cleanup:[]}
writeFileSync(resolve(output,'preparation.json'),JSON.stringify(report,null,2)+'\n')
try{
 const networks=budget.command(['network','ls','--format','{{.ID}}']).trim().split(/\s+/).filter(Boolean)
 const existing=networks.length?JSON.parse(budget.command(['network','inspect',...networks])):[]
 const occupied=existing.flatMap(n=>n.IPAM.Config??[]).map(c=>c.Subnet).filter(s=>s&&/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(s))
 const subnet=verificationSubnets(occupied,1)[0]
 networkId=budget.command(['network','create','--driver','bridge','--subnet',subnet,'--label','campus.semantic.probe='+id,network]).trim()
 const net=JSON.parse(budget.command(['network','inspect',networkId]))[0]
 assert.equal(net.Labels['campus.semantic.probe'],id);assert.equal(net.Internal,false);assert.equal(net.IPAM.Config[0].Subnet,subnet)
 const args=['create','-i','--name',container,'--label','campus.semantic.probe='+id,'--network',network,'--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--memory','128m','--cpus','1','--pids-limit','32','--user','65532:65532','--tmpfs','/tmp:rw,noexec,nosuid,size=16m']
 for(const file of ['budget.py','embeddings.py','google_embeddings.py','development_probe.py'])args.push('--mount',`type=bind,source=${resolve('model-service',file)},target=/input/${file},readonly`)
 args.push('--mount',`type=volume,source=${budget.profile.volume},target=/ledger,volume-nocopy`,'--mount',`type=bind,source=${output},target=/output`,'--entrypoint','python',tc.documentPythonImage,'-I','-B','/input/development_probe.py')
 containerId=budget.command(args).trim()
 const before=JSON.parse(budget.command(['inspect',containerId]))[0]
 assert.equal(before.Config.User,'65532:65532');assert.equal(before.HostConfig.ReadonlyRootfs,true)
 assert.equal(before.HostConfig.Privileged,false);assert.equal(before.HostConfig.NetworkMode,network)
 assert.equal(before.HostConfig.Memory,128*1024*1024);assert.equal(before.HostConfig.NanoCpus,1e9);assert.equal(before.HostConfig.PidsLimit,32)
 assert.deepEqual(before.HostConfig.CapDrop,['ALL']);assert.equal(before.HostConfig.RestartPolicy.Name,'no')
 assert.ok(before.HostConfig.SecurityOpt.some(s=>s.startsWith('no-new-privileges')))
 assert.ok(!before.Config.Env.some(v=>/^(?:HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|MODEL_.*API_KEY)=/i.test(v)))
 assert.equal(Object.keys(before.HostConfig.PortBindings??{}).length,0)
 assert.equal(before.Mounts.length,6)
 assert.equal(before.Mounts.filter(m=>m.Type==='volume'&&m.Name===budget.profile.volume&&m.Destination==='/ledger').length,1)
 assert.ok(before.Mounts.filter(m=>m.Destination.startsWith('/input/')).every(m=>m.RW===false))
 report.image_id=before.Image;report.network={id:networkId,subnet};report.container_id=containerId
 const prior=JSON.parse(readFileSync(contract.prior_settled.results))
 assert.equal(prior.child_exit_code,1);assert.equal(prior.container_exit_code,1);assert.equal(prior.native.error,'model response invalid')
 assert.deepEqual(prior.native.attempt,{state:'settled',reserved:4096,actual:6})
 const claimed=budget.claimEmbeddingProbeV3(hash(readFileSync(contractPath)),input.input_sha256,contract.prior_settled.contract_sha256,prior.container_id)
 assert.equal(claimed.binding.identity,binding.identity)
 report.before=claimed.state
 writeFileSync(resolve(output,'intent.json'),JSON.stringify({...report,attempt_id:claimed.marker.attempt_id},null,2)+'\n')
 const request={identity:claimed.binding.identity,attempt_id:claimed.marker.attempt_id,credential,input:input.input,input_sha256:input.input_sha256}
 const result=spawnSync('docker',['start','-a','-i',containerId],{input:JSON.stringify(request),encoding:'utf8',timeout:30000,maxBuffer:1<<20})
 assert.ok(!(result.stdout??'').includes(credential)&&!(result.stderr??'').includes(credential),'Credential must never be logged')
 terminal=JSON.parse(budget.command(['inspect',containerId]))[0]
 assert.equal(terminal.State.Running,false)
 report.child_exit_code=result.status;report.container_exit_code=terminal.State.ExitCode
 report.native=JSON.parse(result.stdout)
 report.after=budget.status()
 report.success=result.status===0&&terminal.State.ExitCode===0&&report.native.success===true
}catch{
 report.success=false;report.error='Development probe unavailable; no automatic retry or budget reset'
}finally{
 if(containerId){
  const own=JSON.parse(budget.command(['inspect',containerId]))[0];assert.equal(own.Config.Labels['campus.semantic.probe'],id)
  budget.command(['rm','-f',containerId]);report.cleanup.push({resource:'owned probe container',exit_code:0})
 }
 if(networkId){
  const own=JSON.parse(budget.command(['network','inspect',networkId]))[0];assert.equal(own.Labels['campus.semantic.probe'],id)
  budget.command(['network','rm',networkId]);report.cleanup.push({resource:'owned probe network',exit_code:0})
 }
 report.after=budget.status()
 report.source_unchanged=report.sources.every(s=>hash(readFileSync(s.path))===s.sha256)
 assert.ok(report.source_unchanged)
 writeFileSync(resolve(output,'results.json'),JSON.stringify(report,null,2)+'\n')
}
console.log(JSON.stringify({directory:output,success:report.success,after:report.after}))
process.exitCode=report.success?0:1
