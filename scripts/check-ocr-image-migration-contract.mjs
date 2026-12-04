import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { storageRuntimeTarget } from './storage-runtime-target.mjs'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const profile = JSON.parse(readFileSync('docs/contracts/ocr-image-originals/migration-profile.json'))
assert.equal(profile.status, 'frozen-prepared-migration')
assert.equal(profile.production_target, 6); assert.equal(profile.prepared_target, 8)
assert.equal(profile.up_atomic_statements, 1)
for (const [path, expected] of Object.entries(profile.files)) assert.equal(sha(readFileSync(path)), expected, 'Frozen prepared8 input changed: ' + path)
assert.equal(Object.keys(profile.published_sql).length, 14)
for (const [name, expected] of Object.entries(profile.published_sql)) assert.equal(sha(readFileSync('backend/internal/migrations/sql/' + name)), expected, 'Published1..7 SQL must remain byte-identical')
for (const side of ['up', 'down']) assert.deepEqual(readFileSync(`backend/internal/migrations/sql/000008_image_originals.${side}.sql`), readFileSync(`docs/contracts/ocr-image-originals/000008_image_originals.${side}.sql`))
assert.deepEqual(readFileSync('backend/internal/migrations/image-original-structure.json'), readFileSync('docs/contracts/ocr-image-originals/document-structure-v8.json'))
assert.equal(storageRuntimeTarget(), 9)
console.log('DI-SC-15/17/25: prepared8 exact SQL/snapshot, published1..7 immutable, historical prepared8 snapshot preserved; exact frozen default Target9')
