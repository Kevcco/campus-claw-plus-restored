import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// DI-SC-15/25: current activation and historical SQL probes are separate.
// Reconstruct only the old target declaration in memory, never published SQL.
export function storageRuntimeTarget(read = path => readFileSync(path)) {
  const activation = JSON.parse(read('docs/contracts/semantic-runtime-activation.json'))
  const contract = JSON.parse(read('docs/contracts/document-integration.json'))
  const path = 'backend/internal/migrations/target.go'
  const bytes = read(path), source = bytes.toString('utf8')
  const sha = value => createHash('sha256').update(value).digest('hex')
  assert.equal(activation.runtime_activation, true)
  assert.equal(activation.baseline.target, 8)
  assert.equal(activation.current.target, 9)
  const target = Number(source.match(/\bconst\s+Target\s*=\s*(\d+)/)?.[1])
  assert.equal(target, 9, 'Current default must be exactly Target9')
  assert.equal(contract.migration.current_target, target)
  assert.equal(sha(bytes), contract.migration.runtime_files[path])
  const baseline = source.replace(/\bconst Target = 9\b/, 'const Target = 8')
  assert.match(baseline, /\bconst Target = 8\b/)
  assert.equal(sha(baseline), activation.baseline.files[path], 'Historical Target8 bytes must remain exact')
  return target
}
