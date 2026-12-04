import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

assert.ok(process.argv.slice(2).every(a => a === '--mutate-unknown-release'))
const mutate = process.argv.includes('--mutate-unknown-release')
const output = resolve('output/model-budget' + (mutate ? '-red' : ''))
mkdirSync(output, { recursive: true })
const profile = JSON.parse(readFileSync('docs/contracts/model-budget/profile.json'))
assert.equal(profile.status, 'frozen-explicit-component'); assert.equal(profile.runtime_activation, false)
assert.equal(profile.currency, 'CNY'); assert.equal(profile.maximum_limit_units, 20_000_000)
assert.equal(profile.money_units_per_yuan, 1_000_000); assert.deepEqual(profile.services, ['chat', 'embedding'])
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const before = hash('model-service/budget.py')
let source = resolve('model-service')
if (mutate) {
  source = output + '/isolated-source'; mkdirSync(source, { recursive: true })
  const original = readFileSync('model-service/budget.py', 'utf8')
  const guard = "SELECT ceiling FROM attempts WHERE id=? AND state='prepared'"
  assert.equal(original.split(guard).length, 2)
  writeFileSync(source + '/budget.py', original.replace(guard, "SELECT ceiling FROM attempts WHERE id=? AND state IN ('prepared','sent','unknown')"))
  copyFileSync('model-service/test_budget.py', source + '/test_budget.py')
}
const tc = JSON.parse(readFileSync('scripts/toolchain.json'))
const child = spawnSync('docker', ['run', '--rm', '--network', 'none', '--user', '65532:65532', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '128m', '--cpus', '1', '--pids-limit', '32', '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--mount', `type=bind,source=${source},target=/input,readonly`, '--workdir', '/tmp', '--entrypoint', 'sh', tc.documentPythonImage, '-c', 'cp /input/budget.py /input/test_budget.py /tmp/ && python -B /tmp/test_budget.py' + (mutate ? ' SharedBudgetTests.test_uncertain_charge_stays_reserved_across_restart' : '')], { encoding: 'utf8', timeout: 30_000, maxBuffer: 1 << 20 })
const text = (child.stdout ?? '') + (child.stderr ?? '')
writeFileSync(output + '/tests.txt', text)
assert.equal(hash('model-service/budget.py'), before, 'Original budget source must remain unchanged')
const report = { exit_code: child.status === 0 ? 0 : 1, child_exit_code: child.status, scope: 'Explicit shared SQLite budget component; simulated fees only, no model requests or default activation', image: tc.documentPythonImage, tests: mutate ? 1 : 14, mutation: mutate ? 'allow release of already sent/uncertain charge in isolated copy only' : null,
  source_unchanged: true, sources: ['model-service/budget.py', 'model-service/test_budget.py', 'docs/contracts/model-budget/profile.json', 'scripts/check-model-budget.mjs'].map(path => ({ path, sha256: hash(path) })), test_output_sha256: hash(output + '/tests.txt') }
writeFileSync(output + '/results.json', JSON.stringify(report, null, 2) + '\n')
assert.equal(child.status, 0, 'Shared budget tests failed; see output/model-budget' + (mutate ? '-red' : '') + '/tests.txt')
assert.match(text, /Ran 14 tests/); assert.match(text, /\nOK\s*$/); assert.ok(!text.includes('skipped'))
console.log('DI-SC-24 preparation: shared20CNY ledger, actual SQLite/process/rollback14 checks passed; no inference activation.')
