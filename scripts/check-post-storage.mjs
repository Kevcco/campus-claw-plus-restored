import { expandApplicationChecks } from './check-application-batch.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCheckBatch } from './check-batch-runner.mjs'

export const postStorageChecks = Object.freeze([
  'check:model-budget', 'check:ocr-service', 'check:semantic-source',
  'check:semantic-evaluation', 'check:embedding-component', 'check:semantic-probe',
  'check:development-calibration', 'check:semantic-contract',
])

export function validatePostStorageSchedule(contract, checks, command) {
  assert.equal(contract.status, 'owner-frozen-post-storage-check-schedule')
  assert.equal(contract.maximum_suites, 2)
  assert.equal(contract.root_timeout_ms, 600000)
  assert.deepEqual(checks, [...postStorageChecks])
  assert.deepEqual(contract.checks, checks)
  const scripts = JSON.parse(readFileSync('package.json')).scripts
  const original = expandApplicationChecks(command, scripts)
  assert.equal(original.split('npm run check:post-storage').length, 2)
  const expanded = original.replace('npm run check:post-storage', checks.map(n => 'npm run ' + n).join(' && '))
  assert.equal(expanded, contract.original_check, 'Original prefix and all eight tail checks must remain exact')
}

export function validatePostStorageCriticalOrder(current,original,read=readFileSync){
 assert.equal(current.status,'owner-frozen-post-storage-critical-order-v2');assert.equal(current.previous.path,'docs/contracts/post-storage-check-schedule.json');assert.equal(createHash('sha256').update(read(current.previous.path)).digest('hex'),current.previous.sha256)
 assert.equal(current.maximum_suites,2);assert.equal(current.root_timeout_ms,600000);assert.deepEqual(current.original_members,original.checks);assert.equal(current.dispatch_order.length,8);assert.equal(new Set(current.dispatch_order).size,8);assert.deepEqual([...current.dispatch_order].sort(),[...postStorageChecks].sort())
 assert.deepEqual(current.dispatch_order,['check:semantic-contract','check:model-budget','check:embedding-component','check:ocr-service','check:semantic-probe','check:development-calibration','check:semantic-source','check:semantic-evaluation'])
 return current.dispatch_order
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2, 'No reduced suites or concurrency overrides')
  assert.ok(process.env.npm_execpath, 'Run through npm run check:post-storage')
  const contract = JSON.parse(readFileSync('docs/contracts/post-storage-check-schedule.json'))
  validatePostStorageSchedule(contract, [...postStorageChecks], JSON.parse(readFileSync('package.json')).scripts.check)
  const dispatch=validatePostStorageCriticalOrder(JSON.parse(readFileSync('docs/contracts/post-storage-critical-order-v2.json')),contract)
  const controller = new AbortController(), cancel = () => controller.abort()
  process.on('SIGINT', cancel); process.on('SIGTERM', cancel)
  const start = new Date().toISOString()
  try {
    const result = await runCheckBatch(dispatch.map(name => ({ name,
      command: process.execPath, args: [process.env.npm_execpath, 'run', name], timeoutMs: 600000 })),
      { signal: controller.signal, onStart: name => console.log('Post-storage starting: ' + name) })
    mkdirSync('output/post-storage-checks', { recursive: true })
    writeFileSync('output/post-storage-checks/results.json', JSON.stringify({ start,
      finished: new Date().toISOString(), concurrency: 2, original_checks:postStorageChecks, dispatch_order:dispatch, ...result }, null, 2) + '\n')
    console.log(`Post-storage exit ${result.exitCode}; not run: ${result.notRun.join(', ') || 'none'}`)
    process.exitCode = result.exitCode
  } finally { process.off('SIGINT', cancel); process.off('SIGTERM', cancel) }
}
