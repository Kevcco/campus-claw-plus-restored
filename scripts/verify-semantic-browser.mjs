import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, openSync, closeSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { runStage, acquireLock } from './gate-runner.mjs'
import { runtimeSource } from './runtime-source.mjs'
import { loadBatchInputs, validateBatch, auditedImageServices, retainedImageTags } from './service-batches.mjs'
import { cleanupImageTags } from './retained-image-cleanup.mjs'
import { ProjectBudget } from './model-budget-project.mjs'
import { browserParent, browserPlanPathFor, digest, loadBrowserPlan,cleanupBrowserBuildTags } from './semantic-default-browser.mjs'

assert.ok(process.argv.length === 2 || process.argv.length === 3 && ['--continue-unsent-v1','--query-wait-v3','--input-control-v4','--citation-contract-v5','--runtime-lifecycle-v6','--process-recovery-v7'].includes(process.argv[2]), 'No alternate sources, credentials, calls or bypasses')
const version = process.argv[2]==='--process-recovery-v7'?7:process.argv[2]==='--runtime-lifecycle-v6'?6:process.argv[2]==='--citation-contract-v5'?5:process.argv[2]==='--input-control-v4'?4:process.argv[2]==='--query-wait-v3'?3:process.argv.length === 3 ? 2 : 1, browserPlanPath = browserPlanPathFor(version)
const plan = loadBrowserPlan(version), started = Date.now(), marker = browserParent + `/attempt-v${version}.json`
mkdirSync(browserParent, { recursive: true })
assert.ok(!existsSync(marker), 'Single-use browser plan already attempted; preserve and inspect its result')
const release = acquireLock(resolve('output/verification/gate.lock'))
const controller = new AbortController(), cancel = () => controller.abort()
process.on('SIGINT', cancel); process.on('SIGTERM', cancel)
const report = { started: new Date(started).toISOString(), exit_code: 1,
  scope: 'one-shot real default HTTPS/browser/provider acceptance; not C3 or full gate', results: [] }
let imageReports = {}
try {
  report.source_before = runtimeSource(); report.budget_before = new ProjectBudget().status()
  report.private_before = ['gateway.env', 'backend.env'].map(name => ({ name,
    sha256: digest(readFileSync(resolve('output/model-gateway/runtime', name))) }))
  if(version>=2)assert.deepEqual(report.private_before,JSON.parse(readFileSync(plan.predecessor.result)).private_before)
  assert.deepEqual(report.budget_before, plan.budget_before)
  const attempt = { parent_pid: process.pid, plan_sha256: digest(readFileSync(browserPlanPath)), phase: 'auditing' }
  writeFileSync(marker, JSON.stringify(attempt) + '\n', { flag: 'wx', mode: 0o600 })
  async function stage(name, args) {
    const fd = openSync(browserParent + '/' + name + (version === 1 ? '' : '-v' + version) + '.txt', 'wx')
    let result
    try { result = await runStage({ name, command: process.execPath, args, timeoutMs: 590000 },
      { signal: controller.signal, stdio: ['ignore', fd, fd], onStart: () => console.log(name + ' started') }) }
    finally { closeSync(fd) }
    report.results.push(result); assert.equal(result.exitCode, 0, name + ' failed; original output retained')
  }
  await stage('audits', ['scripts/verify-image-audits.mjs', '--retain-images'])
  for (const p of ['output/mysql-image-verify/results.json', 'output/application-image-verify/results.json']) imageReports[p] = JSON.parse(readFileSync(p))
  const inventory = validateBatch(loadBatchInputs())
  report.images = auditedImageServices(imageReports['output/mysql-image-verify/results.json'], imageReports['output/application-image-verify/results.json'], inventory)
  assert.equal(Object.keys(report.images).length, 7)
  assert.ok(Object.values(imageReports).every(r => Date.parse(r.time) >= started))
  writeFileSync(marker, JSON.stringify({ ...attempt, phase: 'runtime-ready' }) + '\n')
  await stage('runtime', ['scripts/verify-identity-wiring.mjs', '--audited-images', version === 1 ? '--semantic-browser-proof' : '--semantic-browser-proof-v'+version])
  const runtime = JSON.parse(readFileSync('output/identity-wiring/results.json'))
  assert.equal(runtime.exit_code, 0); assert.equal(runtime.semantic_browser_proof_requested, true)
  report.runtime = runtime
  const proof = runtime.results.filter(r => r.label === 'DI-SC-13/20/22/23/24 real default semantic browser')
  assert.equal(proof.length, 1); assert.equal(proof[0].model_calls, version===6?5:version===4?6:4)
  report.exit_code = 0
} catch (e) { report.error = e.message; console.error(e.message) }
finally {
  try {
    // Only current randomized audit tags, never retained schema8/holder images.
    for (const p of ['output/mysql-image-verify/results.json', 'output/application-image-verify/results.json']) {
      if (!imageReports[p] && existsSync(p)) imageReports[p] = JSON.parse(readFileSync(p))
    }
    report.cleanup = await cleanupImageTags(retainedImageTags(imageReports, started))
    if (!report.cleanup.every(r => r.ok)) report.exit_code = 1
    const claimPath=browserParent+`/claim-v${version}.json`
    if(existsSync(claimPath)){
      const claim=JSON.parse(readFileSync(claimPath));assert.equal(claim.parent_pid,process.pid)
      report.project_build_cleanup=cleanupBrowserBuildTags(claim.id)
      if(!report.project_build_cleanup.every(r=>r.ok))report.exit_code=1
    }
    report.budget_after = new ProjectBudget().status()
    report.source_after = runtimeSource()
    report.source_unchanged = JSON.stringify(report.source_before) === JSON.stringify(report.source_after)
    if (!report.source_unchanged) report.exit_code = 1
    report.private_configuration_unchanged = report.private_before.every(s =>
      digest(readFileSync(resolve('output/model-gateway/runtime', s.name))) === s.sha256)
    if (!report.private_configuration_unchanged) report.exit_code = 1
  } catch (e) { report.exit_code = 1; report.finalization_error = e.message }
  report.finished = new Date().toISOString()
  writeFileSync(browserParent + `/results-v${version}.json`, JSON.stringify(report, null, 2) + '\n')
  process.off('SIGINT', cancel); process.off('SIGTERM', cancel); release()
}
console.log('Default semantic browser exit ' + report.exit_code); process.exitCode = report.exit_code
