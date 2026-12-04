import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateQueryWaitV3} from './query-latency-v3.mjs'
const contract=()=>JSON.parse(readFileSync('docs/contracts/semantic-v1/query-latency-v3.json'))
test('DI-SC-24 hard10/11 waits remain distinct from formal p95=6 and preserve profile/SQL/unknown history',()=>{
 assert.deepEqual(validateQueryWaitV3(contract()),{query_ms:10000,public_ms:11000,p95_ms:6000})
 for(const mutate of [p=>p.performance.p95_upper_ms=11000,p=>p.budgets_ms.document_model=10000,p=>p.budgets_ms.public_mysql_health=11000,p=>p.unknown_attempts_retained=0,p=>p.baseline_budget.held=0,p=>p.protected_inputs.pop(),p=>p.protected_inputs[1].sha256='0'.repeat(64)]){
  const value=contract();mutate(value);assert.throws(()=>validateQueryWaitV3(value))
 }
})
test('DI-SC-24 stale intermediate proxy/API budget or substituted profile fails closed',()=>{
 for(const target of ['deploy/identity/production-proxy.conf.template','docs/contracts/semantic-v1/openapi.private.json','docs/contracts/semantic-v1/profile-v1.json','compose.yaml']){
  assert.throws(()=>validateQueryWaitV3(contract(),path=>{
   const bytes=readFileSync(path)
   if(path!==target)return bytes
   if(path.endsWith('.template'))return Buffer.from(bytes.toString().replace('11s','10s'))
   if(path.endsWith('profile-v1.json'))return Buffer.from('substituted profile')
   if(path==='compose.yaml')return Buffer.from(bytes.toString().replace(/context-[a-f0-9]{12}/g,'context-d4ea07f71df4'))
   return Buffer.from(bytes.toString().replace('"x-query-budget-ms": 10000','"x-query-budget-ms": 8000'))
  }))
 }
})
