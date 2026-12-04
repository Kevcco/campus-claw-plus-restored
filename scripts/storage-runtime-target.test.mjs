import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { storageRuntimeTarget } from './storage-runtime-target.mjs'

test('DI-SC-15/25 exact default9 preserves historical target8 bytes', () => {
  assert.equal(storageRuntimeTarget(), 9)
})

test('DI-SC-15/25 rejects old/future/missing target and unregistered source drift', () => {
  for (const replacement of ['const Target = 8', 'const Target = 10', 'var Target = 9', 'const Target = 9 // drift']) {
    assert.throws(() => storageRuntimeTarget(path => {
      const bytes = readFileSync(path)
      return path.endsWith('target.go') ? Buffer.from(bytes.toString().replace('const Target = 9', replacement)) : bytes
    }), /AssertionError/)
  }
})

test('DI-SC-15/25 rejects activation, runtime digest and historical binding drift', () => {
  for (const [file, mutate] of [
    ['semantic-runtime-activation.json', a => { a.runtime_activation = false }],
    ['semantic-runtime-activation.json', a => { a.current.target = 10 }],
    ['semantic-runtime-activation.json', a => { a.baseline.target = 7 }],
    ['semantic-runtime-activation.json', a => { a.baseline.files['backend/internal/migrations/target.go'] = '0'.repeat(64) }],
    ['document-integration.json', a => { a.migration.current_target = 8 }],
    ['document-integration.json', a => { a.migration.runtime_files['backend/internal/migrations/target.go'] = '0'.repeat(64) }],
  ]) {
    assert.throws(() => storageRuntimeTarget(path => {
      const bytes = readFileSync(path)
      if (!path.endsWith(file)) return bytes
      const value = JSON.parse(bytes); mutate(value)
      return Buffer.from(JSON.stringify(value))
    }), /AssertionError/)
  }
})
