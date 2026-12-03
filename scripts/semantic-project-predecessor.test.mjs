import test from 'node:test'
import assert from 'node:assert/strict'
import {validateUnsentProjectPredecessor} from './semantic-project-predecessor.mjs'

function fixture(){
 const run_id='campus-semantic-project-0123456789ab',budget={currency:'CNY',limit_units:20000000,charged:100,held:200,available:19999700,breached:false}
 const report={exit_code:1,run_id,plan_sha256:'public-plan-digest',source_unchanged:true,private_configuration_unchanged:true,budget_before:budget,budget_after:{...budget},
  actual_model_requests:[{operation:'embeddings',purpose:'document',status:503,reason:'model_unavailable',attempt_state:'absent',prompt_tokens:null,budget_units:null}],
  cleanup:['-client','-gateway','-mysql','-data','-model','-egress',':mysql'].map(s=>({resource:run_id+s,exit_code:0}))}
 return {report,marker:{version:1,run_id,plan_sha256:report.plan_sha256,maximum_provider_attempts:3,budget_before:{...budget}}}
}
test('DI-SC-23/24 only an unchanged budget and proven absent dispatch permit explicit continuation',()=>{
 const {report,marker}=fixture();assert.deepEqual(validateUnsentProjectPredecessor(report,marker),report.budget_before)
 for(const mutate of [
  r=>r.actual_model_requests[0].attempt_state='unknown',r=>r.actual_model_requests[0].attempt_state='sent',r=>r.actual_model_requests[0].attempt_state='settled',
  r=>r.actual_model_requests[0].budget_units=1,r=>r.actual_model_requests[0].prompt_tokens=1,r=>r.actual_model_requests.push({...r.actual_model_requests[0]}),
  r=>r.budget_after.held++,r=>r.budget_after.charged++,r=>r.cleanup.pop(),r=>r.cleanup[0].exit_code=1,r=>r.source_unchanged=false,
 ]){const f=fixture();mutate(f.report);assert.throws(()=>validateUnsentProjectPredecessor(f.report,f.marker))}
 for(const mutate of [m=>m.run_id+='other',m=>m.plan_sha256='different',m=>m.budget_before.held++,m=>m.maximum_provider_attempts=4]){
  const f=fixture();mutate(f.marker);assert.throws(()=>validateUnsentProjectPredecessor(f.report,f.marker))
 }
})
