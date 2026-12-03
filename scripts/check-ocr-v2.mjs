import assert from 'node:assert/strict'
import{readFileSync,readdirSync}from'node:fs'
import{sha256}from'./ocr-corpus.mjs'
import{validateV2Corpus}from'./ocr-v2-corpus.mjs'
const root='docs/contracts/ocr-quality/v2',candidate=JSON.parse(readFileSync(root+'/candidate.json')),corpus='document-parser/testdata/ocr-v2'
assert.equal(candidate.status,'frozen-evaluation-candidate');assert.equal(candidate.runtime_activation,false)
assert.equal(candidate.engine,'tesseract-5.5.4-fast-8741641-osd6-script')
assert.equal(candidate.image_id,'sha256:543c3ae8067ff6d1f3ba32a80a502dc1b2ca13b8a8c6656b1dc4605bf5b8f381')
assert.deepEqual(candidate.resources,{network:'none',cpus:1,memory_bytes:536870912,pids:32,tmpfs_bytes:67108864,page_ms:15000,task_ms:180000})
assert.deepEqual(candidate.parameters,{oem:1,psm:6,osd_psm:0,osd_ms:3000,language:'OSD Script Han -> chi_sim; otherwise chi_sim+eng',dpi:200,orientation_low_confidence:7,coordinate_frame:'inverse orthogonal rotation to original encoded raster',scale:1,text_source:'engine TXT anchored to TSV words; no textual substitutions'})
assert.deepEqual(readdirSync(root+'/engine').sort(),['ocr_image.py','ocr_orientation.py','ocr_pdf.py','ocr_process.py','ocr_result.py'])
assert.deepEqual(Object.keys(candidate.files).sort(),[...readdirSync(root+'/engine').map(n=>root+'/engine/'+n),'scripts/ocr-quality.mjs','scripts/ocr-corpus.mjs','docs/contracts/ocr-draft/OCRResult.schema.json'].sort())
for(const[path,sha]of Object.entries(candidate.files)){assert.ok(!path.split('/').includes('..'));assert.equal(sha256(readFileSync(path)),sha,'Frozen candidate drift: '+path)}
const manifest=JSON.parse(readFileSync(corpus+'/manifest.json'));assert.equal(manifest.candidate_sha256,sha256(readFileSync(root+'/candidate.json')));assert.equal(manifest.authoring.generator_sha256,sha256(readFileSync('scripts/generate-ocr-v2.py')))
console.log('DI-SC-16/17 frozen v2 candidate and holdout:',validateV2Corpus(manifest,JSON.parse(readFileSync(corpus+'/corpus-lock.json')),p=>readFileSync(corpus+'/'+p),candidate))
