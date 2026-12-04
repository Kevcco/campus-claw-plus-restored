import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'

export const seedPath='reports/changes/github-delivery-20261203/rollback8-inputs/synthetic-seed8.sql.gz'
export function syntheticSeedFingerprints(read=readFileSync){
  const raw=gunzipSync(read(seedPath),{maxOutputLength:2568633})
  assert.equal(raw.length,2568633)
  assert.equal(createHash('sha256').update(raw).digest('hex'),'444c6c9e3a89a0be0c8d927a819dd5329d907d633f07c1fcef11025dd378f082')
  // This is the original controlled fixture's material request digest, not a
  // credential. Bind the whole immutable dump and the exact SQL row before
  // exempting its one scanner finding; any replacement credential is rejected.
  const line=raw.toString('utf8').split(/\r?\n/)[452]
  assert.equal(createHash('sha256').update(line).digest('hex'),'4ebdcea34ad24abb302a982fc90c7ad08ad92efdd20316259343b305b5693dc1')
  return [seedPath+':generic-api-key:453']
}
