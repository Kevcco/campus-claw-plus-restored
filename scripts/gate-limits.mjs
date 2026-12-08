import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

export function gateLimits(contract=JSON.parse(readFileSync('docs/contracts/gate-wait-v2.json'))) {
  assert.equal(contract.status,'owner-approved-2026-11-29')
  assert.deepEqual(contract.previous_limits_ms,{check:600000,audit:180000,'secret-scan':300000,verify:600000})
  assert.deepEqual(contract.limits_ms,{check:900000,audit:180000,'secret-scan':300000,verify:900000})
  return contract.limits_ms
}

export function gateRunConfiguration(environment = process.env, localContract) {
  const limits = gateLimits()
  if (environment.CI || environment.GITHUB_ACTIONS) return { profile: 'ci', limits }

  const local = localContract ?? JSON.parse(readFileSync('docs/contracts/gate-local-wait-v1.json'))
  assert.deepEqual(local, { check_timeout_ms: 1500000 })
  return { profile: 'local', limits: { ...limits, check: local.check_timeout_ms } }
}
