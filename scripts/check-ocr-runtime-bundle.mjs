import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'

const mutation = process.argv.length === 3 && process.argv[2] === '--mutate-archive'
assert.ok(process.argv.length === 2 || mutation)
const profile = JSON.parse(readFileSync('docs/contracts/ocr-v2/runtime-bundle.json'))
assert.equal(profile.status, 'owner-frozen-preparation')
assert.equal(profile.runtime_activation, false)
assert.equal(profile.member_count, 109)
assert.equal(Object.keys(profile.members).length, 109)
const sha = value => createHash('sha256').update(value).digest('hex')
assert.equal(sha(readFileSync(profile.runtime_profile)), profile.runtime_profile_sha256)
assert.equal(Object.values(profile.members).reduce((n, x) => n + x.bytes, 0), profile.total_expanded_bytes)
const root = 'scripts/ocr-sdk-build', name = 'campus-bundle-test-' + randomBytes(6).toString('hex')
const directory = resolve('output/ocr-runtime-bundle', mutation ? 'unit-red' : 'unit')
mkdirSync(directory, { recursive: true })
const sources = Object.fromEntries(['restore_runtime_bundle.py', 'test_runtime_bundle.py']
  .map(file => [file, sha(readFileSync(root + '/' + file))]))
for (const file of Object.keys(sources)) copyFileSync(root + '/' + file, directory + '/' + file)
if (mutation) {
  const path = directory + '/restore_runtime_bundle.py', source = readFileSync(path, 'utf8')
  const check = "    if digest(data) != contract['archive_sha256']:\n        raise BundleRejected('archive identity mismatch')\n"
  assert.equal(source.split(check).length, 2)
  writeFileSync(path, source.replace(check, ''))
}
const image = JSON.parse(readFileSync('scripts/toolchain.json')).documentPythonImage
const report = { exit_code: 1, mutation, tests: 10, image, sources,
  scope: 'DI-SC-19 synthetic archive guards only; actual 109-file cold-directory build is separate' }
try {
  const result = spawnSync('docker', ['run', '--rm', '--name', name, '--network', 'none', '--read-only',
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--user', '65532:65532',
    '--memory', '128m', '--memory-swap', '128m', '--cpus', '1', '--pids-limit', '32',
    '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m,mode=1777',
    '--mount', `type=bind,source=${directory},target=/input,readonly`, '--workdir', '/tmp',
    '--entrypoint', 'sh', image, '-c',
    'cp /input/*.py /tmp/ && python -B test_runtime_bundle.py'],
  { encoding: 'utf8', timeout: 30000, maxBuffer: 2 << 20 })
  const output = (result.stdout ?? '') + (result.stderr ?? '')
  writeFileSync(directory + '/tests.txt', output)
  report.child_exit_code = result.status
  assert.equal(result.status, 0)
  assert.match(output, /Ran 10 tests/)
  assert.match(output, /\nOK\s*$/)
  for (const [file, hash] of Object.entries(sources)) assert.equal(sha(readFileSync(root + '/' + file)), hash)
  report.exit_code = 0
} finally {
  const removed = spawnSync('docker', ['rm', '-f', name], { encoding: 'utf8', timeout: 10000 })
  report.cleanup = removed.status === 0 || /No such container/.test(removed.stderr ?? '')
  if (!report.cleanup) report.exit_code = 1
  writeFileSync(directory + '/results.json', JSON.stringify(report, null, 2) + '\n')
}
process.exitCode = report.exit_code
