import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runCheckBatch } from './check-batch-runner.mjs'
import {checkStep} from './check-command.mjs'

const applicationChecks = 'npm run check:ocr-corpus && npm run check:ocr-draft && npm run check:gate && npm run check:contracts && npm run check:service-batches && npm run check:identity-wiring && npm run check:frontend-auth && npm run typecheck && npm run build && npm run check:sample-isolation'
const entry = 'node scripts/check-application-batch.mjs'
export const prefixChecks = Object.freeze(['check:backend', 'check:spec', 'check:document-parser'])
export function validateApplicationSchedule(scripts) {
  const contract=JSON.parse(readFileSync('docs/contracts/application-check-schedule-v2.json'))
  assert.equal(contract.maximum_suites,2)
  assert.equal(contract.root_timeout_ms,900000)
  assert.deepEqual(contract.lanes,[prefixChecks,['check:application-regressions']])
  assert.equal(scripts['check:application-prefix'],'node scripts/check-application-prefix.mjs')
  assert.equal(scripts['check:spec'],'node --test scripts/openspec-glob.test.mjs && openspec validate --all --strict')
  assert.equal(scripts['check:document-parser'],'node --test scripts/independent-checks.test.mjs && node scripts/check-document-parser.mjs')
  assert.equal(scripts['check:independent-services'],'node --test scripts/check-batch-runner.test.mjs scripts/storage-runtime-target.test.mjs scripts/check-post-storage.test.mjs scripts/check-independent-services.test.mjs && node scripts/check-independent-services.mjs')
  assert.equal(scripts.check,contract.current_check)
}

export function expandApplicationChecks(command, scripts) {
  assert.equal(scripts['check:application'], entry)
  assert.equal(scripts['check:application-regressions'], applicationChecks)
  assert.equal(scripts['check:backend'], 'node scripts/check-backend.mjs')
  validateApplicationSchedule(scripts)
  assert.equal(command.split('npm run check:application').length, 2)
  assert.equal(command.split('npm run check:independent-services').length,2)
  return command.replace('npm run check:application', applicationChecks+' && '+prefixChecks.map(name=>'npm run '+name).join(' && '))
    .replace('npm run check:independent-services','npm run check:storage-integration && npm run check:post-storage')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2)
  assert.ok(process.env.npm_execpath)
  const {scripts} = JSON.parse(readFileSync('package.json'))
  expandApplicationChecks(scripts.check, scripts)
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  process.on('SIGTERM', cancel)
  try {
    // Two lanes only. Parser follows Go and spec validation in its own lane;
    // SQL remains after BOTH lanes. No parser/Go or model-budget overlap.
    const steps = ['check:application-prefix', 'check:application-regressions'].map(name=>checkStep(name,600000))
    const result = await runCheckBatch(steps, {signal:controller.signal,
      onStart:name=>console.log('Application checks starting: '+name)})
    mkdirSync('output/application-checks',{recursive:true})
    writeFileSync('output/application-checks/results.json', JSON.stringify(result,null,2)+'\n')
    process.exitCode = result.exitCode
  } finally {
    process.off('SIGINT', cancel)
    process.off('SIGTERM', cancel)
  }
}
