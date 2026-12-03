import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { checkedProcess } from './independent-checks.mjs'
import {loadAuditedDefaultOCR} from './audited-ocr-image.mjs'

const audited=process.argv[2]==='--audited-default'
assert.equal(process.argv.length,audited?3:2)
const latest=audited?loadAuditedDefaultOCR():JSON.parse(readFileSync('output/ocr-source-runtime/latest.json'))
if(!audited){
assert.equal(latest.exit_code, 0)
const producer = JSON.parse(readFileSync(latest.directory + '/results.json'))
assert.equal(producer.exit_code, 0)
assert.equal(producer.image_id, latest.image_id)
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex')
assert.equal(producer.sources.find(s => s.path === 'docs/contracts/ocr-v2/source-runtime.json').sha256, sha('docs/contracts/ocr-v2/source-runtime.json'))
}
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const directory = resolve('output/ocr-service/shutdown-' + randomBytes(6).toString('hex'))
mkdirSync(directory, { recursive: true })
const token = randomBytes(32).toString('base64url'), results = []
const command = async (args, timeout = 10000) => {
  const result = await checkedProcess('docker', args, timeout)
  for (const key of ['stdout', 'stderr']) result[key] = result[key].replaceAll(token, '<redacted>')
  if (result.error) result.error.message = result.error.message.replaceAll(token, '<redacted>')
  return result
}
for (const mode of ['idle', 'active', 'closed-stdout', 'slow-header', 'slow-body']) {
  const name = 'campus-ocr-stop-' + randomBytes(6).toString('hex')
  const row = { mode, container: name, exit_code: 1 }
  let client
  try {
    const start = await command(['run', '-d', '--name', name, '--network', 'none', '--read-only',
      '--user', '65532:65532', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
      '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '32',
      '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '-e', 'DOCUMENT_OCR_TOKEN=' + token,
      '--mount', `type=bind,source=${resolve('document-parser/test_ocr_shutdown_worker.py')},target=/app/ocr_mixed_process.py,readonly`,
      '--mount', `type=bind,source=${resolve('document-parser/test_ocr_shutdown_client.py')},target=/tests/client.py,readonly`, latest.image_id])
    assert.equal(start.status, 0)
    const actualImage = await command(['inspect', '--format', '{{.Image}}', name])
    assert.equal(actualImage.status, 0); assert.equal(actualImage.stdout.trim(), latest.image_id)
    let health
    for (let i = 0; i < 20; i++) {
      health = await command(['exec', name, 'python', '-B', '-I', '/app/ocr_health.py'])
      if (health.status === 0) break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.equal(health.status, 0, 'Native OCR entry did not become healthy')
    if (mode !== 'idle') {
      client = command(['exec', name, 'python', '-B', '-I', '/tests/client.py', mode], 18000)
      let ready
      for (let i = 0; i < 20; i++) {
        ready = await command(['exec', name, 'test', '-s', '/tmp/shutdown-ready'])
        if (ready.status === 0) break
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      assert.equal(ready.status, 0, 'Actual in-flight request was not observed')
    }
    const started = performance.now()
    assert.equal((await command(['kill', '--signal', 'TERM', name])).status, 0)
    const wait = await command(['wait', name], mode.startsWith('slow-') ? 9000 : 4000)
    row.stop_duration_ms = Math.round(performance.now() - started)
    assert.equal(wait.status, 0); assert.equal(wait.stdout.trim(), '0')
    const state = await command(['inspect', '--format', '{{json .State}}', name])
    assert.equal(state.status, 0)
    const actual = JSON.parse(state.stdout)
    row.process_exit = actual.ExitCode; row.oom = actual.OOMKilled
    assert.equal(actual.ExitCode, 0); assert.equal(actual.OOMKilled, false)
    if (client) {
      const response = await client
      assert.equal(response.status, 0, 'In-flight response did not match interrupted/invalid contract')
      row.response = JSON.parse(response.stdout)
    }
    row.exit_code = 0
  } catch (error) { row.error = error.message.replaceAll(token, '<redacted>') }
  finally {
    const cleanup = await command(['rm', '-f', name])
    row.cleanup_exit = cleanup.status
    if (cleanup.status !== 0) row.exit_code = 1
    if (client) await client
  }
  results.push(row)
}
const report = { exit_code: results.every(r => r.exit_code === 0) ? 0 : 1, image_id: latest.image_id,selection:latest.selection??{kind:'source-runtime-producer'},
  groups: results.length, results, scope: 'Production image PID1/health/token and controlled child cancellation; two explicit test-only mounts, not quality/default deployment',
  sources: ['scripts/ocr-service-shutdown.mjs', 'document-parser/test_ocr_shutdown_worker.py', 'document-parser/test_ocr_shutdown_client.py',
    'docs/contracts/ocr-v2/source-runtime.json', 'docs/contracts/ocr-runtime-activation.json'].map(path => ({ path, sha256: sha(path) })) }
writeFileSync(directory + '/results.json', JSON.stringify(report, null, 2) + '\n')
writeFileSync('output/ocr-service/latest-shutdown.json', JSON.stringify({ directory, exit_code: report.exit_code }) + '\n')
assert.equal(report.exit_code, 0, 'OCR PID1 shutdown failed; see ' + directory)
console.log('DI-SC-19 five production-entry PID1 cases passed with controlled child fixture')
