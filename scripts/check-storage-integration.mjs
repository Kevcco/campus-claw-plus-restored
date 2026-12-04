import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { runCheckBatch } from './check-batch-runner.mjs'

export const storageChecks = Object.freeze([
  'check:document-storage-contract', 'check:ocr-revisions', 'check:ocr-migration',
  'check:ocr-public', 'check:ocr-image-storage', 'check:ocr-image-migration', 'check:ocr-image-public',
])

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length, 2, 'No alternate suites or concurrency overrides')
  assert.ok(process.env.npm_execpath, 'Run through npm run check:storage-integration')
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel); process.on('SIGTERM', cancel)
  const start = new Date().toISOString()
  try {
    const steps = storageChecks.map(name => ({ name, command: process.execPath,
      args: [process.env.npm_execpath, 'run', name], timeoutMs: 240000 }))
    const result = await runCheckBatch(steps, { signal: controller.signal,
      onStart: name => console.log(`Storage integration starting: ${name}`) })
    mkdirSync('output/integration-checks', { recursive: true })
    const sources = ['package.json', 'scripts/gate-runner.mjs', 'scripts/check-batch-runner.mjs',
      'scripts/check-storage-integration.mjs'].map(path => ({ path,
      sha256: createHash('sha256').update(readFileSync(path)).digest('hex') }))
    writeFileSync('output/integration-checks/results.json', JSON.stringify({ start,
      time: new Date().toISOString(), concurrency: 2, sources, ...result }, null, 2) + '\n')
    console.log(`Storage integration exit ${result.exitCode}; not run: ${result.notRun.join(', ') || 'none'}`)
    process.exitCode = result.exitCode
  } finally { process.off('SIGINT', cancel); process.off('SIGTERM', cancel) }
}
