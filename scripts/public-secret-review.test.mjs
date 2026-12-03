import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {reviewedPublicFingerprints,publicSourceHash} from './public-secret-review.mjs'
import {syntheticSeedFingerprints,seedPath} from './rollback8-public-seed.mjs'
import {gunzipSync,gzipSync} from 'node:zlib'

test('Exact synthetic recovery seed hash cannot exempt a changed SQL row or credential',()=>{
 assert.deepEqual(syntheticSeedFingerprints(),[seedPath+':generic-api-key:453'])
 const raw=gunzipSync(readFileSync(seedPath)),lines=raw.toString().split('\n')
 lines[452]=lines[452].replace('old-material-key01','replacement-credential')
 assert.throws(()=>syntheticSeedFingerprints(()=>gzipSync(lines.join('\n'))))
 assert.throws(()=>syntheticSeedFingerprints(()=>Buffer.from('not the frozen archive')))
})

test('DO-SC-04/13 exact public findings stay bound to current outer bytes and cannot suppress a replacement credential',()=>{
 const bytes=Buffer.from('public checksum fixture'),hash=publicSourceHash(bytes)
 const entry={file:'backend/manifest.json',rule:'generic-api-key',line:3,fingerprint:'backend/manifest.json:generic-api-key:3',outer_sha256:hash,member_sha256:hash,line_sha256:hash,classification:'verified-public-file-sha256'}
 const source={status:'owner-reviewed-specific-findings',scanner:'8.30.1',entries:[entry]}
 assert.deepEqual(reviewedPublicFingerprints(source,()=>bytes),[entry.fingerprint])
 assert.throws(()=>reviewedPublicFingerprints(source,()=>Buffer.from('replacement credential at the same reviewed line')))
 for(const mutate of [r=>r.entries.push({...entry}),r=>r.entries[0].file='../.env',r=>r.entries[0].file='backend/*',r=>r.entries[0].line=0,r=>r.entries[0].rule='all-rules',r=>r.entries[0].classification='all-hashes',r=>r.entries[0].outer_sha256='0'.repeat(64)]){
  const bad=structuredClone(source);mutate(bad);assert.throws(()=>reviewedPublicFingerprints(bad,()=>bytes))
 }
})

test('DO-SC-04/13 actual reviewed source/index/library findings match exactly, without a global scanner-rule change',()=>{
 const fullReview=JSON.parse(readFileSync('docs/contracts/public-source-secret-review.json')),newReview=JSON.parse(readFileSync('docs/contracts/semantic-v1/refusal-source-secret-review-v1.json'));assert.equal(fullReview.finding_count,989);assert.equal(fullReview.fingerprint_count,208)
 const review={...fullReview,entries:fullReview.entries.filter(e=>!newReview.added_entries.some(n=>n.fingerprint===e.fingerprint)),finding_count:fullReview.finding_count-674,fingerprint_count:fullReview.fingerprint_count-2}
 assert.equal(publicSourceHash(Buffer.from(JSON.stringify(review.entries))),newReview.previous_entries_sha256)
 const c=JSON.parse(readFileSync('docs/contracts/semantic-v1/formal-preparation-secret-review-v1.json'))
 const added=review.entries.filter(e=>e.fingerprint===c.added_entry.fingerprint);assert.equal(added.length,1);assert.deepEqual(added[0],c.added_entry)
 const original={...review,entries:review.entries.filter(e=>e.fingerprint!==c.added_entry.fingerprint),finding_count:review.finding_count-added[0].occurrences,fingerprint_count:review.fingerprint_count-1}
 assert.equal(review.finding_count,315);assert.equal(review.fingerprint_count,206)
 assert.equal(original.finding_count,314);assert.equal(original.fingerprint_count,205)
 assert.equal(publicSourceHash(Buffer.from(JSON.stringify(original.entries))),c.previous_entries_sha256)
 assert.equal(review.historical_finding_count,289)
 const activation=review.entries.filter(e=>e.file==='docs/contracts/semantic-runtime-activation.json')
 assert.equal(activation.length,2)
 assert.deepEqual(activation.map(e=>e.line),[21,418])
 for(const e of activation){
  assert.equal(e.classification,'verified-public-file-sha256')
  const raw=readFileSync(e.file),line=raw.toString('utf8').split(/\r?\n/)[e.line-1]
  assert.equal(publicSourceHash(raw),e.outer_sha256)
  assert.equal(publicSourceHash(Buffer.from(line)),e.line_sha256)
  assert.equal(e.occurrences,1)
 }
 const evaluation=review.entries.filter(e=>e.classification==='public-evaluation-default-error-label')
 assert.equal(evaluation.length,9);assert.equal(original.entries.filter(e=>e.classification==='public-evaluation-default-error-label').length,8)
 assert.ok(evaluation.every(e=>e.rule==='generic-api-key'&&e.line===162))
 const fixtures=review.entries.filter(e=>e.classification==='public-embedding-synthetic-credential')
 assert.equal(fixtures.length,3)
 assert.ok(fixtures.every(e=>e.rule==='generic-api-key'&&e.line===26))
 const semantic=review.entries.filter(e=>e.classification==='public-semantic-source-key-sha256');assert.equal(semantic.length,1);assert.equal(semantic[0].occurrences,8)
 for(const field of ['line_sha256','member_sha256','outer_sha256','file','line','occurrences']){
  const copy=structuredClone(review),entry=copy.entries.find(e=>e.classification==='public-semantic-source-key-sha256')
  entry[field]=typeof entry[field]==='number'?entry[field]+1:field==='file'?'other.zip!manifest.json':'0'.repeat(64)
  assert.throws(()=>reviewedPublicFingerprints(copy,path=>readFileSync(path)))
 }
 const badFixture=structuredClone(review)
 badFixture.entries.find(e=>e.classification==='public-embedding-synthetic-credential').line_sha256='0'.repeat(64)
 assert.throws(()=>reviewedPublicFingerprints(badFixture,path=>readFileSync(path)))
 const bad=structuredClone(review);bad.entries.find(e=>e.classification==='public-evaluation-default-error-label').line_sha256='0'.repeat(64)
 assert.throws(()=>reviewedPublicFingerprints(bad,path=>readFileSync(path)))
 assert.equal(reviewedPublicFingerprints(review,path=>readFileSync(path)).length,review.fingerprint_count)
 assert.equal(readFileSync('.gitleaks.toml','utf8'),'# Keep every upstream rule. Exceptions are only exact historical fingerprints.\n[extend]\nuseDefault = true\n')
})


test('DO-SC-04/13 two exact development source-key archives cannot exempt a changed member or line',()=>{
 const review=JSON.parse(readFileSync('docs/contracts/public-source-secret-review.json')),c=JSON.parse(readFileSync('docs/contracts/semantic-v1/refusal-source-secret-review-v1.json'))
 for(const entry of c.added_entries){assert.deepEqual(review.entries.find(e=>e.fingerprint===entry.fingerprint),entry);for(const field of ['outer_sha256','member_sha256','line_sha256','occurrences']){const bad=structuredClone(review),item=bad.entries.find(e=>e.fingerprint===entry.fingerprint);item[field]=field==='occurrences'?1:'0'.repeat(64);assert.throws(()=>reviewedPublicFingerprints(bad,path=>readFileSync(path)))}}
 assert.equal(reviewedPublicFingerprints(review,path=>readFileSync(path)).length,208)
})
