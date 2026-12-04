import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

export function gateLimits(contract=JSON.parse(readFileSync('docs/contracts/gate-wait-v2.json'))) {
  assert.equal(contract.status,'owner-approved-2026-11-29')
  assert.deepEqual(contract.previous_limits_ms,{check:600000,audit:180000,'secret-scan':300000,verify:600000})
  assert.deepEqual(contract.limits_ms,{check:900000,audit:180000,'secret-scan':300000,verify:900000})
  return contract.limits_ms
}
