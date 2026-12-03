import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { lifecycleGroups, loadLifecycleGroups, validateLifecycleOutput } from './budget-lifecycle-check-schedule.mjs'

test('DI-SC-24/25 exact original ten lifecycle tests partition once in two groups', () => {
  const groups = loadLifecycleGroups()
  assert.equal(new Set(groups.flat()).size, 10)
  for (const mutate of [c => c.groups[0].pop(), c => c.groups[1][0] = c.groups[0][0], c => c.maximum_children = 3, c => c.normal_total_timeout_ms++, c => c.test_sha256 = '0'.repeat(64)]) {
    const contract = JSON.parse(readFileSync('docs/contracts/budget-lifecycle-check-schedule.json'))
    mutate(contract)
    assert.throws(() => lifecycleGroups(contract, readFileSync(contract.test_file)))
  }
})

test('DI-SC-24/25 missing duplicate skip failure cancellation cannot pass lifecycle evidence', () => {
  const names = loadLifecycleGroups()[0]
  const text = names.map((name, i) => `ok ${i + 1} - ${name}`).join('\n') + '\n# fail 0\n# cancelled 0\n# skipped 0\n'
  validateLifecycleOutput(text, names)
  for (const bad of [text.replace(names[0], 'unknown'), text.replace(names[0], names[1]), text.replace('ok 1 -', 'not ok 1 -'), text.replace('# skipped 0', '# skipped 1'), text.replace('# cancelled 0', '# cancelled 1'), text.replace('# fail 0', '# fail 1')]) {
    assert.throws(() => validateLifecycleOutput(bad, names))
  }
})
