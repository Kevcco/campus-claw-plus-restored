import test from 'node:test'
import assert from 'node:assert/strict'
import {validateCanceledProjectPredecessor} from './semantic-project-canceled-predecessor.mjs'
import {validateUnsentProjectPredecessor} from './semantic-project-predecessor.mjs'

function fixture() {
  const run_id='campus-semantic-project-0123456789ab', budget={currency:'CNY',limit_units:20000000,charged:2788,held:65536,available:19931676,breached:false}
  const report={exit_code:1,run_id,plan_sha256:'public-plan-digest',source_unchanged:true,private_configuration_unchanged:true,budget_before:budget,budget_after:{...budget},
    actual_model_requests:[{operation:'embeddings',purpose:'document',status:503,reason:'model_unavailable',attempt_state:'canceled',prompt_tokens:null,budget_units:null}],
    cleanup:['-client','-gateway','-mysql','-data','-model','-egress',':mysql'].map(s=>({resource:run_id+s,exit_code:0}))}
  return {report,marker:{version:2,run_id,plan_sha256:report.plan_sha256,maximum_provider_attempts:3,budget_before:{...budget}}}
}
test('DI-SC-23/24 explicit pool continuation accepts only a proven before-send cancellation',()=>{
  const {report,marker}=fixture()
  assert.deepEqual(validateCanceledProjectPredecessor(report,marker),report.budget_before)
  assert.throws(()=>validateUnsentProjectPredecessor(report,{...marker,version:1}))
  for(const mutate of [
    r=>r.actual_model_requests[0].attempt_state='absent',r=>r.actual_model_requests[0].attempt_state='sent',
    r=>r.actual_model_requests[0].attempt_state='unknown',r=>r.actual_model_requests[0].attempt_state='settled',
    r=>r.actual_model_requests[0].prompt_tokens=1,r=>r.actual_model_requests[0].budget_units=1,
    r=>r.budget_after.held++,r=>r.budget_after.charged++,r=>r.source_unchanged=false,
    r=>r.private_configuration_unchanged=false,r=>r.cleanup[0].exit_code=1,r=>r.cleanup[0].resource+='foreign',
    r=>r.cleanup.pop(),r=>r.actual_model_requests.push({...r.actual_model_requests[0]}),
  ]) {const f=fixture();mutate(f.report);assert.throws(()=>validateCanceledProjectPredecessor(f.report,f.marker))}
  for(const mutate of [m=>m.version=1,m=>m.run_id+='other',m=>m.plan_sha256='different',m=>m.maximum_provider_attempts=4,m=>m.budget_before.held++]) {
    const f=fixture();mutate(f.marker);assert.throws(()=>validateCanceledProjectPredecessor(f.report,f.marker))
  }
})
