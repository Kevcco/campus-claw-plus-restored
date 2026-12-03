import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {reconcileCalls,validateRetention,parseFormalArgs,validateQueryOnlyExecution} from './verify-semantic-formal.mjs'
test('DI-SC-24 real fees use per-call native USD ceil and preserve old/new unknown',()=>{
 const before={charged:2894,held:81920},calls=[{purpose:'document',status:200,attempt_state:'settled',prompt_tokens:13,provider_cost_usd:'0.00000013',budget_units:2},{purpose:'query',status:504,attempt_state:'unknown'}],after={charged:2896,held:86016,limit_units:20000000,breached:false}
 assert.equal(reconcileCalls(calls,before,after).new_unknown,1)
 for(const mutate of [a=>a.held=81920,a=>a.charged=2894,a=>a.held=4096,a=>a.breached=true]){const bad={...after};mutate(bad);assert.throws(()=>reconcileCalls(calls,before,bad))}
 const bad=structuredClone(calls);bad[0].budget_units=1;assert.throws(()=>reconcileCalls(bad,before,{...after,charged:2895}))
})
test('DI-SC-24 retained image IDs and every archive/scan/inspect byte must match',()=>{
 const roles=['admin','backend','document-ocr','document-parser','frontend','model-gateway','mysql'],id='sha256:'+'a'.repeat(64),hash='b'.repeat(64),c={exit_code:0,status:'exact-byte-retention-of-successful-corpus-v2-seven-image-audit',services:Object.fromEntries(roles.map(x=>[x,{image:id}])),files:roles.map(role=>({role,image_id:id,archive:role+'.tar',sha256:hash,inspect:role+'.json',inspect_sha256:hash,scan_sha256:hash}))}
 validateRetention(c,'.',()=>hash);assert.throws(()=>validateRetention(c,'.',()=> 'c'.repeat(64)));const bad=structuredClone(c);bad.services.backend.image='sha256:'+'d'.repeat(64);assert.throws(()=>validateRetention(bad,'.',()=>hash))
})
test('DI-SC-20/23/24 exact citations and formal100 nearest-rank performance',()=>{
 const v=spawnSync('python',['-X','utf8','-B','scripts/test_semantic_formal.py'],{encoding:'utf8',timeout:10000});assert.equal(v.status,0,v.stderr)
})

test('DI-SC-24 explicit continuation needs one bounded version and never selects an old marker implicitly',()=>{
 assert.deepEqual(parseFormalArgs([]),{version:1,paid:true});assert.deepEqual(parseFormalArgs(['--readiness-v4']),{version:4,paid:false});assert.deepEqual(parseFormalArgs(['--continue-v4']),{version:4,paid:true})
 for(const args of [['--continue-v0'],['--continue-v1'],['--continue-v04'],['--continue-v100'],['--continue-v4','--readiness-v4'],['--continue-v../4'],['--repeat']])assert.throws(()=>parseFormalArgs(args))
})

test('DI-SC-24 query-only reuse cannot spend without explicit fresh-cohort authority or rebuild completed1000 sources',()=>{
 const meta={query_only:true,vector_artifacts:1000,completed_index_version:'a'.repeat(64),completed_job_id:'10'},frozen={execution_stage:'query-only',maximum_provider_calls:206}
 assert.equal(validateQueryOnlyExecution(frozen,meta,false),true);assert.throws(()=>validateQueryOnlyExecution(frozen,meta,true))
 assert.equal(validateQueryOnlyExecution({...frozen,paid_query_authorization:'user-authorized-new-full-matrix-after-response-write-fix'},meta,true),true)
 for(const bad of [{...meta,vector_artifacts:999},{...meta,query_only:false},{...meta,completed_job_id:'0'}])assert.throws(()=>validateQueryOnlyExecution(frozen,bad,false))
 assert.throws(()=>validateQueryOnlyExecution({...frozen,maximum_provider_calls:207},meta,false));assert.throws(()=>validateQueryOnlyExecution({maximum_provider_calls:206},meta,false))
})


test('DI-SC-24 policy republication is free-only and a new cohort cannot use old-head authority',()=>{
 const id='01780bdd6cd1c0d0908ed0bb2a65005ab1516159bcfe37fd06442afc8d65e2ee',meta={policy_republish:true,query_only:false,vector_artifacts:1000,new_policy_id:id,completed_index_version:'a'.repeat(64)},free={execution_stage:'policy-republish',maximum_provider_calls:0,policy_id:id}
 assert.equal(validateQueryOnlyExecution(free,meta,false),false)
 assert.throws(()=>validateQueryOnlyExecution(free,meta,true))
 for(const bad of [{...free,maximum_provider_calls:1},{...free,policy_id:'b'.repeat(64)}])assert.throws(()=>validateQueryOnlyExecution(bad,meta,false))
 const query={query_only:true,vector_artifacts:1000,completed_index_version:'a'.repeat(64),completed_job_id:'11',retrieval_policy_id:id},paid={execution_stage:'query-only',maximum_provider_calls:206,paid_query_authorization:'user-authorized-development-refusal-new-unseen-cohort',policy_id:id}
 assert.equal(validateQueryOnlyExecution(paid,query,true),true)
 assert.throws(()=>validateQueryOnlyExecution(paid,{...query,retrieval_policy_id:'b'.repeat(64)},true))
 assert.throws(()=>validateQueryOnlyExecution({...paid,policy_id:undefined},query,true))
})
