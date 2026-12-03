import {readPreDNSApplication} from './dns-preparation-history.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { browserPlanPath, loadBrowserPlan, validateBrowserPlan, validateBrowserPredecessor, browserErrorValidator,validateBrowserPaidPredecessor,validateBrowserEmptyPredecessor,cleanupBrowserBuildTags,digest,reviewBrowserObservations,validateBrowserCitationPredecessor } from './semantic-default-browser.mjs'

test('DI-SC-13/20/24 exact one-shot default browser plan binds profile, four sends and prior prefix', () => {
  loadBrowserPlan()
  for (const change of [p => p.maximum_provider_attempts++, p => p.purposes.reverse(), p => p.source_chunks++, p => p.source += 'drift', p => p.profile_sha256 = '0'.repeat(64), p => p.preflight_sha256 = '0'.repeat(64)]) {
    const p = JSON.parse(readFileSync(browserPlanPath)); change(p)
    assert.throws(() => validateBrowserPlan(p))
  }
})

test('DI-SC-24 direct browser mode cannot bypass audited one-shot parent before fixture creation', () => {
  const child = spawnSync(process.execPath, ['scripts/verify-identity-wiring.mjs', '--semantic-browser-proof'], { encoding: 'utf8', timeout: 30000 })
  assert.equal(child.status, 1)
  assert.match(child.stderr, /audited one-shot runner/)
})

test('DI-SC-22/23 actual common error validator rejects leaked fields and invalid shapes', () => {
  const validate = browserErrorValidator()
  const good = { error: { code: 'FORBIDDEN', message: '请求未完成', fields: [], details: null }, request_id: 'a'.repeat(32) }
  assert.equal(validate(good), true)
  assert.equal(validate({ ...good, source: 'must not leak' }), false)
})

test('DI-SC-24 browser continuation requires an exact unpaid audit failure and rejects any runtime or uncertain fee', () => {
  const budget = loadBrowserPlan().budget_before
  // Ordinary check/CI needs no ignored runtime history or real wallet files.
  const previous = { exit_code: 1, source_unchanged: true, private_configuration_unchanged: true,
    results: [{ name: 'audits', exitCode: 1, reason: 'failed' }],
    budget_before: structuredClone(budget), budget_after: structuredClone(budget) }
  const marker = { parent_pid: 123, phase: 'auditing' }
  validateBrowserPredecessor(previous, marker, budget, false)
  for (const mutate of [p => p.budget_after.held++, p => p.budget_after.charged++, p => p.runtime = {}, p => p.source_unchanged = false, p => p.results.push({ name: 'runtime', exitCode: 0 })]) {
    const bad = structuredClone(previous); mutate(bad)
    assert.throws(() => validateBrowserPredecessor(bad, marker, budget, false))
  }
  assert.throws(() => validateBrowserPredecessor(previous, marker, budget, true))
  assert.throws(() => validateBrowserPredecessor(previous, { ...marker, phase: 'runtime-ready' }, budget, false))
})

test('DI-SC-24 user-authorized new plan preserves paid failure and complete unknown hold; never labels it unsent',()=>{
 const before={charged:2816,held:73728},after={charged:2820,held:77824}
 const previous={exit_code:1,source_unchanged:true,private_configuration_unchanged:true,results:[{name:'audits',exitCode:0},{name:'runtime',exitCode:1}],budget_before:before,budget_after:after}
 const marker={phase:'runtime-ready',parent_pid:7,plan_sha256:'a'.repeat(64)},claim={id:'campus-wiring-123456abcdef',parent_pid:7,plan_sha256:marker.plan_sha256}
 const receipt={budget_before:before,budget_after:after,calls:[{purpose:'document',status:200,attempt_state:'settled',budget_units:4},{purpose:'query',status:504,attempt_state:'unknown',budget_units:null}]}
 validateBrowserPaidPredecessor(previous,marker,claim,receipt,after)
 for(const mutate of [r=>r.calls.pop(),r=>r.calls[1].attempt_state='settled',r=>r.budget_after.held-=4096]){
  const bad=structuredClone(receipt);mutate(bad);assert.throws(()=>validateBrowserPaidPredecessor(previous,marker,claim,bad,after))
 }
 assert.throws(()=>validateBrowserPaidPredecessor(previous,marker,{...claim,parent_pid:8},receipt,after))
})
test('DI-SC-24 browser build cleanup names exact seven project tags and refuses foreign ownership',()=>{
 const id='campus-wiring-123456abcdef',removed=[]
 const rows=cleanupBrowserBuildTags(id,args=>args[1]==='inspect'?{status:0,stdout:JSON.stringify({'com.docker.compose.project':id})}:(removed.push(args[2]),{status:0}))
 assert.equal(rows.length,7);assert.equal(removed.length,7);assert.equal(new Set(removed).size,7)
 assert.ok(removed.every(t=>t.startsWith(id+'-')&&t.endsWith(':latest')))
 assert.throws(()=>cleanupBrowserBuildTags(id,()=>({status:0,stdout:JSON.stringify({'com.docker.compose.project':'unrelated'})})))
})

test('DI-SC-24 v3 full paid-plan validation binds new tested bytes and exact prior paid failure',()=>{
 const plan=structuredClone(loadBrowserPlan()),map=new Map(),put=(path,value)=>{const bytes=Buffer.from(JSON.stringify(value));map.set(path,bytes);return digest(bytes)}
 const after={currency:'CNY',limit_units:20000000,charged:2820,held:77824,available:19919356,breached:false},before={...after,charged:2816,held:73728,available:19923456}
 plan.status='owner-frozen-local-default-browser-v3';plan.authorization='docs/contracts/semantic-v1/query-latency-v3.json';plan.authorization_sha256=digest(readFileSync(plan.authorization));plan.budget_before=after
 const source='model-service/gateway_core.py'
 plan.preflight='fixture-proof.json';plan.preflight_sha256=put(plan.preflight,{exit_code:0,source_unchanged:true,default:{target:9,current_operations:37,active_blank_keys:25,artifacts:7},stages:['embedding','gateway','backend','client','contracts'].map(name=>({name,exitCode:0})),sources:[{path:source,sha256:digest(readFileSync(source))}]})
 const marker={phase:'runtime-ready',parent_pid:7,plan_sha256:'a'.repeat(64)},claim={id:'campus-wiring-123456abcdef',parent_pid:7,plan_sha256:marker.plan_sha256}
 const previous={exit_code:1,source_unchanged:true,private_configuration_unchanged:true,results:[{name:'audits',exitCode:0},{name:'runtime',exitCode:1}],budget_before:before,budget_after:after}
 const receipt={budget_before:before,budget_after:after,calls:[{purpose:'document',status:200,attempt_state:'settled',budget_units:4},{purpose:'query',status:504,attempt_state:'unknown',budget_units:null}]}
 plan.predecessor={result:'output/semantic-default-browser/results-v2.json',marker:'output/semantic-default-browser/attempt-v2.json',claim:'output/semantic-default-browser/claim-v2.json',receipt:'output/semantic-default-browser/'+claim.id+'/receipts.json'}
 for(const [name,value] of Object.entries({result:previous,marker,claim,receipt}))plan.predecessor[name+'_sha256']=put(plan.predecessor[name],value)
 const read=path=>map.get(path)??readFileSync(path)
 validateBrowserPlan(plan,read,3)
 assert.throws(()=>validateBrowserPlan(plan,path=>path===source?Buffer.from('drift'):read(path),3))
 assert.throws(()=>validateBrowserPlan({...plan,authorization_sha256:'0'.repeat(64)},read,3))
})

test('DI-SC-24 title control preserves settled-empty failure and cannot erase charges or declare its old expectation passed',()=>{
 const before={charged:2820,held:77824},after={charged:2830,held:77824},previous={exit_code:1,source_unchanged:true,private_configuration_unchanged:true,results:[{name:'audits',exitCode:0},{name:'runtime',exitCode:1}],budget_before:before,budget_after:after}
 const marker={phase:'runtime-ready',parent_pid:9,plan_sha256:'a'.repeat(64)},claim={id:'campus-wiring-123456abcdef',parent_pid:9,plan_sha256:marker.plan_sha256}
 const receipt={budget_before:before,budget_after:after,calls:[{purpose:'document',status:200,attempt_state:'settled',budget_units:4},{purpose:'query',status:200,attempt_state:'settled',budget_units:6}]},browser={exit_code:1,responses:[{path:'/api/v1/document-search',status:200,body:{mode:'vector',items:[]}}]}
 validateBrowserEmptyPredecessor(previous,marker,claim,receipt,browser,after)
 assert.throws(()=>validateBrowserEmptyPredecessor(previous,marker,claim,{...receipt,calls:receipt.calls.slice(0,1)},browser,after))
 assert.throws(()=>validateBrowserEmptyPredecessor(previous,marker,claim,receipt,{...browser,exit_code:0},after))
 assert.throws(()=>validateBrowserEmptyPredecessor(previous,marker,claim,receipt,browser,{...after,held:0}))
})

test('DI-SC-24 actual search observations require exact closed fields, server IDs, finite phases and frozen decision',()=>{
 const id='a'.repeat(32),event={ts:'2026-11-21T00:00:00Z',level:'info',module:'semantic',message:'semantic search evaluated',request_id:id,method:'GET',path:'/api/v1/document-search',status:200,duration_ms:11,mode:'vector',outcome:'success',decision:'below_cosine',candidate_count:1,literal_count:1,selected_count:0,top1_cosine:.6,top10_cosine:0,gap:.6,admission_ms:1,load_ms:1,model_ms:4,rank_ms:2,verify_ms:3,index_ms:6,search_ms:11}
 const proof={responses:[{path:'/api/v1/document-search',request_id:id,status:200,body:{mode:'vector',items:[]}}]}
 assert.equal(reviewBrowserObservations(proof,[event]).successful_model_queries,1)
 for(const mutate of [r=>r.query='private query',r=>r.request_id='b'.repeat(32),r=>r.top1_cosine=NaN,r=>r.model_ms=-1,r=>r.decision='eligible',r=>r.selected_count=1,r=>r.index_ms=0]){
  const bad=structuredClone(event);mutate(bad);assert.throws(()=>reviewBrowserObservations(proof,[bad]))
 }
})

test('DI-SC-24 v4 binds two isolated input controls, six sends and prior settled-empty evidence',()=>{
 const plan=structuredClone(loadBrowserPlan()),map=new Map(),put=(path,value)=>{const bytes=Buffer.from(JSON.stringify(value));map.set(path,bytes);return digest(bytes)}
 const after={currency:'CNY',limit_units:20000000,charged:2830,held:77824,available:19919346,breached:false},before={...after,charged:2820,available:19919356}
 Object.assign(plan,{status:'owner-frozen-local-default-browser-v4',maximum_provider_attempts:6,purposes:['document','query','document','query','query','query'],source_documents:2,source_chunks:2,budget_before:after,authorization:'docs/contracts/semantic-v1/query-latency-v3.json',input_control:'docs/contracts/semantic-v1/browser-input-control-v1.json'})
 plan.authorization_sha256=digest(readFileSync(plan.authorization));plan.input_control_sha256=digest(readFileSync(plan.input_control))
 const source='model-service/gateway_core.py'
 plan.preflight='fixture-control-proof.json';plan.preflight_sha256=put(plan.preflight,{exit_code:0,source_unchanged:true,default:{target:9,current_operations:37,active_blank_keys:25,artifacts:7},stages:['embedding','gateway','backend','client','contracts'].map(name=>({name,exitCode:0})),sources:[{path:source,sha256:digest(readFileSync(source))}]})
 const marker={phase:'runtime-ready',parent_pid:7,plan_sha256:'a'.repeat(64)},claim={id:'campus-wiring-123456abcdef',parent_pid:7,plan_sha256:marker.plan_sha256},previous={exit_code:1,source_unchanged:true,private_configuration_unchanged:true,results:[{name:'audits',exitCode:0},{name:'runtime',exitCode:1}],budget_before:before,budget_after:after}
 const receipt={budget_before:before,budget_after:after,calls:[{purpose:'document',status:200,attempt_state:'settled',budget_units:4},{purpose:'query',status:200,attempt_state:'settled',budget_units:6}]},browser={exit_code:1,responses:[{path:'/api/v1/document-search',status:200,body:{mode:'vector',items:[]}}]}
 plan.predecessor={result:'output/semantic-default-browser/results-v3.json',marker:'output/semantic-default-browser/attempt-v3.json',claim:'output/semantic-default-browser/claim-v3.json',receipt:'output/semantic-default-browser/'+claim.id+'/receipts.json',browser:'output/semantic-default-browser/'+claim.id+'/results.json'}
 for(const[name,value]of Object.entries({result:previous,marker,claim,receipt,browser}))plan.predecessor[name+'_sha256']=put(plan.predecessor[name],value)
 const read=path=>map.get(path)??readFileSync(path)
 validateBrowserPlan(plan,read,4)
 for(const mutate of [p=>p.maximum_provider_attempts=7,p=>p.source_documents=1,p=>p.input_control_sha256='0'.repeat(64),p=>p.predecessor.receipt_sha256='0'.repeat(64)]){const bad=structuredClone(plan);mutate(bad);assert.throws(()=>validateBrowserPlan(bad,read,4))}
})

test('DI-SC-24 v5 binds corrected flat-citation harness, four sends and complete paid v4 failure',()=>{
 const plan=structuredClone(loadBrowserPlan()),map=new Map(),put=(path,value)=>{const bytes=Buffer.from(JSON.stringify(value));map.set(path,bytes);return digest(bytes)}
 const after={currency:'CNY',limit_units:20000000,charged:2850,held:77824,available:19919326,breached:false},before={...after,charged:2830,available:19919346}
 Object.assign(plan,{status:'owner-frozen-local-default-browser-v5',maximum_provider_attempts:4,purposes:['document','query','query','query'],source_documents:1,source_chunks:1,budget_before:after,authorization:'docs/contracts/semantic-v1/query-latency-v3.json',input_control:'docs/contracts/semantic-v1/browser-input-control-v1.json'})
 plan.authorization_sha256=digest(readFileSync(plan.authorization));plan.input_control_sha256=digest(readFileSync(plan.input_control))
 const source='model-service/gateway_core.py'
 plan.preflight='fixture-control-proof.json';plan.preflight_sha256=put(plan.preflight,{exit_code:0,source_unchanged:true,default:{target:9,current_operations:37,active_blank_keys:25,artifacts:7},stages:['embedding','gateway','backend','client','contracts'].map(name=>({name,exitCode:0})),sources:[{path:source,sha256:digest(readFileSync(source))}]})
 const marker={phase:'runtime-ready',parent_pid:7,plan_sha256:'a'.repeat(64)},claim={id:'campus-wiring-123456abcdef',parent_pid:7,plan_sha256:marker.plan_sha256},previous={exit_code:1,source_unchanged:true,private_configuration_unchanged:true,results:[{name:'audits',exitCode:0},{name:'runtime',exitCode:1}],budget_before:before,budget_after:after}
 const calls=[{purpose:'document',status:200,attempt_state:'settled',budget_units:4},{purpose:'query',status:200,attempt_state:'settled',budget_units:6}]
 const receipt={budget_before:before,budget_after:after,calls:[...calls,...calls]},browser={exit_code:1,error:"'citation'",positive_control:{document_id:'49'},diagnostic:{not_a_replacement_pass:true},responses:[{path:'/api/v1/document-search',status:200,body:{mode:'vector',items:[]}},{path:'/api/v1/document-search',status:200,body:{mode:'vector',items:[{document_id:'49',document_version:1,quote:'public original',url:'/api/v1/documents/49'}]}}]}
 validateBrowserCitationPredecessor(previous,marker,claim,receipt,browser,after)
 for(const mutate of [b=>b.error='other failure',b=>b.exit_code=0,b=>b.responses[1].body.items=[],b=>b.diagnostic.not_a_replacement_pass=false]){const bad=structuredClone(browser);mutate(bad);assert.throws(()=>validateBrowserCitationPredecessor(previous,marker,claim,receipt,bad,after))}
 plan.predecessor={result:'output/semantic-default-browser/results-v4.json',marker:'output/semantic-default-browser/attempt-v4.json',claim:'output/semantic-default-browser/claim-v4.json',receipt:'output/semantic-default-browser/'+claim.id+'/receipts.json',browser:'output/semantic-default-browser/'+claim.id+'/results.json'}
 for(const[name,value]of Object.entries({result:previous,marker,claim,receipt,browser}))plan.predecessor[name+'_sha256']=put(plan.predecessor[name],value)
 const read=path=>map.get(path)??readFileSync(path)
 validateBrowserPlan(plan,read,5)
 for(const mutate of [p=>p.maximum_provider_attempts=7,p=>p.source_documents=2,p=>p.input_control_sha256='0'.repeat(64),p=>p.predecessor.receipt_sha256='0'.repeat(64)]){const bad=structuredClone(plan);mutate(bad);assert.throws(()=>validateBrowserPlan(bad,read,5))}
})

test('DI-SC-24 v6 binds separate lifecycle plan, five sends, unchanged app and accepted v5',()=>{
 const plan=structuredClone(loadBrowserPlan()),map=new Map(),put=(path,value)=>{const bytes=Buffer.from(JSON.stringify(value));map.set(path,bytes);return digest(bytes)}
 const after={currency:'CNY',limit_units:20000000,charged:2872,held:77824,available:19919304,breached:false},before={...after,charged:2850,available:19919326}
 Object.assign(plan,{status:'owner-frozen-local-default-browser-v6',maximum_provider_attempts:5,purposes:['document','query','document','document','query'],source_documents:2,source_chunks:2,budget_before:after,authorization:'docs/contracts/semantic-v1/query-latency-v3.json',input_control:'docs/contracts/semantic-v1/browser-input-control-v1.json'})
 plan.lifecycle='docs/contracts/semantic-v1/runtime-lifecycle-v1.json';plan.lifecycle_sha256=digest(readFileSync(plan.lifecycle))
 plan.authorization_sha256=digest(readFileSync(plan.authorization));plan.input_control_sha256=digest(readFileSync(plan.input_control))
 const source='model-service/gateway_core.py'
 plan.preflight='fixture-control-proof.json';plan.preflight_sha256=put(plan.preflight,{exit_code:0,source_unchanged:true,default:{target:9,current_operations:37,active_blank_keys:25,artifacts:7},stages:['embedding','gateway','backend','client','contracts'].map(name=>({name,exitCode:0})),sources:[{path:source,sha256:digest(readPreDNSApplication(source))}]})
 const marker={phase:'runtime-ready',parent_pid:7,plan_sha256:'a'.repeat(64)},claim={id:'campus-wiring-123456abcdef',parent_pid:7,plan_sha256:marker.plan_sha256},previous={exit_code:0,source_unchanged:true,private_configuration_unchanged:true,results:[{name:'audits',exitCode:0},{name:'runtime',exitCode:0}],budget_before:before,budget_after:after}
 const receipt={budget_before:before,budget_after:after,calls:[{purpose:'document',status:200,attempt_state:'settled',budget_units:4},...Array.from({length:3},()=>({purpose:'query',status:200,attempt_state:'settled',budget_units:6}))]}
 const browser={exit_code:0,positive_control:{expected_items:1},page_errors:[]}
 plan.predecessor={result:'output/semantic-default-browser/results-v5.json',marker:'output/semantic-default-browser/attempt-v5.json',claim:'output/semantic-default-browser/claim-v5.json',receipt:'output/semantic-default-browser/'+claim.id+'/receipts.json',browser:'output/semantic-default-browser/'+claim.id+'/results.json'}
 for(const[name,value]of Object.entries({result:previous,marker,claim,receipt,browser}))plan.predecessor[name+'_sha256']=put(plan.predecessor[name],value)
 const read=path=>map.get(path)??readPreDNSApplication(path)
 validateBrowserPlan(plan,read,6)
 for(const mutate of [p=>p.maximum_provider_attempts=7,p=>p.source_documents=1,p=>p.input_control_sha256='0'.repeat(64),p=>p.predecessor.receipt_sha256='0'.repeat(64)]){const bad=structuredClone(plan);mutate(bad);assert.throws(()=>validateBrowserPlan(bad,read,6))}
})

test('DI-SC-24 v7 binds independent four-call process recovery and exact paid v6 failure',()=>{
 const plan=structuredClone(loadBrowserPlan()),map=new Map(),put=(path,value)=>{const bytes=Buffer.from(JSON.stringify(value));map.set(path,bytes);return digest(bytes)}
 const after={currency:'CNY',limit_units:20000000,charged:2876,held:81920,available:19915204,breached:false},before={...after,charged:2872,held:77824,available:19919304}
 Object.assign(plan,{status:'owner-frozen-local-default-browser-v7',maximum_provider_attempts:4,purposes:['document','document','document','query'],source_documents:2,source_chunks:2,budget_before:after,authorization:'docs/contracts/semantic-v1/query-latency-v3.json',input_control:'docs/contracts/semantic-v1/browser-input-control-v1.json'})
 plan.lifecycle='docs/contracts/semantic-v1/runtime-process-recovery-v1.json';plan.lifecycle_sha256=digest(readFileSync(plan.lifecycle))
 plan.authorization_sha256=digest(readFileSync(plan.authorization));plan.input_control_sha256=digest(readFileSync(plan.input_control))
 const source='model-service/gateway_core.py'
 plan.preflight='fixture-control-proof.json';plan.preflight_sha256=put(plan.preflight,{exit_code:0,source_unchanged:true,default:{target:9,current_operations:37,active_blank_keys:25,artifacts:7},stages:['embedding','gateway','backend','client','contracts'].map(name=>({name,exitCode:0})),sources:[{path:source,sha256:digest(readPreDNSApplication(source))}]})
 const marker={phase:'runtime-ready',parent_pid:7,plan_sha256:'a'.repeat(64)},claim={id:'campus-wiring-123456abcdef',parent_pid:7,plan_sha256:marker.plan_sha256},previous={exit_code:1,source_unchanged:true,private_configuration_unchanged:true,results:[{name:'audits',exitCode:0},{name:'runtime',exitCode:1}],budget_before:before,budget_after:after}
 const receipt={budget_before:before,budget_after:after,calls:[{purpose:'document',status:200,attempt_state:'settled',budget_units:4},{purpose:'query',status:503,attempt_state:'unknown',budget_units:null,model_timings:{stage:'headers',send_ms:6}},{purpose:'document',status:503,attempt_state:'canceled',budget_units:null,model_timings:{stage:'connect_tls'}}]}
 const browser={exit_code:1,lifecycle:{gateway_exit:{exit_code:0,oom_killed:false},gateway_stop_ms:573}}
 plan.predecessor={result:'output/semantic-default-browser/results-v6.json',marker:'output/semantic-default-browser/attempt-v6.json',claim:'output/semantic-default-browser/claim-v6.json',receipt:'output/semantic-default-browser/'+claim.id+'/receipts.json',browser:'output/semantic-default-browser/'+claim.id+'/results.json'}
 for(const[name,value]of Object.entries({result:previous,marker,claim,receipt,browser}))plan.predecessor[name+'_sha256']=put(plan.predecessor[name],value)
 const read=path=>map.get(path)??readPreDNSApplication(path)
 validateBrowserPlan(plan,read,7)
 for(const mutate of [p=>p.maximum_provider_attempts=7,p=>p.source_documents=1,p=>p.input_control_sha256='0'.repeat(64),p=>p.predecessor.receipt_sha256='0'.repeat(64)]){const bad=structuredClone(plan);mutate(bad);assert.throws(()=>validateBrowserPlan(bad,read,7))}
})
