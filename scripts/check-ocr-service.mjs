// DI-SC-19: real Linux children and bounded startup guards. Native PID1 and
// actual OCR quality are separate acceptance steps, never inferred here.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'

assert.equal(process.argv.length, 2)
const id = 'campus-ocr-service-unit-' + randomBytes(6).toString('hex')
const directory = resolve('output/ocr-service', id)
mkdirSync(directory, { recursive: true })
const files = ['document-parser/ocr_service.py', 'document-parser/ocr_health.py',
  'document-parser/ocr_server.py', 'document-parser/ocr_v2_server.py', 'document-parser/server.py',
  'document-parser/test_ocr_service.py', 'scripts/check-ocr-service.mjs',
  'backend/internal/config/ocr.go', 'backend/internal/config/ocr_test.go', 'docs/contracts/ocr-runtime-activation.json']
const sources = files.map(path => ({ path, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') }))
const { documentPythonImage: image } = JSON.parse(readFileSync('scripts/toolchain.json'))
const run = spawnSync('docker', ['run', '--rm', '--name', id, '--network', 'none', '--read-only', '--user', '65532:65532',
  '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '128m', '--memory-swap', '128m',
  '--cpus', '1', '--pids-limit', '32', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m',
  '--mount', `type=bind,source=${resolve('document-parser')},target=/app,readonly`, '--workdir', '/app',
  '--entrypoint', 'python', image, '-B', '/app/test_ocr_service.py'], { encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 20 })
const output = (run.stdout ?? '') + (run.stderr ?? '')
writeFileSync(directory + '/tests.txt', output)
const cleanup = spawnSync('docker', ['rm', '-f', id], { encoding: 'utf8', timeout: 10000 })
const cleaned = cleanup.status === 0 || (cleanup.stderr ?? '').includes('No such container')
const report = { exit_code: run.status === 0 && cleaned ? 0 : 1, child_exit_code: run.status, image,
  scope: 'Linux child/group reaping and startup rejection only; not native PID1/quality/default activation',
  groups: 3, cleanup: cleaned, sources }
writeFileSync(directory + '/results.json', JSON.stringify(report, null, 2) + '\n')
writeFileSync('output/ocr-service/latest-unit.json', JSON.stringify({ directory, exit_code: report.exit_code }) + '\n')
assert.equal(report.exit_code, 0, 'See owned OCR service unit evidence')
assert.match(output, /Ran 3 tests/)
assert.match(output, /\nOK\s*$/)
console.log('DI-SC-19 three real child-group and startup guard groups passed')
