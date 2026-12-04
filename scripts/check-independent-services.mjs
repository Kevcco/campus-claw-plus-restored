import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {runCheckBatch} from './check-batch-runner.mjs'
import {expandApplicationChecks} from './check-application-batch.mjs'
import {checkStep} from './check-command.mjs'
import {storageChecks} from './check-storage-integration.mjs'
import {postStorageChecks,validatePostStorageSchedule} from './check-post-storage.mjs'

export const dispatchOrder=Object.freeze(["check:semantic-contract", "check:model-budget", "check:embedding-component", "check:ocr-migration", "check:ocr-image-public", "check:ocr-image-migration", "check:ocr-public", "check:development-calibration", "check:ocr-image-storage", "check:document-storage-contract", "check:ocr-revisions", "check:semantic-probe", "check:ocr-service", "check:semantic-source", "check:semantic-evaluation"])
export const exclusiveSuites=Object.freeze(['check:model-budget','check:embedding-component'])
export function validateIndependentSchedule(contract,scripts) {
  expandApplicationChecks(scripts.check,scripts)
  assert.equal(contract.maximum_suites,2);assert.equal(contract.root_timeout_ms,900000)
  assert.equal(contract.storage_suite_timeout_ms,240000);assert.equal(contract.other_suite_timeout_ms,600000)
  assert.deepEqual(contract.dispatch_order,dispatchOrder)
  assert.deepEqual(contract.exclusive_suites,exclusiveSuites)
  assert.equal(new Set(dispatchOrder).size,15)
  assert.deepEqual([...dispatchOrder].sort(),[...storageChecks,...postStorageChecks].sort())
  validatePostStorageSchedule(JSON.parse(readFileSync('docs/contracts/post-storage-check-schedule.json')),[...postStorageChecks],scripts.check)
  assert.equal(scripts['check:storage-integration'],'node --test scripts/check-batch-runner.test.mjs scripts/storage-runtime-target.test.mjs && node scripts/check-storage-integration.mjs')
  assert.equal(scripts['check:post-storage'],'node --test scripts/check-post-storage.test.mjs && node scripts/check-post-storage.mjs')
  return dispatchOrder
}
// These suites already run concurrent real platform/container checks internally.
// Drain sibling suites around them; preserve dispatch order and every deadline.
export async function runIndependentBatch(steps,options={}) {
  const index=steps.findIndex(step=>step.name==='check:model-budget')
  assert.ok(index>=0 && steps.filter(step=>step.name==='check:model-budget').length===1)
  const results=[],batches=[];let pending=[]
  for(const step of steps) {
    if(exclusiveSuites.includes(step.name)){if(pending.length)batches.push(pending);pending=[];batches.push([step])}
    else pending.push(step)
  }
  if(pending.length)batches.push(pending)
  for(const batch of batches) {
    if(!batch.length)continue
    const result=await runCheckBatch(batch,options);results.push(...result.results)
    if(result.exitCode!==0)return {exitCode:result.exitCode,results,notRun:steps.filter(step=>!results.some(r=>r.name===step.name)).map(step=>step.name)}
  }
  return {exitCode:0,results,notRun:[]}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length,2);assert.ok(process.env.npm_execpath)
  const order=validateIndependentSchedule(JSON.parse(readFileSync('docs/contracts/independent-service-check-schedule.json')),JSON.parse(readFileSync('package.json')).scripts)
  const controller=new AbortController(),cancel=()=>controller.abort(),started=new Date().toISOString()
  process.on('SIGINT',cancel);process.on('SIGTERM',cancel)
  try {
    const result=await runIndependentBatch(order.map(name=>checkStep(name,storageChecks.includes(name)?240000:600000)),
      {signal:controller.signal,onStart:name=>console.log('Independent service check: '+name)})
    mkdirSync('output/independent-service-checks',{recursive:true})
    writeFileSync('output/independent-service-checks/results.json',JSON.stringify({started,finished:new Date().toISOString(),...result},null,2)+'\n')
    process.exitCode=result.exitCode
  } finally {process.off('SIGINT',cancel);process.off('SIGTERM',cancel)}
}
