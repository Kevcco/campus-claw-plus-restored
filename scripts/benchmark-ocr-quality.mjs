// DI-SC-16/17: real OCR bytes and independent post-recognition scoring.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import { validateCorpus } from './ocr-corpus.mjs'
import { scorePage, summarizeQuality } from './ocr-quality.mjs'

await import('./check-ocr-quality-profile.mjs')
const profile = JSON.parse(readFileSync('docs/contracts/ocr-quality/profile.json'))
const root = 'document-parser/testdata/ocr-v1', manifest = JSON.parse(readFileSync(root + '/manifest.json'))
validateCorpus(manifest, JSON.parse(readFileSync(root + '/corpus-lock.json')), file => readFileSync(root + '/' + file))
const id = 'campus-ocr-quality-' + randomBytes(6).toString('hex'), directory = resolve('output', id)
mkdirSync(directory + '/engine', { recursive: true }); mkdirSync(directory + '/inputs'); mkdirSync(directory + '/responses')
const engineFiles = ['ocr_process.py', 'ocr_pdf.py', 'ocr_image.py', 'ocr_result.py']
for (const name of engineFiles) copyFileSync('document-parser/' + name, directory + '/engine/' + name)
const schema = new Ajv2020({ strict: true }).compile(JSON.parse(readFileSync('docs/contracts/ocr-draft/OCRResult.schema.json')))
const samples = manifest.pages.filter(p => p.split === 'blind' || p.split === 'development-negative')
assert.equal(samples.length, 60)
const proof = { at: new Date().toISOString(), image_id: profile.image_id, profile_sha256: createHash('sha256').update(readFileSync('docs/contracts/ocr-quality/profile.json')).digest('hex'),
  scope: 'first frozen blind evaluation; actual isolated OCR; gold only in host-side independent scorer', engine_mount: engineFiles, gold_visible_to_engine: false,
  rows: [], negatives: [], original_responses: [], resources: profile.resources, exit_code: 1 }
try {
  for (let i = 0; i < samples.length; i++) {
    const gold = samples[i], bytes = readFileSync(root + '/' + gold.file)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), gold.sha256)
    // Opaque filename; no angle, split, gold or manifest is mounted.
    const input = directory + '/inputs/input-' + String(i + 1).padStart(3, '0')
    writeFileSync(input, bytes)
    const started = Date.now()
    const run = spawnSync('docker', ['run', '--rm', '--name', id, '--network', 'none', '--read-only', '--user', '65532:65532',
      '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '32',
      '--tmpfs', '/tmp:rw,noexec,nosuid,size=64m', '--mount', `type=bind,source=${input},target=/inputs/source,readonly`,
      '--mount', `type=bind,source=${directory}/engine,target=/engine,readonly`, '--entrypoint', 'python', profile.image_id, '-B', '/engine/ocr_process.py', '/inputs/source'],
    { encoding: 'utf8', timeout: 25000, maxBuffer: 9 * 1024 * 1024 })
    const output = run.stdout ?? '', file = 'responses/' + String(i + 1).padStart(3, '0') + '.json'
    writeFileSync(directory + '/' + file, output); writeFileSync(directory + '/' + file + '.stderr.txt', run.stderr ?? '')
    proof.original_responses.push({ id: gold.id, input_sha256: gold.sha256, file, sha256: createHash('sha256').update(output).digest('hex'), exit_code: run.status, elapsed_ms: Date.now() - started })
    let result
    try { result = JSON.parse(output) } catch { throw new Error('No bounded JSON recognition result for ' + gold.id) }
    if (gold.split === 'development-negative' && run.status !== 0) {
      assert.equal(result.status, 'failed'); assert.ok(typeof result.reason === 'string')
      proof.negatives.push({ id: gold.id, reason: result.reason })
    } else {
      assert.equal(run.status, 0, 'Real OCR failed: ' + gold.id)
      assert.equal(schema(result), true, JSON.stringify(schema.errors))
      assert.equal(result.pages.length, 1)
      if (gold.split === 'blind') proof.rows.push(scorePage(gold, result))
      else proof.negatives.push({ id: gold.id, quality: result.quality })
    }
    console.log(`OCR quality ${i + 1}/60: captured ${gold.id}; ${Date.now() - started}ms`)
  }
  proof.quality = summarizeQuality(proof.rows, proof.negatives)
  proof.exit_code = proof.quality.passed ? 0 : 1
} catch (error) {
  proof.failure = error.message
} finally {
  const removed = spawnSync('docker', ['rm', '-f', id], { encoding: 'utf8', timeout: 30000 })
  proof.cleanup = removed.status === 0 || (removed.stderr ?? '').includes('No such container')
  if (!proof.cleanup) proof.exit_code = 1
  writeFileSync(directory + '/summary.json', JSON.stringify(proof, null, 2) + '\n')
  writeFileSync('output/ocr-quality-latest.json', JSON.stringify({ directory, exit_code: proof.exit_code }) + '\n')
  console.log(JSON.stringify({ directory, exit_code: proof.exit_code, quality: proof.quality, failure: proof.failure }))
}
process.exitCode = proof.exit_code
