import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export function lifecycleGroups(contract, source) {
  assert.equal(contract.status, 'owner-frozen-local-check-schedule')
  assert.equal(contract.maximum_children, 2)
  assert.equal(contract.normal_total_timeout_ms, 150000)
  assert.equal(contract.test_file, 'scripts/model-budget-project.test.mjs')
  assert.equal(createHash('sha256').update(source).digest('hex'), contract.test_sha256)
  const actual = [...source.toString('utf8').matchAll(/^test\('([^']+)'/gm)].map(m => m[1])
  assert.equal(actual.length, 10)
  assert.equal(contract.groups.length, 2)
  assert.ok(contract.groups.every(group => group.length === 5))
  assert.deepEqual(contract.groups.flat().sort(), actual.sort(), 'Every original lifecycle scenario must run exactly once')
  return contract.groups
}

export function validateLifecycleOutput(text, expected) {
  const passes = [...text.matchAll(/^ok \d+ - (.+)$/gm)].map(m => m[1])
  assert.deepEqual(passes.sort(), [...expected].sort(), 'Missing, duplicate, skipped or failed lifecycle scenario')
  assert.match(text, /^# fail 0$/m)
  assert.match(text, /^# cancelled 0$/m)
  assert.match(text, /^# skipped 0$/m)
}

export function loadLifecycleGroups() {
  const contract = JSON.parse(readFileSync('docs/contracts/budget-lifecycle-check-schedule.json'))
  return lifecycleGroups(contract, readFileSync(contract.test_file))
}
