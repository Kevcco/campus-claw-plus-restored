import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const profile = JSON.parse(readFileSync('docs/contracts/ocr-quality/profile.json'))
assert.equal(profile.status, 'frozen-evaluation')
assert.equal(profile.runtime_activation, false)
assert.equal(profile.engine, 'tesseract-5.5.4-fast-8741641')
assert.match(profile.image_id, /^sha256:[a-f0-9]{64}$/)
assert.deepEqual(profile.parameters, { oem: 1, psm: 1, language: 'chi_sim+eng', dpi: 200 })
assert.deepEqual(profile.resources, { network: 'none', cpus: 1, memory_bytes: 536870912, pids: 32, tmpfs_bytes: 67108864, page_ms: 15000, task_ms: 180000 })
assert.equal(profile.alignment, 'NFC and Unicode White_Space collapse; global Levenshtein; diagonal/deletion/insertion tie order; union all words intersecting aligned source span; no gold geometry in matching')
for (const [path, digest] of Object.entries(profile.files)) {
  assert.match(path, /^(scripts|document-parser|docs\/contracts)\/[A-Za-z0-9_./-]+$/)
  assert.ok(!path.split('/').includes('..'))
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), digest, 'Frozen scoring/engine/input source changed: ' + path)
}
console.log('DI-SC-16/17: recognition and scoring configuration frozen before first blind run; no production activation')
