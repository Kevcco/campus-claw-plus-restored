import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {validateIndependentSchedule,runIndependentBatch} from './check-independent-services.mjs'
import './check-command.test.mjs'

test('P0 independent scheduling retains all fifteen original suites and every timeout',()=>{
  const contract=JSON.parse(readFileSync('docs/contracts/independent-service-check-schedule.json')),scripts=JSON.parse(readFileSync('package.json')).scripts
  assert.equal(validateIndependentSchedule(contract,scripts).length,15)
  for(const change of [c=>c.dispatch_order.pop(),c=>c.dispatch_order[1]=c.dispatch_order[0],c=>c.maximum_suites++,c=>c.root_timeout_ms++,c=>c.storage_suite_timeout_ms++,c=>c.other_suite_timeout_ms++,c=>c.exclusive_suites=[],c=>c.exclusive_suites.push('check:semantic-contract')]) {
    const bad=structuredClone(contract);change(bad);assert.throws(()=>validateIndependentSchedule(bad,scripts))
  }
  for(const name of ['check:storage-integration','check:post-storage','check:independent-services'])assert.throws(()=>validateIndependentSchedule(contract,{...scripts,[name]:'echo skipped'}))
})

const step=(name,code='setTimeout(()=>{},100)',timeoutMs=3000)=>({name,command:process.execPath,args:['-e',code],timeoutMs})
test('P1 budget resource barrier preserves all work and prevents sibling overlap',async()=>{
 const events=[]
 const result=await runIndependentBatch([step('before'),step('check:model-budget'),step('check:embedding-component'),step('after-a'),step('after-b')],{stdio:'ignore',onStart:name=>events.push({name,at:Date.now()})})
 assert.equal(result.exitCode,0);assert.deepEqual(result.notRun,[])
 assert.deepEqual(result.results.map(r=>r.name),['before','check:model-budget','check:embedding-component','after-a','after-b'])
 assert.deepEqual(events.map(r=>r.name),['before','check:model-budget','check:embedding-component','after-a','after-b'])
 assert.ok(events[1].at-events[0].at>=100);assert.ok(events[2].at-events[1].at>=100)
 assert.ok(events[3].at-events[2].at>=100)
})
test('P1 resource barrier stops after failure timeout or cancellation without losing queued evidence',async()=>{
 for(const [code,limit,expected] of [['process.exit(7)',3000,7],['setTimeout(()=>{},20000)',100,124]]) {
  const result=await runIndependentBatch([step('before'),step('check:model-budget',code,limit),step('after')],{stdio:'ignore'})
  assert.equal(result.exitCode,expected);assert.deepEqual(result.notRun,['after'])
 }
 const c=new AbortController()
 const result=await runIndependentBatch([step('before'),step('check:model-budget'),step('after')],{stdio:'ignore',signal:c.signal,onStart:()=>c.abort()})
 assert.equal(result.exitCode,130);assert.deepEqual(result.notRun,['check:model-budget','after'])
})
