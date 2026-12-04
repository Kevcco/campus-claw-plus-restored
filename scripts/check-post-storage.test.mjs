import { expandApplicationChecks } from './check-application-batch.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { postStorageChecks, validatePostStorageSchedule, validatePostStorageCriticalOrder } from './check-post-storage.mjs'

test('DI-SC-14/24/25 all eight original tail checks and complete prefix remain exact', () => {
  const contract = JSON.parse(readFileSync('docs/contracts/post-storage-check-schedule.json'))
  const command = JSON.parse(readFileSync('package.json')).scripts.check
  validatePostStorageSchedule(contract, [...postStorageChecks], command)
  for (const bad of [postStorageChecks.slice(1), [...postStorageChecks, postStorageChecks[0]], [...postStorageChecks].reverse()]) {
    assert.throws(() => validatePostStorageSchedule(contract, bad, command))
  }
  assert.throws(() => validatePostStorageSchedule(contract, [...postStorageChecks], command.replace('npm run check:foundation && ', '')))
  for (const mutate of [c => c.maximum_suites = 3, c => c.root_timeout_ms++, c => c.checks.pop(), c => c.original_check += ' && true']) {
    const bad = structuredClone(contract); mutate(bad)
    assert.throws(() => validatePostStorageSchedule(bad, [...postStorageChecks], command))
  }
})

test('DO-SC-17 combined application check cannot omit, replace or repeat an original suite',()=>{
  const {scripts}=JSON.parse(readFileSync('package.json'))
  for(const [name,bad] of [['check:application','node --version'],['check:application-regressions','npm run typecheck'],['check:backend','echo skipped'],['check:application-prefix','node --version'],['check:spec','echo skipped'],['check:document-parser','echo skipped']]) {
    assert.throws(()=>expandApplicationChecks(scripts.check,{...scripts,[name]:bad}))
  }
  assert.throws(()=>expandApplicationChecks(scripts.check+' && npm run check:application',scripts))
})

test('DI-SC-24 critical-first dispatch retains every original8 suite once and original2/600 hard caps',()=>{
 const original=JSON.parse(readFileSync('docs/contracts/post-storage-check-schedule.json')),current=JSON.parse(readFileSync('docs/contracts/post-storage-critical-order-v2.json'))
 assert.equal(validatePostStorageCriticalOrder(current,original)[0],'check:semantic-contract')
 for(const mutate of [c=>c.maximum_suites=3,c=>c.root_timeout_ms++,c=>c.dispatch_order.pop(),c=>c.dispatch_order[1]=c.dispatch_order[0],c=>c.dispatch_order.reverse(),c=>c.previous.sha256='0'.repeat(64)]){const bad=structuredClone(current);mutate(bad);assert.throws(()=>validatePostStorageCriticalOrder(bad,original))}
})
