import { verifyBatchEnvFiles } from './service-batch-env-files.mjs'
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { runRuntimeBatch } from './runtime-batch-runner.mjs'
import { runtimeSteps, evidencePaths, loadBatchInputs, validateBatch, validateRuntimeEvidence, sha256, retainedImageTags } from './service-batches.mjs'
import { validateDocumentMigrationEvidence,validateOCRMigrationEvidence } from './document-migration-evidence.mjs'
import { validateDocumentHTTP } from './document-http-evidence.mjs'
import { validateDocumentRuntimeEvidence } from './document-runtime-evidence.mjs'
import { runtimeSourceParallel } from './runtime-source.mjs'
import { cleanupImageTags } from './retained-image-cleanup.mjs'
import { validateComponentPhaseReceipt } from './document-component-phase.mjs'
import {cleanupSchema8Images} from './verify-schema8-images.mjs'
import {validateRollback8Runtime} from './schema8-https-contract.mjs'
import {validateCurrent9Evidence,historical8Report} from './identity-current9-evidence.mjs'

const directory = 'output/service-batches'
mkdirSync(directory, { recursive: true })
rmSync(directory + '/results.json', { force: true })
const started = Date.now()
const controller = new AbortController()
const cancel = () => controller.abort()
process.on('SIGINT', cancel)
process.on('SIGTERM', cancel)
let output = { time: new Date(started).toISOString(), exit_code: 1, scope: 'DO-SC-11..13 seven-service local batch, current37, exact schema9, historical5→6/6→8 with accepted8 executable bytes and independent8/9 migration/restores; full10B/C and remote main remain pending' }
try {
  // A fresh clone has no ignored historical archives. Rehydrate their exact
  // public bytes before the original artifact/runtime checks, without Docker.
  process.stdout.write(execFileSync('python', ['-B', 'scripts/prepare-rollback8-inputs.py'], {timeout: 60000}))
  const before = await runtimeSourceParallel()
  output.source = before
  const inventory = validateBatch(loadBatchInputs())
  output.required_env_files = verifyBatchEnvFiles()
  const stages = await runRuntimeBatch(runtimeSteps.map((path, i) => ({ name: path, command: process.execPath,
    args: [path, ...(i === 0 ? ['--retain-images'] : i === 1 ? ['--audited-images','--separate-rollback8'] : [])], timeoutMs: 590000 })),
    { signal: controller.signal, onStart: name => console.log('Batch verify: ' + name + ' @ ' + new Date().toISOString()),
      offlineCandidate: { name: 'standalone parser component and scan', command: process.execPath,
        args: ['scripts/check-document-parser.mjs', '--scan'], timeoutMs: 390000, waitForComponent: true },
      retained8: {
        overlapRestoreAfterHTTPS: true,
        audit: { name: 'retained 8 artifact audit', command: process.execPath,
          args: ['scripts/verify-image-audits.mjs', '--retained8-only', '--current-audit-since=' + new Date(started).toISOString()],
          timeoutMs: 310000 },
        restore: { name: 'retained 8 HTTPS recovery', command: process.execPath,
          args: ['scripts/schema8-https-runtime.mjs'], timeoutMs: 320000 },
      } })
  output = { ...output, inventory, stages }
  if (stages.exitCode !== 0) throw new Error('Required runtime or offline verification failed')
  if (JSON.stringify(before) !== JSON.stringify(await runtimeSourceParallel())) throw new Error('Source changed during runtime verification')
  const bytes = Object.fromEntries(evidencePaths.map(path => [path, readFileSync(path)]))
  const reports = Object.fromEntries(evidencePaths.map(path => [path, JSON.parse(bytes[path])]))
  output.images = validateRuntimeEvidence(reports, started, Date.now(), inventory)
  const rollbackAudit=JSON.parse(readFileSync('output/schema8-image-verify/results.json'))
  const rollbackRuntime=JSON.parse(readFileSync('output/schema8-https-verify/results.json'))
  if(Date.parse(rollbackAudit.time)<started||Date.parse(rollbackRuntime.time)<started)throw new Error('Retained8 HTTPS proof must belong to this run')
  validateRollback8Runtime(rollbackRuntime,rollbackAudit)
  output.schema8_https_rollback={run_id:rollbackRuntime.run_id,rto_ms:rollbackRuntime.rto_ms,exit_code:0}
  output.semantic_migration9=validateCurrent9Evidence(reports['output/identity/results.json'])
  const historic=historical8Report(reports['output/identity/results.json'])
  output.document_migration6 = validateDocumentMigrationEvidence(historic)
  output.ocr_migration8 = validateOCRMigrationEvidence(historic)
  output.document_worker = validateDocumentRuntimeEvidence(reports['output/identity-wiring/results.json'],output.images)
  output.document_http = validateDocumentHTTP(reports['output/identity-wiring/results.json'],reports['output/identity/results.json'])
  output.evidence = evidencePaths.map(path => ({ path, sha256: sha256(bytes[path]) }))
  // DI-SC-14: the independent standalone component/scan is still mandatory.
  // HTTPS waits for actual component completion, then may overlap its scan;
  // the caller has now awaited every stage. Original checks remain required.
  const candidatePath = 'output/document-parser/scan/results.json'
  const candidateBytes = readFileSync(candidatePath)
  const candidateReport = JSON.parse(candidateBytes)
  if (candidateReport.exit_code !== 0 || candidateReport.source.commit !== before.commit ||
      Date.parse(candidateReport.time) < started || candidateReport.cleanup.some(c => !c.ok) ||
      candidateReport.tests?.clear_documents !== 40 || candidateReport.tests?.negative_classes !== 25 ||
      candidateReport.child_cancel?.exit_code !== 0 || candidateReport.child_cancel?.groups !== 3 ||
      candidateReport.private_shutdown?.exit_code !== 0 || candidateReport.private_shutdown?.groups !== 5 ||
      candidateReport.private_shutdown?.image_id !== candidateReport.image_id ||
      candidateReport.format_imports?.exit_code !== 0 || candidateReport.format_imports?.groups !== 3) {
    throw new Error('Offline candidate evidence is not successful and current to this verification')
  }
  const phase = stages.results.find(stage => stage.name === 'standalone parser component and scan')?.componentPhase
  output.offline_candidate = { path: candidatePath, sha256: sha256(candidateBytes), image_id: candidateReport.image_id,
    phase_proof: validateComponentPhaseReceipt(phase, candidateReport, started, Date.now()) }
  output.exit_code = 0
} catch (error) {
  output.error = error.message
  console.error(error.message)
} finally {
  // A killed cleanup must leave a truthful non-success checkpoint.
  const verificationExitCode = output.exit_code
  output.exit_code = 1
  output.cleanup_pending = true
  writeFileSync(directory + '/results.json', JSON.stringify(output, null, 2) + '\n')
  try {
    const reports = Object.fromEntries(evidencePaths.slice(0, 2).map(path => {
      try { return [path, JSON.parse(readFileSync(path))] } catch { return [path, null] }
    }))
    output.cleanup = await cleanupImageTags(retainedImageTags(reports, started))
    output.exit_code = output.cleanup.every(row => row.ok) ? verificationExitCode : 1
  } catch (error) { output.exit_code = 1; output.cleanup_error = error.message }
  try{
    const audit=JSON.parse(readFileSync('output/schema8-image-verify/results.json'))
    if(Date.parse(audit.time)>=started){output.rollback8_image_cleanup=cleanupSchema8Images(audit);if(!output.rollback8_image_cleanup.every(x=>x.ok))output.exit_code=1}
  }catch(error){if(error.code!=='ENOENT'){output.exit_code=1;output.rollback8_cleanup_error=error.message}}
  if (controller.signal.aborted) output.exit_code = 130
  output.cleanup_pending = false
  output.finished_at = new Date().toISOString()
  writeFileSync(directory + '/results.json', JSON.stringify(output, null, 2) + '\n')
  process.off('SIGINT', cancel)
  process.off('SIGTERM', cancel)
}
if (output.exit_code === 0) console.log('DO-SC-11..13: current local batch images, default HTTPS, database recovery, isolation and owned cleanup passed; full10B/C and remote main remain pending.')
process.exitCode = output.exit_code
