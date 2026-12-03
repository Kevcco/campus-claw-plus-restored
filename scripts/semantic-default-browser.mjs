import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { parseEnv } from 'node:util'
import { spawnSync } from 'node:child_process'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import { ProjectBudget } from './model-budget-project.mjs'
import { loadSemanticContracts } from './semantic-contract.mjs'

export const browserPlanPath = 'docs/contracts/semantic-v1/default-browser-v1.json'
export const browserParent = resolve('output/semantic-default-browser')
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')
export const browserPlanPathFor = version => {
  assert.ok([1, 2, 3, 4, 5, 6, 7].includes(version)); return `docs/contracts/semantic-v1/default-browser-v${version}.json`
}
export function validateBrowserPaidPredecessor(previous,marker,claim,receipt,budget){
  assert.equal(previous.exit_code,1);assert.equal(previous.source_unchanged,true);assert.equal(previous.private_configuration_unchanged,true)
  assert.equal(marker.phase,'runtime-ready');assert.match(claim.id,/^campus-wiring-[a-f0-9]{12}$/)
  assert.equal(marker.parent_pid,claim.parent_pid);assert.equal(marker.plan_sha256,claim.plan_sha256)
  assert.deepEqual(previous.results.map(r=>[r.name,r.exitCode]),[['audits',0],['runtime',1]])
  assert.deepEqual(previous.budget_after,budget);assert.deepEqual(receipt.budget_after,budget)
  assert.deepEqual(receipt.budget_before,previous.budget_before)
  assert.deepEqual(receipt.calls.map(r=>[r.purpose,r.status,r.attempt_state,r.budget_units]),[['document',200,'settled',4],['query',504,'unknown',null]])
  assert.equal(budget.charged-previous.budget_before.charged,4)
  assert.equal(budget.held-previous.budget_before.held,4096)
}
export function validateBrowserEmptyPredecessor(previous,marker,claim,receipt,browser,budget){
  assert.equal(previous.exit_code,1);assert.equal(previous.source_unchanged,true);assert.equal(previous.private_configuration_unchanged,true)
  assert.equal(marker.phase,'runtime-ready');assert.match(claim.id,/^campus-wiring-[a-f0-9]{12}$/)
  assert.equal(marker.parent_pid,claim.parent_pid);assert.equal(marker.plan_sha256,claim.plan_sha256)
  assert.deepEqual(previous.results.map(r=>[r.name,r.exitCode]),[['audits',0],['runtime',1]])
  assert.deepEqual(previous.budget_after,budget);assert.deepEqual(receipt.budget_after,budget);assert.deepEqual(receipt.budget_before,previous.budget_before)
  assert.deepEqual(receipt.calls.map(r=>[r.purpose,r.status,r.attempt_state,r.budget_units]),[['document',200,'settled',4],['query',200,'settled',6]])
  assert.equal(budget.charged-previous.budget_before.charged,10);assert.equal(budget.held,previous.budget_before.held)
  assert.equal(browser.exit_code,1)
  const searches=browser.responses.filter(r=>r.path==='/api/v1/document-search')
  assert.equal(searches.length,1);assert.equal(searches[0].status,200);assert.equal(searches[0].body.mode,'vector');assert.deepEqual(searches[0].body.items,[])
}
export function validateBrowserCitationPredecessor(previous,marker,claim,receipt,browser,budget){
  assert.equal(previous.exit_code,1);assert.equal(previous.source_unchanged,true);assert.equal(previous.private_configuration_unchanged,true)
  assert.equal(marker.phase,'runtime-ready');assert.match(claim.id,/^campus-wiring-[a-f0-9]{12}$/)
  assert.equal(marker.parent_pid,claim.parent_pid);assert.equal(marker.plan_sha256,claim.plan_sha256)
  assert.deepEqual(previous.results.map(r=>[r.name,r.exitCode]),[['audits',0],['runtime',1]])
  assert.deepEqual(previous.budget_after,budget);assert.deepEqual(receipt.budget_after,budget);assert.deepEqual(receipt.budget_before,previous.budget_before)
  assert.deepEqual(receipt.calls.map(r=>[r.purpose,r.status,r.attempt_state,r.budget_units]),[['document',200,'settled',4],['query',200,'settled',6],['document',200,'settled',4],['query',200,'settled',6]])
  assert.equal(budget.charged-previous.budget_before.charged,20);assert.equal(budget.held,previous.budget_before.held)
  assert.equal(browser.exit_code,1);assert.equal(browser.error,"'citation'")
  const searches=browser.responses.filter(r=>r.path==='/api/v1/document-search')
  assert.equal(searches.length,2);assert.deepEqual(searches[0].body.items,[])
  assert.equal(searches[1].status,200);assert.equal(searches[1].body.mode,'vector');assert.equal(searches[1].body.items.length,1)
  const item=searches[1].body.items[0];assert.equal(item.document_id,browser.positive_control.document_id)
  assert.ok(item.document_version===1&&typeof item.quote==='string'&&item.url==='/api/v1/documents/'+item.document_id)
  assert.equal(item.citation,undefined);assert.equal(browser.diagnostic.not_a_replacement_pass,true)
}
export function validateLifecycleContract(contract,read=p=>readFileSync(p)){
  assert.equal(contract.status,'owner-frozen-runtime-lifecycle-v1')
  assert.equal(contract.maximum_provider_attempts,5);assert.deepEqual(contract.purposes,['document','query','document','document','query'])
  assert.deepEqual(contract.budgets_ms,{query_model:10000,public_semantic_search:11000,document_model:8000,health:3000,compose_stop:15000,sent_observer:10000,dispatch_to_signal_delay:100,lease:60000,lease_observation_minimum:61000,driver:240000,runtime:590000})
  assert.equal(contract.performance_p95_ms,6000);assert.deepEqual(contract.root_gate_ms,[600000,180000,300000,600000])
  for(const item of [contract.prior_gate,contract.prior_browser]){assert.equal(digest(read(item.path)),item.sha256);assert.equal(JSON.parse(read(item.path)).exit_code,0)}
  assert.ok(contract.app_sources.length>400)
  for(const item of contract.app_sources)assert.equal(digest(read(item.path)),item.sha256,'Application drift after accepted gate: '+item.path)
}
export function validateBrowserSuccessPredecessor(previous,marker,claim,receipt,browser,budget){
  assert.equal(previous.exit_code,0);assert.equal(previous.source_unchanged,true);assert.equal(previous.private_configuration_unchanged,true)
  assert.equal(marker.phase,'runtime-ready');assert.match(claim.id,/^campus-wiring-[a-f0-9]{12}$/)
  assert.equal(marker.parent_pid,claim.parent_pid);assert.equal(marker.plan_sha256,claim.plan_sha256)
  assert.deepEqual(previous.results.map(r=>[r.name,r.exitCode]),[['audits',0],['runtime',0]])
  assert.deepEqual(previous.budget_after,budget);assert.deepEqual(receipt.budget_after,budget);assert.deepEqual(receipt.budget_before,previous.budget_before)
  assert.deepEqual(receipt.calls.map(r=>[r.purpose,r.status,r.attempt_state,r.budget_units]),[['document',200,'settled',4],['query',200,'settled',6],['query',200,'settled',6],['query',200,'settled',6]])
  assert.equal(budget.charged-previous.budget_before.charged,22);assert.equal(budget.held,previous.budget_before.held)
  assert.equal(browser.exit_code,0);assert.equal(browser.positive_control.expected_items,1);assert.deepEqual(browser.page_errors,[])
}
export function reviewLifecycleCalls(calls,before,after){
  assert.deepEqual(calls.map(r=>r.purpose),['document','query','document','document','query'])
  for(const index of [0,3,4]){assert.equal(calls[index].status,200);assert.equal(calls[index].attempt_state,'settled');assert.ok(Number.isInteger(calls[index].prompt_tokens))}
  const stopped=calls[1];assert.ok([503,504].includes(stopped.status));assert.ok(['sent','unknown'].includes(stopped.attempt_state));assert.ok(['headers','body'].includes(stopped.model_timings.stage));assert.ok(Number.isFinite(stopped.model_timings.send_ms))
  const interrupted=calls[2];assert.ok(interrupted.status===200&&interrupted.attempt_state==='settled'||[503,504].includes(interrupted.status)&&['sent','unknown'].includes(interrupted.attempt_state))
  const uncertain=calls.filter(r=>['sent','unknown'].includes(r.attempt_state)).length
  assert.equal(after.held-before.held,4096*uncertain)
  assert.equal(after.charged-before.charged,calls.reduce((n,r)=>n+(r.attempt_state==='settled'?r.budget_units:0),0))
}
export function validateProcessRecoveryContract(contract,read=p=>readFileSync(p)){
  assert.equal(contract.status,'owner-frozen-runtime-process-recovery-v1');assert.equal(contract.maximum_provider_attempts,4)
  assert.deepEqual(contract.purposes,['document','document','document','query'])
  assert.equal(contract.budgets_ms.baseline_ready_to_rebuild_maximum,15000)
  const base=structuredClone(contract);base.status='owner-frozen-runtime-lifecycle-v1';base.maximum_provider_attempts=5;base.purposes=['document','query','document','document','query'];delete base.budgets_ms.baseline_ready_to_rebuild_maximum
  validateLifecycleContract(base,read)
  assert.equal(digest(read(contract.prior_active_stop.path)),contract.prior_active_stop.sha256)
  const previous=JSON.parse(read(contract.prior_active_stop.path));assert.equal(previous.exit_code,1);assert.equal(previous.active_gateway_stop.exit_code,0)
}
export function validateBrowserActiveStopPredecessor(previous,marker,claim,receipt,browser,budget){
  assert.equal(previous.exit_code,1);assert.equal(previous.source_unchanged,true);assert.equal(previous.private_configuration_unchanged,true)
  assert.equal(marker.phase,'runtime-ready');assert.match(claim.id,/^campus-wiring-[a-f0-9]{12}$/)
  assert.equal(marker.parent_pid,claim.parent_pid);assert.equal(marker.plan_sha256,claim.plan_sha256)
  assert.deepEqual(previous.results.map(r=>[r.name,r.exitCode]),[['audits',0],['runtime',1]])
  assert.deepEqual(previous.budget_after,budget);assert.deepEqual(receipt.budget_after,budget);assert.deepEqual(receipt.budget_before,previous.budget_before)
  assert.deepEqual(receipt.calls.map(r=>[r.purpose,r.status,r.attempt_state,r.budget_units]),[['document',200,'settled',4],['query',503,'unknown',null],['document',503,'canceled',null]])
  assert.equal(budget.charged-previous.budget_before.charged,4);assert.equal(budget.held-previous.budget_before.held,4096)
  assert.equal(receipt.calls[1].model_timings.stage,'headers');assert.ok(Number.isFinite(receipt.calls[1].model_timings.send_ms))
  assert.equal(receipt.calls[2].model_timings.stage,'connect_tls');assert.equal(browser.exit_code,1)
  assert.deepEqual(browser.lifecycle.gateway_exit,{exit_code:0,oom_killed:false});assert.ok(browser.lifecycle.gateway_stop_ms<15000)
  assert.equal(browser.lifecycle.backend_kill,undefined,'OS kill must remain unclaimed in failed v6')
}
export function reviewProcessRecoveryCalls(calls,before,after){
  assert.deepEqual(calls.map(r=>r.purpose),['document','document','document','query'])
  for(const index of [0,2,3]){assert.equal(calls[index].status,200);assert.equal(calls[index].attempt_state,'settled');assert.ok(Number.isInteger(calls[index].prompt_tokens))}
  const interrupted=calls[1];assert.ok(interrupted.status===200&&interrupted.attempt_state==='settled'||[503,504].includes(interrupted.status)&&['sent','unknown'].includes(interrupted.attempt_state))
  assert.ok(Number.isFinite(interrupted.model_timings.send_ms)&&interrupted.model_timings.send_ms>=0&&interrupted.model_timings.send_ms<=100)
  assert.ok(['headers','body','decode_and_settle','complete'].includes(interrupted.model_timings.stage))
  const uncertain=calls.filter(r=>['sent','unknown'].includes(r.attempt_state)).length
  assert.equal(after.held-before.held,4096*uncertain)
  assert.equal(after.charged-before.charged,calls.reduce((n,r)=>n+(r.attempt_state==='settled'?r.budget_units:0),0))
}
export function cleanupBrowserBuildTags(id,execute=(args)=>spawnSync('docker',args,{encoding:'utf8',timeout:30000})){
  assert.match(id,/^campus-wiring-[a-f0-9]{12}$/)
  const result=[]
  for(const service of ['mysql','admin','backend','frontend','document-parser','document-ocr','model-gateway']){
    const tag=id+'-'+service+':latest',inspection=execute(['image','inspect','--format','{{json .Config.Labels}}',tag])
    if(inspection.status!==0){assert.match(inspection.stderr??'',/No such|not found/i);result.push({tag,absent:true,ok:true});continue}
    assert.equal(JSON.parse(inspection.stdout)?.['com.docker.compose.project'],id,'Foreign image cannot be removed')
    const removed=execute(['image','rm',tag]);result.push({tag,exit_code:removed.status,ok:removed.status===0})
  }
  return result
}
export function reviewBrowserObservations(proof,events){
  const reviewed=[]
  const keys='ts level module message request_id method path status duration_ms mode outcome decision candidate_count literal_count selected_count top1_cosine top10_cosine gap admission_ms load_ms model_ms rank_ms verify_ms index_ms search_ms'.split(' ').sort()
  for(const response of proof.responses.filter(r=>r.path==='/api/v1/document-search'&&r.body?.mode!=='keyword')){
    assert.match(response.request_id,/^[a-f0-9]{32}$/)
    const found=events.filter(r=>r.module==='semantic'&&r.request_id===response.request_id)
    assert.equal(found.length,1,'Exactly one server-owned numeric search event')
    const row=found[0];assert.deepEqual(Object.keys(row).sort(),keys)
    assert.equal(row.status,response.status);assert.equal(row.message,'semantic search evaluated');assert.equal(row.path,'/api/v1/document-search');assert.equal(row.method,'GET')
    assert.ok(['vector','hybrid'].includes(row.mode));assert.ok(['success','error'].includes(row.outcome))
    assert.ok(['not_ranked','empty_index','below_cosine','below_gap','eligible','unsupported_numbers'].includes(row.decision))
    for(const key of ['duration_ms','admission_ms','load_ms','model_ms','rank_ms','verify_ms','index_ms','search_ms'])assert.ok(Number.isFinite(row[key])&&row[key]>=0,'Finite numeric phase required: '+key)
    for(const key of ['candidate_count','literal_count','selected_count'])assert.ok(Number.isSafeInteger(row[key])&&row[key]>=0)
    assert.ok(row.selected_count<=10&&row.literal_count<=Math.min(100,row.candidate_count))
    for(const key of ['top1_cosine','top10_cosine','gap'])assert.ok(row[key]===null||Number.isFinite(row[key]))
    assert.ok(Math.abs(row.index_ms-row.load_ms-row.rank_ms-row.verify_ms)<.001)
    if(response.status===200){
      assert.equal(row.outcome,'success');assert.equal(row.selected_count,response.body.items.length)
      if(row.candidate_count>0){
        assert.ok(row.top1_cosine!==null&&row.top10_cosine!==null&&row.gap!==null)
        assert.ok(Math.abs(row.top1_cosine-row.top10_cosine-row.gap)<1e-8)
        const expected=row.top1_cosine<.65?'below_cosine':row.gap<.08?'below_gap':'eligible'
        if(row.decision==='unsupported_numbers'){assert.equal(expected,'eligible');assert.ok(row.mode==='vector'?row.selected_count===0:row.selected_count<=row.literal_count)}else assert.equal(row.decision,expected,'Frozen rejection decision must match observed numbers')
      }else assert.equal(row.decision,'empty_index')
    }else assert.equal(row.outcome,'error')
    reviewed.push(row)
  }
  return {exit_code:0,events:reviewed,successful_model_queries:reviewed.filter(r=>r.status===200&&r.candidate_count>0&&r.model_ms>0).length,
    scope:'numeric observations only; technical success is not a retrieval-quality pass'}
}
export function validateBrowserPredecessor(previous, marker, expectedBudget, claimed) {
  assert.equal(claimed, false, 'A prior runtime claim cannot be repeated')
  assert.equal(previous.exit_code, 1)
  assert.equal(previous.source_unchanged, true); assert.equal(previous.private_configuration_unchanged, true)
  assert.equal(previous.runtime, undefined)
  assert.equal(previous.results.length, 1)
  assert.deepEqual([previous.results[0].name, previous.results[0].exitCode, previous.results[0].reason], ['audits', 1, 'failed'])
  assert.deepEqual(previous.budget_before, expectedBudget); assert.deepEqual(previous.budget_after, expectedBudget)
  assert.equal(marker.phase, 'auditing'); assert.ok(Number.isInteger(marker.parent_pid) && marker.parent_pid > 0)
}
export function validateBrowserPlan(plan, read = p => readFileSync(p), version = 1) {
  assert.equal(plan.status, `owner-frozen-local-default-browser-v${version}`)
  assert.equal(plan.maximum_provider_attempts, version===6?5:version===4?6:4)
  assert.deepEqual(plan.purposes, version===7?['document','document','document','query']:version===6?['document','query','document','document','query']:version===4?['document','query','document','query','query','query']:['document', 'query', 'query', 'query'])
  assert.equal(plan.source_documents, [4,6,7].includes(version)?2:1); assert.equal(plan.source_chunks, [4,6,7].includes(version)?2:1)
  assert.equal(plan.source, '学习资料检索验证：任课教师上传并发布课程阅读资料，学生可以按问题找到本班材料的原文段落。')
  assert.equal(plan.profile, 'docs/contracts/semantic-v1/profile-v1.json')
  assert.equal(digest(read(plan.profile)), plan.profile_sha256)
  assert.equal(digest(read(plan.preflight)), plan.preflight_sha256)
  const proof = JSON.parse(read(plan.preflight))
  assert.equal(proof.exit_code, 0); assert.equal(proof.source_unchanged, true)
  assert.deepEqual(proof.default, { target: 9, current_operations: 37, active_blank_keys: 25, artifacts: 7 })
  if(version>=3){
    assert.equal(plan.authorization,'docs/contracts/semantic-v1/query-latency-v3.json')
    assert.equal(digest(read(plan.authorization)),plan.authorization_sha256)
    const wait=JSON.parse(read(plan.authorization));assert.equal(wait.status,'user-authorized-query-wait-v3')
    assert.equal(wait.budgets_ms.query_model,10000);assert.equal(wait.budgets_ms.public_semantic_search,11000);assert.equal(wait.performance.p95_upper_ms,6000)
    assert.deepEqual(proof.stages.map(s=>[s.name,s.exitCode]),[['embedding',0],['gateway',0],['backend',0],['client',0],['contracts',0]])
    assert.ok(proof.sources.length>0)
    for(const input of proof.sources)assert.equal(digest(read(input.path)),input.sha256,'Paid browser preflight source drift: '+input.path)
    const predecessor=version===7?6:version===6?5:version===5?4:version===4?3:2
    assert.equal(plan.predecessor.result,`output/semantic-default-browser/results-v${predecessor}.json`)
    assert.equal(plan.predecessor.marker,`output/semantic-default-browser/attempt-v${predecessor}.json`)
    assert.equal(plan.predecessor.claim,`output/semantic-default-browser/claim-v${predecessor}.json`)
    for(const name of version>=4?['result','marker','claim','receipt','browser']:['result','marker','claim','receipt'])assert.equal(digest(read(plan.predecessor[name])),plan.predecessor[name+'_sha256'])
    const claim=JSON.parse(read(plan.predecessor.claim))
    assert.equal(plan.predecessor.receipt,`output/semantic-default-browser/${claim.id}/receipts.json`)
    if(version===3)validateBrowserPaidPredecessor(JSON.parse(read(plan.predecessor.result)),JSON.parse(read(plan.predecessor.marker)),claim,JSON.parse(read(plan.predecessor.receipt)),plan.budget_before)
    else{
      assert.equal(plan.predecessor.browser,`output/semantic-default-browser/${claim.id}/results.json`)
      const validatePrevious=version===7?validateBrowserActiveStopPredecessor:version===6?validateBrowserSuccessPredecessor:version===5?validateBrowserCitationPredecessor:validateBrowserEmptyPredecessor
      validatePrevious(JSON.parse(read(plan.predecessor.result)),JSON.parse(read(plan.predecessor.marker)),claim,JSON.parse(read(plan.predecessor.receipt)),JSON.parse(read(plan.predecessor.browser)),plan.budget_before)
      assert.equal(plan.input_control,'docs/contracts/semantic-v1/browser-input-control-v1.json');assert.equal(digest(read(plan.input_control)),plan.input_control_sha256)
      const control=JSON.parse(read(plan.input_control));assert.equal(control.status,'owner-frozen-browser-input-control-v1')
      assert.equal(control.primary_title,'真实智能检索浏览器验收资料');assert.equal(control.control_title,'合成运行管线');assert.equal(control.source,plan.source)
      assert.equal(digest(read(control.control_origin.evidence)),control.control_origin.sha256)
    }
  }else assert.deepEqual(proof.stages.map(s => [s.name, s.exitCode]), [['check', 0], ['audit', 0], ['secret-scan', 0]])
  if (version === 2) {
    assert.equal(plan.predecessor.result, 'output/semantic-default-browser/results-v1.json')
    assert.equal(plan.predecessor.marker, 'output/semantic-default-browser/attempt-v1.json')
    assert.equal(digest(read(plan.predecessor.result)), plan.predecessor.result_sha256)
    assert.equal(digest(read(plan.predecessor.marker)), plan.predecessor.marker_sha256)
    validateBrowserPredecessor(JSON.parse(read(plan.predecessor.result)), JSON.parse(read(plan.predecessor.marker)),
      plan.budget_before, existsSync(browserParent + '/claim-v1.json'))
    assert.equal(digest(read(plan.maintenance.report)), plan.maintenance.sha256)
    const maintenance = JSON.parse(read(plan.maintenance.report))
    assert.equal(maintenance.exit_code, 0); assert.equal(maintenance.stage.exitCode, 0); assert.equal(maintenance.source_unchanged, true)
    assert.deepEqual(maintenance.budget_before, plan.budget_before); assert.deepEqual(maintenance.budget_after, plan.budget_before)
    for (const name of ['mysql', 'frontend']) assert.equal(digest(read(plan.maintenance[name + '_contract'])), plan.maintenance[name + '_contract_sha256'])
  }
  if(version===6){assert.equal(plan.lifecycle,'docs/contracts/semantic-v1/runtime-lifecycle-v1.json');assert.equal(digest(read(plan.lifecycle)),plan.lifecycle_sha256);validateLifecycleContract(JSON.parse(read(plan.lifecycle)),read)}
  if(version===7){assert.equal(plan.lifecycle,'docs/contracts/semantic-v1/runtime-process-recovery-v1.json');assert.equal(digest(read(plan.lifecycle)),plan.lifecycle_sha256);validateProcessRecoveryContract(JSON.parse(read(plan.lifecycle)),read)}
  return plan
}
export const loadBrowserPlan = (version = 1) => validateBrowserPlan(JSON.parse(readFileSync(browserPlanPathFor(version))), p => readFileSync(p), version)
export function browserErrorValidator() {
  const errors = new Ajv2020({ strict: false, allErrors: true }); addFormats(errors)
  for (const name of readdirSync('docs/contracts/schemas').filter(n => n.endsWith('.schema.json'))) {
    errors.addSchema(JSON.parse(readFileSync('docs/contracts/schemas/' + name)))
  }
  return errors.getSchema('https://campusclaw.invalid/contracts/v1/Error.schema.json')
}

export function prepareSemanticBrowserFixture({ id, directory, secrets, version = 1 }) {
  assert.match(id, /^campus-wiring-[a-f0-9]{12}$/)
  assert.equal(resolve(directory), resolve('output/identity-wiring', id))
  const planPath = browserPlanPathFor(version), plan = loadBrowserPlan(version), marker = JSON.parse(readFileSync(browserParent + `/attempt-v${version}.json`))
  assert.equal(marker.parent_pid, process.ppid)
  assert.equal(marker.phase, 'runtime-ready')
  assert.equal(marker.plan_sha256, digest(readFileSync(planPath)))
  writeFileSync(browserParent + `/claim-v${version}.json`, JSON.stringify({ id, parent_pid: process.ppid,
    plan_sha256: marker.plan_sha256, time: new Date().toISOString() }) + '\n', { flag: 'wx', mode: 0o600 })
  for (const [from, to] of [['backend.env', 'model-backend.env'], ['gateway.env', 'model-gateway.env']]) {
    const source = resolve('output/model-gateway/runtime', from), target = resolve(directory, to)
    assert.ok(!existsSync(target)); copyFileSync(source, target)
  }
  const backend = parseEnv(readFileSync(resolve(directory, 'model-backend.env'), 'utf8'))
  const gateway = parseEnv(readFileSync(resolve(directory, 'model-gateway.env'), 'utf8'))
  assert.equal(Object.keys(backend).length, 2); assert.equal(Object.keys(gateway).length, 7)
  assert.equal(backend.MODEL_GATEWAY_URL, 'http://model-gateway:8093')
  assert.equal(backend.MODEL_GATEWAY_TOKEN, gateway.MODEL_GATEWAY_TOKEN)
  for (const key of ['MODEL_GATEWAY_TOKEN', 'MODEL_SERVICE_EMBEDDING_API_KEY', 'MODEL_BUDGET_EXPECTED_IDENTITY']) {
    assert.ok(gateway[key]?.length >= 32); secrets.push(gateway[key])
  }
  assert.equal(gateway.MODEL_SERVICE_EMBEDDING_MODEL, 'qwen/qwen3-embedding-8b')
  assert.equal(gateway.MODEL_SERVICE_BUDGET_TOTAL_LIMIT, '20')
  assert.deepEqual(new ProjectBudget().status(), plan.budget_before)
  return { 'model-budget': { external: true, name: 'campusclaw-model-budget-v1' },
    'model-binding': { external: true, name: 'campusclaw-model-runtime-binding-v1' } }
}

export function verifySemanticBrowserIsolation({ id, directory, compose, run, evidence }) {
  const inspect = service => {
    const cid = compose('DI browser resolve ' + service, ['ps', '-q', service]).trim()
    const item = JSON.parse(run('DI browser inspect ' + service, ['inspect', cid]))[0]
    assert.equal(item.Config.Labels['com.docker.compose.project'], id); return item
  }
  const gateway = inspect('model-gateway'), backend = inspect('backend')
  const model = id + '_semantic_model', egress = id + '_semantic_egress'
  assert.deepEqual(Object.keys(gateway.NetworkSettings.Networks).sort(), [model, egress].sort())
  assert.ok(!Object.hasOwn(backend.NetworkSettings.Networks, egress))
  assert.equal(gateway.Config.User, '65532:65532'); assert.equal(gateway.HostConfig.ReadonlyRootfs, true)
  assert.equal(gateway.HostConfig.Memory, 134217728); assert.equal(gateway.HostConfig.MemorySwap, 134217728)
  assert.equal(gateway.HostConfig.NanoCpus, 1e9); assert.equal(gateway.HostConfig.PidsLimit, 32)
  assert.deepEqual(gateway.HostConfig.PortBindings, {})
  const mounts = gateway.Mounts.filter(m => m.Type === 'volume').map(m => [m.Name, m.Destination, m.RW]).sort()
  assert.deepEqual(mounts, [['campusclaw-model-budget-v1', '/ledger', true], ['campusclaw-model-runtime-binding-v1', '/run/model-budget', false]].sort())
  assert.ok(gateway.Mounts.every(m => m.Type === 'volume' || m.Type === 'tmpfs' && m.Destination === '/tmp'))
  for (const [name, members, internal] of [[model, [backend.Id, gateway.Id], true], [egress, [gateway.Id], false]]) {
    const net = JSON.parse(run('DI browser exact network ' + name, ['network', 'inspect', name]))[0]
    assert.equal(net.Internal, internal); assert.deepEqual(Object.keys(net.Containers).sort(), members.sort())
  }
  compose('DI browser real gateway health without model dispatch', ['exec', '-T', 'model-gateway', 'python', '-I', '-B', '/app/gateway_main.py', '--probe'])
  evidence.push({ label: 'DI-SC-23/24 real provider browser isolation', exit_code: 0,
    gateway_image: gateway.Image, backend_image: backend.Image, project_wallet_reused: true,
    model_internal: true, provider_egress_members: ['model-gateway'], backend_public_egress: false, host_ports: false })
}

export async function verifySemanticDefaultBrowser({ id, directory, port, compose, evidence, secrets, version = 1 }) {
  const plan = loadBrowserPlan(version), artifacts = resolve(browserParent, id), work = resolve(directory, 's')
  mkdirSync(artifacts, { recursive: true }); mkdirSync(resolve(work, 'output/local-system'), { recursive: true })
  const backend = resolve(directory, 'backend.env'), previous = readFileSync(backend, 'utf8')
  const origin = 'https://campus.test:' + port
  assert.equal((previous.match(/^AUTH_TRUSTED_ORIGIN=/gm) ?? []).length, 1)
  writeFileSync(backend, previous.replace(/^AUTH_TRUSTED_ORIGIN=.*$/m, 'AUTH_TRUSTED_ORIGIN=' + JSON.stringify(origin)))
  compose('DI browser actual HTTPS origin', ['up', '-d', '--no-deps', '--force-recreate', '--wait', '--wait-timeout', '45', 'backend'])
  const config = resolve(directory, 'semantic-browser.json')
  writeFileSync(config, JSON.stringify({ root: resolve('.'), directory, artifacts, work, origin, id, source: plan.source,version,
    control_title:version>=4?JSON.parse(readFileSync(plan.input_control)).control_title:null,lifecycle:version>=6?plan.lifecycle:null }), { mode: 0o600 })
  const result = spawnSync('python', ['-B', resolve('scripts/verify-semantic-default-browser.py'), config], {
    cwd: work, encoding: 'utf8', timeout: 240000, maxBuffer: 2 << 20, windowsHide: true,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' } })
  const issued = resolve(directory, 'semantic-browser-private.json')
  if (existsSync(issued)) secrets.push(...JSON.parse(readFileSync(issued)))
  const clean = text => secrets.reduce((s, v) => v ? s.replaceAll(v, '<private>') : s, String(text))
  writeFileSync(artifacts + '/driver.txt', clean((result.stdout ?? '') + (result.stderr ?? '')))
  const logs = compose('DI browser actual model receipts', ['logs', '--no-color', '--no-log-prefix', 'model-gateway'])
  assert.ok(secrets.every(value => !logs.includes(value)))
  writeFileSync(artifacts + '/gateway.jsonl', logs)
  const calls = logs.split(/\r?\n/).filter(Boolean).map(s => JSON.parse(s)).filter(r => r.event === 'request_complete' && r.operation === 'embeddings')
  const after = new ProjectBudget().status()
  const receipt = { browser_exit: result.status, calls, budget_before: plan.budget_before, budget_after: after,
    scope: version>=6 ? 'single-use real default HTTPS/provider lifecycle; not formal quality/performance/retained8 HTTPS/full-gate' : 'single-use real default browser; not formal quality/performance/OS kill/full-gate' }
  writeFileSync(artifacts + '/receipts.json', JSON.stringify(receipt, null, 2) + '\n')
  // Preserve the actual SQL snapshot even when the browser/model path failed.
  // Query only this disposable fixture; no model or holder database access.
  const persisted = compose('DI browser actual persisted vectors and settled build intent', ['exec', '-T', 'mysql', 'mysql',
    '--defaults-extra-file=/input/backup-client.cnf', '--batch', '--skip-column-names', 'idf_test_0', '-e',
    "SELECT COUNT(*) FROM semantic_vector_artifacts; SELECT COUNT(*) FROM semantic_embedding_attempts WHERE state='settled'; SELECT COUNT(*) FROM semantic_embedding_attempts WHERE state<>'settled';"])
  const counts = persisted.trim().split(/\s+/).map(Number)
  writeFileSync(artifacts + '/storage-snapshot.json', JSON.stringify({ vector_artifacts: counts[0],
    settled_build_intents: counts[1], uncertain_build_intents: counts[2] }, null, 2) + '\n')
  let numeric
  if(version>=4){
    const logs=compose('DI browser numeric backend observations',['logs','--no-color','--no-log-prefix','backend'])
    assert.ok(secrets.every(value=>!logs.includes(value)))
    for(const text of [plan.source,'真实智能检索浏览器验收资料','合成运行管线'])assert.ok(!logs.includes(text),'Source/query/title must not enter backend logs')
    writeFileSync(artifacts+'/backend.jsonl',logs)
    const body=JSON.parse(readFileSync(artifacts+'/results.json'))
    numeric=reviewBrowserObservations(body,logs.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line)))
    writeFileSync(artifacts+'/numeric-observations.json',JSON.stringify(numeric,null,2)+'\n')
  }
  assert.ok(calls.length<=plan.maximum_provider_attempts,'One-shot provider bound exceeded')
  assert.equal(result.status, 0, 'Default semantic browser failed; see ' + artifacts)
  assert.deepEqual(calls.map(r => r.purpose), plan.purposes)
  if(version===7)reviewProcessRecoveryCalls(calls,plan.budget_before,after)
  else if(version===6)reviewLifecycleCalls(calls,plan.budget_before,after)
  else{
    assert.ok(calls.every(r => r.status === 200 && r.attempt_state === 'settled' && Number.isInteger(r.prompt_tokens)))
    assert.equal(after.held, plan.budget_before.held)
    assert.equal(after.charged - plan.budget_before.charged, calls.reduce((sum, r) => sum + r.budget_units, 0))
  }
  const proof = JSON.parse(readFileSync(artifacts + '/results.json'))
  assert.equal(proof.exit_code, 0); assert.equal(proof.tls_errors_ignored, false)
  assert.deepEqual(proof.page_errors, [])
  if(version===4){
    assert.equal(proof.diagnostic.not_a_replacement_pass,true)
    assert.equal(proof.positive_control.expected_items,1)
    assert.equal(numeric.successful_model_queries,4)
  }
  if(version===5){assert.equal(proof.positive_control.expected_items,1);assert.equal(numeric.successful_model_queries,3)}
  if(version===7)assert.ok(proof.lifecycle.baseline_ready_to_rebuild_ms<15000)
  if(version===6||version===7){assert.equal(numeric.successful_model_queries,1);assert.equal(proof.lifecycle.backend_kill.exit_code,137);assert.equal(proof.lifecycle.backend_kill.oom_killed,false);assert.ok(proof.lifecycle.lease_observed_ms>=61000);assert.equal(proof.lifecycle.automatic_model_dispatches,0)}
  const contracts = await loadSemanticContracts(), validateError = browserErrorValidator()
  let dual = 0
  for (const row of proof.responses) {
    if (!contracts.public.api.paths[row.path]?.[row.method] || row.body?.mode === 'keyword') continue
    const schema = row.path === '/api/v1/document-search' ? 'Search' : row.method === 'post' ? 'Accepted' : 'Status'
    const raw = row.status < 300 ? contracts.public.direct[schema] : validateError
    assert.ok(raw(row.body), 'Direct actual browser response rejected: ' + row.path)
    assert.ok(contracts.public.response(row.path, row.method, String(row.status))(row.body), 'OpenAPI actual browser response rejected: ' + row.path)
    dual++
  }
  assert.ok(dual >= 10, 'Actual semantic responses must be retained and validated')
  const expectedArtifacts=[4,6,7].includes(version)?2:1
  assert.deepEqual(counts, [expectedArtifacts, expectedArtifacts, version>=6?1:0])
  writeFileSync(artifacts + '/contract-and-storage.json', JSON.stringify({ dual_path_responses: dual, vector_artifacts: expectedArtifacts,
    settled_build_intents: expectedArtifacts, uncertain_build_intents: version>=6?1:0 }, null, 2) + '\n')
  evidence.push({ label: 'DI-SC-13/20/22/23/24 real default semantic browser', exit_code: 0,
    artifacts, cases: proof.cases, screenshots: proof.screenshots, model_calls: calls.length, budget_after: after,
    dual_path_responses: dual, vector_artifacts: expectedArtifacts, settled_build_intents: expectedArtifacts })
}
