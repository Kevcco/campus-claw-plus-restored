import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const sha = b => createHash('sha256').update(b).digest('hex')
function contract(path, digest, read) {
 const bytes = read(path)
 assert.equal(sha(bytes), digest, 'Frozen security input contract changed')
 return JSON.parse(bytes)
}
export function loadZstdSecurity(read = p => readFileSync(p)) {
 const patch = contract('docs/contracts/mysql-zstd-security-20261209.json', 'a99490be9ee58620f22450476e8436054b269d6589f0e9b87b621e0d9c5bbfde', read)
 let before = read(patch.source_transition.path).toString('utf8')
 assert.equal(sha(before), patch.source_transition.after_sha256)
 for (const c of [...patch.source_transition.replacements].reverse()) {
  assert.equal(before.split(c.after).length, 2)
  before = before.replace(c.after, c.before)
 }
 assert.equal(sha(before), patch.source_transition.before_sha256)
 const rows = JSON.parse(read('docs/contracts/mysql-sqlite-inventory-20261201.json'))
 assert.equal(rows.length, 120)
 assert.equal(sha(JSON.stringify(rows)), patch.expected_inventory.before_sha256)
 for (const change of patch.expected_inventory.allowed_changes) {
  const matches = rows.map((r,i) => JSON.stringify(r) === JSON.stringify(change.before) ? i : -1).filter(i => i >= 0)
  assert.equal(matches.length, 1)
  rows[matches[0]] = change.after
 }
 assert.equal(sha(JSON.stringify(rows)), patch.expected_inventory.after_sha256)
 return {...patch, before}
}
export function loadPythonSqliteSecurity(read = p => readFileSync(p)) {
 const patch = contract('docs/contracts/python-sqlite-security-20261209.json', 'ba6fa42947787295188dfeca57c562343f56ac6349b66ff86f10c92414ea370c', read)
 for (const source of patch.sources) {
  const current = read(source.path).toString('utf8')
  assert.equal(sha(current), source.after_sha256)
  assert.equal(current.split(patch.install).length, 2)
  assert.equal(sha(current.replace(patch.install, '')), source.before_sha256)
 }
 return patch
}
export function secureOcrSqlite(previous, read = p => readFileSync(p)) {
 const patch = loadPythonSqliteSecurity(read)
 assert.equal(sha(previous), patch.ocr.before_sha256)
 assert.equal(previous.toString().split(patch.ocr.anchor).length, 2)
 const secured = Buffer.from(previous.toString().replace(patch.ocr.anchor, patch.ocr.anchor + patch.install))
 assert.equal(sha(secured), patch.ocr.after_sha256)
 assert.equal(secured.length, patch.ocr.after_bytes)
 return secured
}

// Only historical comparisons use these byte-exact reverse projections.
// Runtime/build validators continue to read the current paths and source bytes.
export function readBeforeImageSecurity(path, read = p => readFileSync(p)) {
 try {
  if (path === 'deploy/identity/mysql/Dockerfile') return Buffer.from(loadZstdSecurity(read).before)
  if (path === 'model-service/Dockerfile' || path === 'document-parser/Dockerfile') {
    const patch = loadPythonSqliteSecurity(read)
    return Buffer.from(read(path).toString('utf8').replace(patch.install, ''))
  }
  if (!['compose.yaml','deploy/service-batches.json'].includes(path)) return read(path)
  const binding = contract('docs/contracts/image-context-bindings-20261209.json', '8bf862de46387c5bf0af7a802e2a97df15ba831c5f0201d6538c3043781fc668', read)
  const source = binding.sources.find(s => s.path === path)
  let before = read(path).toString('utf8')
  assert.equal(sha(before), source.after_sha256)
  for (const c of source.replacements) {
    assert.ok(before.includes(c.after))
    before = before.replaceAll(c.after, c.before)
  }
  assert.equal(sha(before), source.before_sha256)
  return Buffer.from(before)
 } catch (cause) { throw new Error('Changed image-security candidate: ' + path, {cause}) }
}
