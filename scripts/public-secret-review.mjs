import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve,relative,isAbsolute} from 'node:path'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

export const publicSourceHash=bytes=>createHash('sha256').update(bytes).digest('hex')
export function reviewedPublicFingerprints(review,read){
  assert.equal(review.status,'owner-reviewed-specific-findings')
  assert.equal(review.scanner,'8.30.1')
  assert.ok(Array.isArray(review.entries)&&review.entries.length>0)
  const classes=new Set(['verified-public-file-sha256','public-pypdfium-default-error-label','public-evaluation-default-error-label','public-embedding-synthetic-credential','public-semantic-source-key-sha256','public-development-source-key-sha256','signed-apk-dependencies','signed-apk-provides','signed-apk-install-if','signed-apk-source-commit'])
  const fingerprints=new Set(),hashes=new Map()
  for(const entry of review.entries){
    assert.ok(classes.has(entry.classification),'Unreviewed classification')
    assert.ok(['generic-api-key','sourcegraph-access-token'].includes(entry.rule))
    assert.ok(Number.isSafeInteger(entry.line)&&entry.line>0)
    assert.equal(entry.fingerprint,`${entry.file}:${entry.rule}:${entry.line}`)
    assert.ok(!fingerprints.has(entry.fingerprint),'Duplicate reviewed fingerprint')
    const parts=entry.file.split('!')
    for(const path of parts)assert.ok(path&&!isAbsolute(path)&&!path.includes('\\')&&!path.split('/').includes('..')&&!path.includes(':')&&!/[?*\[\]]/.test(path),'Only exact local public paths can be reviewed')
    for(const field of ['outer_sha256','member_sha256','line_sha256'])assert.match(entry[field],/^[a-f0-9]{64}$/)
    if(entry.classification==='public-development-source-key-sha256'){
      const exact={"reports/changes/04E/semantic-refusal-development/preflight-originals.zip!current-refusal/input/reference.json":{"outer_sha256":"ae2a056fa580fe6f18a956072ad5f488258b5510d30a099dfc4bf5cc7a7ab2b6","member_sha256":"8d2998337d540d0e6e82e146a0a906edc948f57a498281dca5d08c307ddc1021","line_sha256":"0d71e7494ebce7cb7679bad140800ba22e07cfbd74a14c99e654dbc704ab4ba7"},"reports/changes/04E/semantic-refusal-development/preflight-v2-originals.zip!input/reference.json":{"outer_sha256":"75c654f5f0d9da22dec10e5f8b6dc9459625ab269e480ded09c449714350d495","member_sha256":"8d2998337d540d0e6e82e146a0a906edc948f57a498281dca5d08c307ddc1021","line_sha256":"0d71e7494ebce7cb7679bad140800ba22e07cfbd74a14c99e654dbc704ab4ba7"}}
      assert.equal(entry.rule,'generic-api-key');assert.equal(entry.line,1);assert.equal(entry.occurrences,337);assert.ok(exact[entry.file]);for(const field of ['outer_sha256','member_sha256','line_sha256'])assert.equal(entry[field],exact[entry.file][field])
    }
    if(entry.classification==='public-semantic-source-key-sha256'){
      // One independently recomputed actual SQL manifest, not a rule for
      // arbitrary hash-looking keys or any other member/path/line.
      assert.equal(entry.rule,'generic-api-key');assert.equal(entry.line,1);assert.equal(entry.occurrences,8)
      assert.equal(entry.file,'reports/changes/04E/source-input-v2/originals.zip!sql/actual-manifest.json')
      assert.equal(entry.outer_sha256,'65b40fdf5eca5c68dc38070d2ee77bf7a640c6b9fcad7359798277663de4e63e')
      assert.equal(entry.member_sha256,'7995cc3224febfd04587e46580537fa256cf0e61159d4e4cd79670555b7a516f')
      assert.equal(entry.line_sha256,entry.member_sha256)
    }
    if(entry.classification==='public-evaluation-default-error-label'){
      assert.equal(entry.rule,'generic-api-key')
      assert.equal(entry.line,162)
      // The one reviewed static diagnostic context; every occurrence still has
      // its own exact path/rule/line and entire current outer-byte binding.
      assert.equal(entry.line_sha256,'492fa9af0d958948fa608429164013d3e12d2798074977b7e856eb203099a037')
    }
    if(entry.classification==='public-embedding-synthetic-credential'){
      assert.equal(entry.rule,'generic-api-key')
      assert.equal(entry.line,26)
      // One owner-reviewed synthetic input passed only to an in-memory test
      // transport; no wildcard, real provider dispatch or general fixture rule.
      assert.equal(entry.line_sha256,'9a0f6a6828c8f5164eed5a2a38aab8a9f7a9b4bd236c83bf3c26e492d39c0109')
    }
    const outer=parts[0]
    if(!hashes.has(outer))hashes.set(outer,publicSourceHash(read(outer)))
    assert.equal(hashes.get(outer),entry.outer_sha256,'Reviewed public input drifted; recheck its actual content before scanning')
    fingerprints.add(entry.fingerprint)
  }
  return [...fingerprints]
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    assert.equal(process.argv.length,5);assert.equal(process.argv[2],'--validate')
    const review=JSON.parse(readFileSync(process.argv[3])),root=resolve(process.argv[4])
    const found=reviewedPublicFingerprints(review,path=>{
      const target=resolve(root,path),rel=relative(root,target)
      assert.ok(!rel.startsWith('..')&&!isAbsolute(rel));return readFileSync(target)
    })
    console.log('Bound public non-secret fingerprints: '+found.length)
  }catch{
    console.error('Public non-secret review does not match the current bytes')
    process.exitCode=1
  }
}
